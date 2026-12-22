'use strict';
// Küçük ZIP okuyucu: yalnızca "stored" ve "deflate" girdileri. Dış bağımlılık yok.
(function () {
  const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  // Kod uzunluklarından doğrudan bakılan tablo: tablo[ters kod] = (sembol << 4) | uzunluk
  function table(lens) {
    let max = 0;
    const count = new Uint16Array(16);
    for (const l of lens) { count[l]++; if (l > max) max = l; }
    if (!max) return { t: new Int32Array(1), m: 0 };
    count[0] = 0;
    const next = new Uint16Array(16);
    for (let i = 1, code = 0; i < 16; i++) { code = (code + count[i - 1]) << 1; next[i] = code; }
    const t = new Int32Array(1 << max);
    for (let s = 0; s < lens.length; s++) {
      const l = lens[s];
      if (!l) continue;
      let c = next[l]++, r = 0;
      for (let i = 0; i < l; i++) { r = (r << 1) | (c & 1); c >>= 1; }
      for (let i = r; i < t.length; i += 1 << l) t[i] = (s << 4) | l;
    }
    return { t, m: max };
  }

  let fixedL, fixedD;
  function fixed() {
    if (fixedL) return;
    const l = new Uint8Array(288);
    l.fill(8, 0, 144); l.fill(9, 144, 256); l.fill(7, 256, 280); l.fill(8, 280, 288);
    fixedL = table(l);
    fixedD = table(new Uint8Array(30).fill(5));
  }

  function inflate(src, size) {
    const out = new Uint8Array(size);
    let pos = 0, bit = 0, nbit = 0, op = 0;
    const need = n => { while (nbit < n) { bit |= (pos < src.length ? src[pos] : 0) << nbit; pos++; nbit += 8; if (pos > src.length + 8) throw new Error('Bozuk veri'); } };
    const bits = n => { if (!n) return 0; need(n); const v = bit & ((1 << n) - 1); bit >>>= n; nbit -= n; return v; };
    const sym = h => {
      need(h.m);
      const e = h.t[bit & ((1 << h.m) - 1)], l = e & 15;
      if (!l) throw new Error('Bozuk veri');
      bit >>>= l; nbit -= l;
      return e >> 4;
    };
    let last = 0;
    while (!last) {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        // Okunmuş ama kullanılmamış tam baytları geri ver
        pos -= nbit >> 3; bit = 0; nbit = 0;
        const len = src[pos] | (src[pos + 1] << 8);
        pos += 4;
        out.set(src.subarray(pos, pos + len), op);
        pos += len; op += len;
        continue;
      }
      let L, D;
      if (type === 1) { fixed(); L = fixedL; D = fixedD; }
      else if (type === 2) {
        const hl = bits(5) + 257, hd = bits(5) + 1, hc = bits(4) + 4;
        const cl = new Uint8Array(19);
        for (let i = 0; i < hc; i++) cl[ORDER[i]] = bits(3);
        const C = table(cl), lens = new Uint8Array(hl + hd);
        for (let i = 0; i < hl + hd;) {
          const s = sym(C);
          if (s < 16) lens[i++] = s;
          else {
            const prev = s === 16 ? lens[i - 1] : 0;
            let n = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
            while (n--) lens[i++] = prev;
          }
        }
        L = table(lens.subarray(0, hl)); D = table(lens.subarray(hl));
      } else throw new Error('Bozuk veri');
      for (;;) {
        const s = sym(L);
        if (s < 256) out[op++] = s;
        else if (s === 256) break;
        else {
          const len = LBASE[s - 257] + bits(LEXT[s - 257]);
          const d = sym(D), dist = DBASE[d] + bits(DEXT[d]);
          for (let i = 0; i < len; i++, op++) out[op] = out[op - dist];
        }
      }
    }
    return out;
  }

  class Zip {
    constructor(buffer) {
      const b = this.b = new Uint8Array(buffer);
      const v = this.v = new DataView(b.buffer, b.byteOffset, b.byteLength);
      let e = b.length - 22;
      while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
      if (e < 0) throw new Error('Bu dosya geçerli bir EPUB değil.');
      const n = v.getUint16(e + 10, true);
      let p = v.getUint32(e + 16, true);
      const dec = new TextDecoder();
      this.files = new Map();
      for (let i = 0; i < n && v.getUint32(p, true) === 0x02014b50; i++) {
        const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
        this.files.set(dec.decode(b.subarray(p + 46, p + 46 + nl)), {
          method: v.getUint16(p + 10, true), csize: v.getUint32(p + 20, true),
          size: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true)
        });
        p += 46 + nl + xl + cl;
      }
    }
    find(path) {
      if (this.files.has(path)) return path;
      const low = path.toLowerCase();
      for (const k of this.files.keys()) if (k.toLowerCase() === low) return k;
      return null;
    }
    bytes(path) {
      const k = this.find(path);
      if (!k) return null;
      const f = this.files.get(k), at = f.at + 30 + this.v.getUint16(f.at + 26, true) + this.v.getUint16(f.at + 28, true);
      const raw = this.b.subarray(at, at + f.csize);
      if (f.method === 0) return raw;
      if (f.method === 8) return inflate(raw, f.size);
      throw new Error('Desteklenmeyen sıkıştırma: ' + path);
    }
    text(path) {
      const b = this.bytes(path);
      if (!b) return null;
      if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
      if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
      const head = new TextDecoder('latin1').decode(b.subarray(0, 120));
      const m = /encoding=["']([\w-]+)["']/i.exec(head);
      try { return new TextDecoder(m ? m[1] : 'utf-8').decode(b); } catch (_) { return new TextDecoder().decode(b); }
    }
  }
  window.Zip = Zip;
})();
