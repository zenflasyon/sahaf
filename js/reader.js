'use strict';
// Sayfa düzeni ve sayfa çevirme.
// Her yaprak, bölümün CSS sütunlarına dökülmüş canlı bir kopyasıdır; kâğıt kıvrılması
// kat çizgisine göre kırpma ve yansıtma (matrix) ile çizilir. Kırpma bilgisayarda clip-path ile yapılır (metin keskin kalır).
// Telefonda ise her yaprağın kabı (.hold) kat çizgisine göre döndürülür ve taşanı keser: hiçbir şey yeniden boyanmaz,
// ekran kartı hazır katmanları yalnızca hareket ettirir.
(function () {
  const GAP = 80;
  const { plain, rawIndex, hyphenate } = TextPos;
  const mk = (cls, parent) => { const e = document.createElement('div'); e.className = cls; if (parent) parent.appendChild(e); return e; };
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const easeOut = t => 1 - Math.pow(1 - t, 3);
  // Telefon ve tablette kıvrılan kâğıdın hareketi. Tek sayfada kâğıt soldan çıkıp gider ya da soldan girer: orada yavaşlarsa
  // sol kenarda ince, çizgi gibi bir şerit asılı kalır. Çift sayfada sola yatar; sonu eskisinden az yavaşlar.
  const LEAVE = t => t * t * (1.6 - .6 * t), LET_GO = t => t * (.7 + .3 * t), ENTER = t => 1 - LEAVE(1 - t);
  const LAY = t => t < .5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t), LAY_GO = t => 1 - (1 - t) * (1 - t);
  const mat = m => `matrix(${m.join()})`;
  const mul = (p, q) => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];
  const B = 100; // gölge parçalarının ölçüsü (style.css ile aynı); çevirirken büyütülüp küçültülürler

  // Çevirme ışığı ve gölgesi. Küçük tuvallere tema başına bir kez çizilir; CSS degradesi olsaydı büyüyüp küçülürken her karede yeniden boyanırdı.
  // Duraklar: [yer, renk, saydamlık]; ara değerler CSS'teki gibi saydamlıkla çarpılmış renkten alınır
  function ramp(stops, t) {
    let i = 1;
    while (i < stops.length - 1 && t > stops[i][0]) i++;
    const [p, c, a] = stops[i - 1], [q, d, b] = stops[i], k = clamp((t - p) / (q - p), 0, 1), al = a + (b - a) * k;
    return [...[0, 1, 2].map(n => al ? (c[n] * a * (1 - k) + d[n] * b * k) / al : 0), al];
  }
  function paint(cv, w, h, fn) {
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), im = g.createImageData(w, h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const c = fn((x + .5) / w, (y + .5) / h); for (let n = 0; n < 3; n++) im.data[i + n] = c[n]; im.data[i + 3] = c[3] * 255 + .5; }
    g.putImageData(im, 0, 0);
  }

  class Leaf {
    constructor(R) {
      this.R = R;
      this.hold = mk('hold', R.sheets);
      this.el = mk('leaf', this.hold);
      this.tex = mk('lf-tex', this.el);
      const ink = mk('lf-ink', this.el); // yazının katmanı
      this.head = mk('lf-head', ink);
      this.clip = mk('lf-clip', ink);
      this.flow = mk('lf-flow', this.clip);
      this.foot = mk('lf-foot', ink);
      this.mark = mk('lf-mark', ink);
      mk('lf-gutter', ink);
      this.sb = mk('lf-sb', this.el); this.shade = mk('lf-shade', this.sb);
      this.el.leaf = this;
      this.key = ''; this.sec = -1; this.page = null;
    }
    set(sec, page, side) {
      this.sec = sec; this.page = page; this.side = side;
      this.el.dataset.side = side;
      const blank = page === null;
      this.el.classList.toggle('blank', blank);
      if (blank) { this.head.textContent = this.foot.textContent = ''; this.mark.hidden = true; return; }
      const R = this.R, key = sec + '|' + R.ver, s = R.book.sections[sec];
      if (this.key !== key) {
        this.flow.replaceChildren(R.template(sec).cloneNode(true));
        this.el.classList.toggle('solo', s.solo);
        this.clip.style.background = s.solo && s.bg || '';
        this.key = key; this.tkey = null;
      }
      this.flow.style.transform = s.solo ? '' : `translateX(${-page * R.L.step}px)`;
      this.label();
    }
    label() {
      if (this.page === null || this === this.R.measure) return;
      const R = this.R, s = R.book.sections[this.sec];
      if (s.solo) { this.head.textContent = this.foot.textContent = ''; this.mark.hidden = true; return; }
      const [a, b] = this.range();
      const ch = R.book.chapterAt(this.sec, Math.max(a, b - 1));
      this.head.textContent = R.L.spread && this.side === 'l' ? R.book.title : (ch ? ch.label : R.book.title);
      this.foot.textContent = R.pageNo(this.sec, this.page);
      this.mark.hidden = !R.rec.marks.some(m => m.sec === this.sec && m.off >= a && m.off < b);
    }
    range() { return this.R.pageRange(this, this.page); }
  }

  class Reader {
    constructor(stage, on) {
      this.stage = stage; this.on = on;
      this.hot = !!on.phone; this.busy = 0; // hot: telefon ve tablet, hafif çizim
      this.box = mk('book', stage); this.box.classList.toggle('hot', this.hot);
      this.stackL = mk('stack l', this.box); this.stackR = mk('stack r', this.box);
      this.sheets = mk('sheets', this.box); // yaprakların kabı
      this.measure = new Leaf(this); this.measure.el.classList.add('measure');
      const view = () => ({ v: null, l: new Leaf(this), r: new Leaf(this) });
      this.vp = view(); this.vc = view(); this.vn = view();
      this.back = new Leaf(this); this.back.el.classList.add('paperback');
      this.cast = mk('cast', this.sheets); let lost;
      const relight = () => { clearTimeout(lost); lost = setTimeout(() => { const [c, d] = this.lit; this.lit = null; this.light(c, d); }, 50); }; // ekran kartı belleği boşaltılırsa yeniden çizilir
      const cv = parent => { const e = document.createElement('canvas'); e.className = 'lt'; e.addEventListener('contextrestored', relight); if (parent) parent.appendChild(e); return e; };
      this.castA = cv(this.cast); this.castB = cv(this.cast); this.castC = cv(this.cast); this.curl = cv(); this.bend = cv(); this.under = cv();
      this.style = document.createElement('style'); document.head.appendChild(this.style);
      this.ver = 0; this.flip = null; this.ready = false; this.find = null;
      this.bindPointer();
      let t;
      new ResizeObserver(() => { clearTimeout(t); if (this.book && this.L && stage.clientWidth) { this.fit(); t = setTimeout(() => this.resized(), 120); } }).observe(stage);
    }

    get S() { return Settings; }

    // Telefonda kâğıt dokusu yaprağa tuvalle çizilir. Dokulu bir arka plan resmi olsaydı, tarayıcı dönen sayfanın
    // yazısını da her karede baştan boyardı (Chromium, içinde resim olan ve dönen katmanı yeniden boyuyor).
    paper(name) { this.grain = name || ''; if (this.L) for (const v of [this.vp, this.vc, this.vn]) for (const f of [v.l, v.r, this.back]) if (f.dressed !== undefined) this.dress(f); }
    dress(leaf) {
      if (!this.hot) return;
      const { pw, ph } = this.L, src = this.grain && textureCanvas(this.grain), fit = this.grain === 'aged'; // "aged" tüm sayfaya gerilir, ötekiler döşenir
      const key = src ? [this.grain, fit || pw + 'x' + ph].join() : '';
      if (leaf.dressed === key) return;
      leaf.dressed = key;
      if (!src) { leaf.tex.replaceChildren(); leaf.cv = null; return; }
      if (!leaf.cv) { leaf.cv = document.createElement('canvas'); leaf.cv.addEventListener('contextrestored', () => { if (leaf.cv) { leaf.dressed = null; this.dress(leaf); } }); leaf.tex.replaceChildren(leaf.cv); }
      const c = leaf.cv, g = c.getContext('2d');
      c.width = fit ? src.width : pw; c.height = fit ? src.height : ph;
      if (fit) g.drawImage(src, 0, 0); else { g.fillStyle = g.createPattern(src, 'repeat'); g.fillRect(0, 0, pw, ph); }
      if (leaf === this.back) { g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(0,0,0,.035)'; g.fillRect(0, 0, c.width, c.height); } // arka yüz az koyudur (themes.js back)
    }

    // Gölge rengi temadan gelir ("r,g,b")
    light(rgb, dark) {
      if (this.lit && this.lit[0] === rgb && this.lit[1] === dark) return;
      this.lit = [rgb, dark];
      const g = rgb.split(',').map(Number), w = [255, 255, 255];
      const strip = (cv, stops) => paint(cv, 256, 2, x => ramp(stops, x));
      strip(this.curl, dark ? [[0, g, .75], [.14, w, .05], [.30, w, .17], [.48, w, .05], [.76, g, .26], [1, g, 0]] : [[0, g, .42], [.12, g, .14], [.30, w, .30], [.46, w, .10], [.74, g, .12], [1, g, 0]]);
      strip(this.bend, [[0, g, .26], [.42, w, .12], [1, w, 0]]);
      strip(this.under, [[0, g, .50], [.34, g, .17], [1, g, 0]]);
      // Kâğıdın altına düşen gölge: iki kenar ve köşe. Kat çizgisine yaklaştıkça söner
      const fall = [[0, g, .34], [.45, g, .10], [1, g, 0]], fade = (c, t) => { c[3] *= clamp(t / .45, 0, 1); return c; };
      paint(this.castA, 64, 64, (x, y) => fade(ramp(fall, 1 - x), y));
      paint(this.castB, 64, 64, (x, y) => fade(ramp(fall, y), 1 - x));
      paint(this.castC, 64, 64, (x, y) => ramp(fall, Math.hypot(1 - x, y)));
    }

    async open(book, rec) {
      this.close();
      this.book = book; this.rec = rec;
      this.style.textContent = book.css.join('\n');
      this.tpl = new Map(); this.prep = new Map();
      const loc = rec.loc && rec.loc.sec < book.sections.length ? rec.loc : { sec: 0, off: 0 };
      this.anchor = { sec: loc.sec, off: loc.off };
      this.hist = [];
      await this.relayout();
    }
    close() {
      if (this.flip) this.settle(true);
      this.sync();
      this.job = (this.job || 0) + 1; this.ready = false; this.find = null;
      for (const f of [this.measure, this.vp.l, this.vp.r, this.vc.l, this.vc.r, this.vn.l, this.vn.r]) { f.flow.replaceChildren(); f.key = ''; f.page = null; }
      this.style.textContent = '';
      this.book = null; this.type = '';
    }

    // ---------- Düzen ----------
    // Kâğıdın boyu bir kez seçilir ve saklanır; pencere değişince metin yeniden bölünmez, kitap olduğu gibi büyür ya da küçülür.
    // Böylece tam ekranda, çubuklar gizliyken ve tek/çift geçişinde aynı sayfada aynı satırlar, aynı numara durur.
    // Yalnızca yazı okunmayacak kadar küçülecek ya da çok irileşecekse yeni kâğıt seçilir.
    plan() {
      const S = this.S, { w, h, keep } = this.on.room();
      const low = h < 520 && w > h * 1.4; // yatay tutulan telefon: sayfalar ekranı doldurur
      const spread = S.spread === 'cift' ? w > 560 : S.spread === 'tek' ? false : low ? w >= 640 : w >= 900 && w / h > 1.12;
      const framed = S.desk !== 'tema' || w >= 700, n = spread ? 2 : 1;
      const [W, H] = space(w, h, spread, framed, low), stay = keep && framed && !low;
      let pw = Math.floor(low && framed ? Math.min(W / n, H * (spread ? 1.3 : 1.6)) : spread ? Math.min(W / 2, H * .8) : framed ? Math.min(W, Math.max(H * .82, 420)) : W), ph = Math.floor(H);
      if (stay && Array.isArray(S.page)) {
        const k = Math.min(W / n / S.page[0], H / S.page[1]);
        if (k >= .75 && k <= 1.6) [pw, ph] = S.page;
      }
      return { spread, framed, low, pw, ph, keep: stay, key: [spread, framed, low, pw, ph].join() };
    }
    // Kitabı sahneye sığdırır; metne dokunmaz
    fit() {
      const { pw, ph, spread } = this.L, w = this.stage.clientWidth, h = this.stage.clientHeight, bw = spread ? pw * 2 : pw;
      const framed = this.S.desk !== 'tema' || w >= 700, [W, H] = space(w, h, spread, framed, h < 520 && w > h * 1.4);
      let k = Math.min(W / bw, H / ph);
      if (Math.abs(k - 1) < .012) k = 1;
      const px = v => Math.round(v * devicePixelRatio) / devicePixelRatio + 'px', st = this.box.style;
      this.k = k;
      this.box.classList.toggle('framed', framed);
      st.left = px((w - bw * k) / 2); st.top = px((h - ph * k) / 2); st.transform = k === 1 ? '' : `scale(${k})`;
    }
    resized() { if (this.book && this.L && this.stage.clientWidth && this.plan().key !== this.L.key) this.relayout(); }
    async relayout() {
      if (!this.book) return;
      if (this.flip) this.settle(true);
      this.sync();
      const job = this.job = (this.job || 0) + 1;
      const S = this.S, F = FONTS[S.font] || FONTS.Literata;
      if (!this.stage.clientWidth || !this.stage.clientHeight) return;
      const { spread, framed, low, pw, ph, keep, key } = this.plan();
      if (keep && String(S.page) !== String([pw, ph])) { S.page = [pw, ph]; saveSettings(); }
      const fs = Math.round(S.fs * (F.k || 1) * 10) / 10, lhp = fs * S.lh;
      const mx = Math.round(clamp(pw * [.045, .07, .1, .13, .165][S.margin], 14, 130));
      const my = Math.round(S.labels ? clamp(ph * .075, low ? 32 : framed ? 40 : 54, 74) : clamp(ph * .05, 22, 50));
      const cw = pw - mx * 2, ch = Math.max(lhp * 3, Math.floor((ph - my * 2) / lhp) * lhp);
      this.L = { key, spread, pw, ph, cw, ch, mx, my, step: cw + GAP, spine: spread ? pw : 0, hs: Math.ceil(Math.hypot(pw, ph) * 1.2) };
      const st = this.box.style, set = (k, v) => st.setProperty(k, v);
      set('--pw', pw + 'px'); set('--ph', ph + 'px'); set('--cw', cw + 'px'); set('--ch', ch + 'px');
      set('--mx', mx + 'px'); set('--my', Math.round((ph - ch) / 2) + 'px'); set('--gap', GAP + 'px');
      set('--hs', this.L.hs + 'px'); set('--fs', fs + 'px'); set('--lh', S.lh); set('--wt', S.wt); set('--ta', S.align === 'left' ? 'left' : 'justify');
      set('--ff', F.css);
      if (S.font === 'yayinci') st.removeProperty('--uf'); else set('--uf', F.css);
      this.box.classList.toggle('spread', spread);
      this.box.classList.toggle('nolabels', !S.labels);
      st.width = (spread ? pw * 2 : pw) + 'px'; st.height = ph + 'px';
      this.fit();

      // Kâğıt ve yazı ayarı aynıysa (örneğin tek/çift sayfa geçişi) sayfa bölümleri de aynıdır, yeniden sayılmaz
      const type = [pw, ph, mx, my, cw, ch, fs, S.lh, S.wt, S.align, S.font, S.hyph].join();
      if (type !== this.type) { this.type = type; this.ver++; this.tpl.clear(); this.counts = []; }
      const fam = F.css.split(',')[0];
      await Promise.all([[S.wt, 'normal'], [S.wt, 'italic'], [700, 'normal']].map(([w, i]) => document.fonts.load(`${i} ${w} ${fs}px ${fam}`, 'ağşİ').catch(() => 0)));
      await this.prepareAround(this.anchor.sec);
      if (job !== this.job) return;
      this.show(this.viewAt(this.anchor.sec, this.anchor.off), true);
      this.ready = true;
      this.countAll(job);
      if (this.hot && S.sound) setTimeout(() => job === this.job && rustle.prep(this.S.speed), 700);
    }

    // Resimlerin gerçek ölçüleri bilinmeden sayfa sayılamaz
    prepare(sec) {
      if (sec < 0 || sec >= this.book.sections.length) return Promise.resolve();
      if (!this.prep.has(sec)) {
        const book = this.book;
        this.prep.set(sec, Promise.all([...book.sections[sec].el.querySelectorAll('img')].map(async im => {
          if (im.dataset.src && !im.getAttribute('src')) { const u = book.url(im.dataset.src); if (u) im.setAttribute('src', u); }
          if (!im.getAttribute('src')) return;
          im.decoding = 'sync';
          try { await im.decode(); } catch (_) { return; }
          if (im.naturalWidth) { im.setAttribute('width', im.naturalWidth); im.setAttribute('height', im.naturalHeight); }
          if (book.sections[sec].solo) book.sections[sec].bg = edgeColor(im);
        })).then(() => { book.sections[sec].ok = true; }));
      }
      return this.prep.get(sec);
    }
    prepareAround(sec) { return Promise.all([this.prepare(sec - 1), this.prepare(sec), this.prepare(sec + 1)]); }

    template(sec) {
      let t = this.tpl.get(sec);
      if (t) return t;
      const s = this.book.sections[sec];
      t = s.el.cloneNode(true);
      if (!s.solo) {
        if (this.S.hyph && s.hy) { hyphenate(t); t.classList.add('hy-manual'); }
        else t.classList.add(this.S.hyph ? 'hy-auto' : 'hy-none');
        for (const n of this.rec.notes) if (n.sec === sec) wrap(t, n.a, n.b, m => { m.className = 'hl ' + n.color + (n.text ? ' noted' : ''); m.dataset.note = n.id; });
        if (this.find && this.find.sec === sec) wrap(t, this.find.a, this.find.b, m => { m.className = 'found'; });
      }
      this.tpl.set(sec, t);
      return t;
    }
    // Vurgular değişince yalnızca ilgili bölüm yeniden kurulur; sayfa düzeni aynı kalır
    refresh(sec) {
      this.sync(); this.tpl.delete(sec);
      for (const v of [this.vp, this.vc, this.vn]) for (const f of [v.l, v.r]) if (f.sec === sec && f.page !== null) { f.key = ''; f.set(f.sec, f.page, f.side); }
      if (this.measure.sec === sec) this.measure.key = '';
    }

    count(sec) {
      if (this.counts[sec]) return this.counts[sec];
      if (this.book.sections[sec].solo) return this.counts[sec] = 1;
      this.measure.set(sec, 0, 'r');
      return this.counts[sec] = Math.max(1, Math.ceil((this.measure.flow.scrollWidth + GAP - 24) / this.L.step));
    }
    async countAll(job) {
      const book = this.book;
      for (let i = 0; i < book.sections.length; i++) {
        if (this.counts[i]) continue;
        await new Promise(ok => setTimeout(ok, this.flip ? 90 : 4));
        // Bölüm saymak telefonu bir an meşgul eder; sayfa çevrilirken ve hemen sonrasında beklenir
        while ((this.flip || (this.hot && performance.now() - this.busy < 400)) && job === this.job) await new Promise(ok => setTimeout(ok, 90));
        if (job !== this.job) return;
        await this.prepare(i);
        if (job !== this.job) return;
        this.count(i);
      }
      this.pages = this.counts.reduce((a, b) => a + b, 0);
      this.relabel();
    }
    get counted() { return !!this.book && this.counts.length === this.book.sections.length && !this.counts.includes(undefined); }
    pageNo(sec, page) {
      if (!this.counted) return '';
      let n = page + 1;
      for (let i = 0; i < sec; i++) n += this.counts[i];
      return String(n);
    }
    relabel() {
      this.sync();
      for (const v of [this.vp, this.vc, this.vn]) { v.l.label(); v.r.label(); }
      this.on.move(this.info());
    }

    // ---------- Konum <-> sayfa ----------
    texts(leaf) {
      if (leaf.tkey === leaf.key) return leaf.tlist;
      const w = document.createTreeWalker(leaf.flow, NodeFilter.SHOW_TEXT), list = [];
      let at = 0;
      for (let n; (n = w.nextNode());) { const len = plain(n.data).length; list.push({ n, at, len }); at += len; }
      leaf.tkey = leaf.key; leaf.tlist = list; leaf.tvis = list.filter(e => e.n.data.trim()); leaf.rcache = new Map();
      return list;
    }
    column(leaf, node, i) {
      const r = document.createRange(), len = node.data.length;
      r.setStart(node, Math.min(i, Math.max(0, len - 1))); r.setEnd(node, Math.min(len, i + 1));
      const q = r.getClientRects(), b = q[0];
      if (!b || (!b.width && !b.height)) return -1;
      return Math.floor(((b.left - leaf.flow.getBoundingClientRect().left) / this.k + 12) / this.L.step);
    }
    pageRange(leaf, page) {
      this.texts(leaf);
      if (!leaf.rcache.has(page)) leaf.rcache.set(page, [this.offsetOf(leaf, page), this.offsetOf(leaf, page + 1)]);
      return leaf.rcache.get(page);
    }
    // Verilen sütunda başlayan ilk harfin konumu (sütunlar metin sırasıyla artar, ikili arama yeter)
    offsetOf(leaf, page) {
      const list = this.texts(leaf), vis = leaf.tvis;
      if (page <= 0 || !vis.length) return 0;
      let lo = 0, hi = vis.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1, d = vis[m].n.data;
        if (this.column(leaf, vis[m].n, d.trimEnd().length - 1) >= page) hi = m; else lo = m + 1;
      }
      if (lo >= vis.length) { const e = list[list.length - 1]; return e.at + e.len; }
      const e = vis[lo];
      let a = 0, b = e.n.data.length - 1;
      while (a < b) {
        const m = (a + b) >> 1;
        let k = m, c = this.column(leaf, e.n, m);
        while (c < 0 && k < b) c = this.column(leaf, e.n, ++k); // daralmış boşlukların kutusu olmaz
        if (c >= page || c < 0) b = m; else a = k + 1;
      }
      return e.at + plain(e.n.data.slice(0, a)).length;
    }

    pageOf(sec, off) {
      const n = this.count(sec);
      if (n === 1 || off <= 0) return 0;
      this.measure.set(sec, 0, 'r');
      const list = this.texts(this.measure);
      let i = list.findIndex(e => off < e.at + e.len);
      if (i < 0) return n - 1;
      for (let raw = rawIndex(list[i].n.data, off - list[i].at); i < list.length; i++, raw = 0) {
        for (let k = raw; k < list[i].n.data.length && k < raw + 60; k++) { const c = this.column(this.measure, list[i].n, k); if (c >= 0) return clamp(c, 0, n - 1); }
      }
      return n - 1;
    }

    // ---------- Görünümler (tek sayfa ya da karşılıklı iki sayfa) ----------
    views(sec) { const c = this.count(sec); return this.L.spread ? Math.ceil(c / 2) : c; }
    viewAt(sec, off) { const p = this.pageOf(sec, off); return { sec, i: this.L.spread && this.count(sec) > 1 ? p >> 1 : p }; }
    okSec(s) { return s >= 0 && s < this.book.sections.length && this.book.sections[s].ok; }
    after(v) { if (v.i + 1 < this.views(v.sec)) return { sec: v.sec, i: v.i + 1 }; return this.okSec(v.sec + 1) ? { sec: v.sec + 1, i: 0 } : null; }
    before(v) { if (v.i > 0) return { sec: v.sec, i: v.i - 1 }; return this.okSec(v.sec - 1) ? { sec: v.sec - 1, i: this.views(v.sec - 1) - 1 } : null; }
    fill(view, v) {
      view.v = v;
      view.l.el.classList.toggle('void', !!v && this.L.spread && v.sec === 0 && this.count(0) === 1); // kapakta solda sayfa yok
      if (!v) { view.l.set(-1, null, 'l'); view.r.set(-1, null, 'r'); return; }
      const c = this.count(v.sec);
      if (!this.L.spread) { view.l.set(-1, null, 'l'); view.r.set(v.sec, v.i, 'r'); }
      else if (c === 1) { view.l.set(-1, null, 'l'); view.r.set(v.sec, 0, 'r'); }
      else { view.l.set(v.sec, v.i * 2, 'l'); view.r.set(v.sec, v.i * 2 + 1 < c ? v.i * 2 + 1 : null, 'r'); }
    }
    show(v, keep) {
      this.fill(this.vc, v);
      this.fill(this.vp, this.before(v));
      this.fill(this.vn, this.after(v));
      this.rest();
      if (!keep) this.anchor = this.here();
      this.moved();
    }
    // Duruk hâl: yalnızca geçerli görünüm açık. Telefonda komşu sayfalar onun altında boyanmış bekler,
    // böylece sayfa çevrilmeye başlarken boyama beklenmez.
    rest() {
      const { vp, vc, vn } = this, sp = this.L.spread;
      for (const view of [vp, vc, vn]) for (const f of [view.l, view.r]) {
        const l = f === view.l, use = sp || !l, on = view === vc && use;
        const under = this.hot && !on && use && view.v && !isVoid(l ? vc.l : vc.r) && !isVoid(f);
        f.hold.className = 'hold';
        f.hold.style.cssText = `left:${l ? 0 : this.L.spine}px;` + (on ? 'z-index:3' : under ? `z-index:${view === vn ? 2 : 1}` : 'visibility:hidden');
        f.hold.ariaHidden = on ? null : 'true';
        if (on || under) this.dress(f);
        f.el.style.cssText = ''; f.shade.style.cssText = '';
      }
      if (!sp && vc.v) this.dress(this.back);
      this.back.hold.className = 'hold'; this.back.el.style.cssText = '';
      this.back.hold.style.cssText = this.hot && !sp && vc.v ? 'z-index:0' : 'visibility:hidden';
      this.cast.style.cssText = 'visibility:hidden';
      this.box.classList.remove('flipping', 'folding');
      this.box.classList.toggle('at-cover', this.vc.l.el.classList.contains('void'));
    }
    here() {
      const f = this.vc.l.page !== null ? this.vc.l : this.vc.r;
      return { sec: f.sec, off: f.page ? f.range()[0] : 0 };
    }
    hereEnd() {
      const f = this.vc.r.page !== null ? this.vc.r : this.vc.l;
      return { sec: f.sec, off: this.book.sections[f.sec].solo ? 0 : f.range()[1] };
    }
    info() {
      this.sync();
      const b = this.book, a = this.anchor, s = b.sections[a.sec], end = this.hereEnd();
      const atEnd = !this.vn.v && a.sec === b.sections.length - 1;
      const ch = b.chapterAt(end.sec, Math.max(a.sec === end.sec ? a.off : 0, end.off - 1));
      const idx = ch ? b.toc.indexOf(ch) : -1;
      const nx = b.toc.slice(idx + 1).find(t => t.sec > a.sec || (t.sec === a.sec && t.off > a.off));
      const endAt = nx ? b.sections[nx.sec].start + nx.off : b.total, at = s.start + a.off;
      return { pct: atEnd ? 1 : at / b.total, at, chapter: ch ? ch.label : '', toc: idx, left: Math.max(0, endAt - at), page: this.pageNo((this.vc.r.page !== null ? this.vc.r : this.vc.l).sec, (this.vc.r.page !== null ? this.vc.r : this.vc.l).page), pages: this.counted ? this.pages : 0, first: !this.vp.v, last: atEnd };
    }
    moved() {
      const i = this.info(), t = this.L.spread ? 14 : 0;
      this.stackL.style.width = Math.round(2 + i.pct * t) + 'px'; this.stackR.style.width = Math.round(2 + (1 - i.pct) * t) + 'px';
      this.on.move(i);
      const sec = this.vc.v.sec, job = this.job;
      this.prepareAround(sec).then(() => { // komşu bölüm hazır olunca boş kalan görünümü doldur
        if (job !== this.job || this.flip || this.pend || !this.vc.v || this.vc.v.sec !== sec) return;
        const had = this.vp.v && this.vn.v;
        if (!this.vp.v) this.fill(this.vp, this.before(this.vc.v));
        if (!this.vn.v) this.fill(this.vn, this.after(this.vc.v));
        if (this.hot && !had) this.rest();
      });
    }

    async goTo(sec, off, push) {
      if (!this.book) return;
      if (this.flip) this.settle(true);
      this.sync();
      if (push) { this.hist.push(this.here()); if (this.hist.length > 30) this.hist.shift(); }
      const job = this.job;
      await this.prepareAround(sec);
      if (job !== this.job) return;
      this.show(this.viewAt(sec, off));
      this.anchor = { sec, off: Math.max(off, this.anchor.sec === sec ? this.anchor.off : 0) };
    }
    goPct(p) {
      const at = clamp(p, 0, .99999) * this.book.total;
      const i = this.book.sections.findIndex((s, k, a) => k === a.length - 1 || a[k + 1].start > at);
      return this.goTo(i, Math.floor(at - this.book.sections[i].start));
    }
    goBack() { const h = this.hist.pop(); if (h) this.goTo(h.sec, h.off); return !!h; }

    // ---------- Sayfa çevirme ----------
    turn(dir) {
      if (!this.ready) return;
      if (this.flip) this.settle(true);
      if (!this.begin(dir, false)) { this.on.edge(dir); return; }
      this.play(dir > 0 ? 1 : 0, 760 / this.S.speed, ease, true);
    }
    // Çevirme bittikten sonraya bırakılan iş (yeni komşu sayfanın hazırlanması) burada yapılır
    sync() { const fn = this.pend; if (!fn) return; clearTimeout(this.pendT); this.pend = null; fn(); }
    begin(dir, top) {
      this.sync();
      const other = dir > 0 ? this.vn : this.vp;
      if (!other.v || !this.ready) return false;
      const a = dir > 0 ? this.vc : other, b = dir > 0 ? other : this.vc, sp = this.L.spread;
      const f = this.flip = { dir, a, b, top, p: dir > 0 ? 0 : 1, dy: 0, kind: this.S.effect, raf: 0 };
      this.busy = performance.now();
      this.box.classList.add('flipping');
      const z = (leaf, n, left) => { leaf.hold.style.cssText = `left:${left}px;z-index:${n}`; };
      const X = this.L.spine, idle = dir > 0 ? this.vp : this.vn;
      // Bu çevirmede yeri olmayan görünüm en altta kalır; üstünde sayfa yoksa (kapağın solu) gizlenir
      if (this.hot) for (const l of [idle.l, idle.r]) if (l.hold.style.visibility !== 'hidden') { if (sp && isVoid(a.l)) l.hold.style.visibility = 'hidden'; else l.hold.style.zIndex = 0; }
      this.box.classList.toggle('folding', f.kind === 'kivrim');
      if (f.kind === 'kivrim') {
        if (sp) z(a.l, 1, 0);
        z(b.r, 2, X); z(a.r, 4, X);
        f.flap = sp ? b.l : this.back;
        z(f.flap, 6, X);
        if (this.hot) { a.r.hold.classList.add('fold'); f.flap.hold.classList.add('fold'); }
        for (const [l, e] of [[f.flap, this.curl], [a.r, this.bend], [b.r, this.under]]) if (e.parentNode !== l.sb) l.sb.appendChild(e);
        this.cast.style.cssText = `left:${X}px;z-index:5`;
      } else {
        const [lo, hi] = [b, a];
        for (const [v, n] of [[lo, 1], [hi, 3]]) { if (sp) z(v.l, n, 0); z(v.r, n, X); }
        if (f.kind === 'kaydir') for (const l of [b.l, b.r]) { l.shade.style.display = 'block'; l.shade.style.transform = `scale(${this.L.pw / B},${this.L.ph / B})`; }
      }
      this.draw();
      return true;
    }
    play(to, dur, fn, fresh) {
      const f = this.flip, from = f.p, dy0 = f.dy, d = Math.max(140, dur * Math.max(.35, Math.abs(to - from))), hot = this.hot;
      let t0 = performance.now(), at = fresh ? 0 : 8, was = 0;
      if (hot && f.kind === 'kivrim') fn = this.L.spread ? (fresh ? LAY : LAY_GO) : to === 1 ? (fresh ? LEAVE : LET_GO) : fresh ? ENTER : fn;
      if (this.S.sound && f.kind !== 'yok' && !f.rung && to === (f.dir > 0 ? 1 : 0)) { f.rung = true; rustle(this.S.speed); }
      if (f.kind === 'yok') { f.p = to; this.settle(); return; }
      cancelAnimationFrame(f.raf);
      const step = now => {
        // Telefonda saat ilk kare ekrana gelince başlar. Geciken bir kare hareketi sıçratmaz, biraz uzatır; uzama toplamda 120 ms'yi geçmez
        if (hot) { if (was) at = Math.max(at + Math.min(now - was, 34), now - t0 - 120); else t0 = now; was = now; }
        const t = clamp((hot ? at : now - t0) / d, 0, 1);
        f.p = from + (to - from) * fn(t); f.dy = dy0 * (1 - t);
        if (t < 1) { this.draw(); f.raf = requestAnimationFrame(step); } else this.settle();
      };
      f.target = to; f.raf = requestAnimationFrame(step);
      // Pencere gizliyken kare gelmez; çevirme yarım kalmasın
      clearTimeout(f.guard); f.guard = setTimeout(() => { if (this.flip === f) { f.p = to; this.settle(); } }, hot ? d * 2 + 900 : d + 400);
    }
    // Çevirmeyi bitirir; force: yarım kalmış animasyonu hedefine ulaşmış sayar
    settle(force) {
      const f = this.flip;
      if (!f) return;
      cancelAnimationFrame(f.raf); clearTimeout(f.guard);
      if (force) f.p = f.target === undefined ? (f.dir > 0 ? 0 : 1) : f.target;
      const done = f.dir > 0 ? f.p > .5 : f.p < .5;
      this.flip = null; this.busy = performance.now();
      if (!done) { this.rest(); return; }
      const { vp, vc, vn } = this;
      if (f.dir > 0) { this.vp = vc; this.vc = vn; this.vn = vp; } else { this.vn = vc; this.vc = vp; this.vp = vn; }
      this.rest();
      const next = () => {
        if (f.dir > 0) this.fill(this.vn, this.after(this.vc.v)); else this.fill(this.vp, this.before(this.vc.v));
        this.rest(); this.anchor = this.here(); this.moved();
      };
      if (!this.hot || force) { next(); return; }
      // Son kare ekrana gelsin, komşu sayfa ondan sonra hazırlansın
      this.anchor = this.here(); this.pend = next; this.pendT = setTimeout(() => this.sync(), 50);
    }

    draw() {
      const f = this.flip, { pw: W, ph: H, spread } = this.L, p = f.p;
      if (f.kind !== 'kivrim') {
        const w = spread ? W * 2 : W;
        for (const l of [f.a.l, f.a.r]) {
          if (f.kind === 'kaydir') { l.hold.style.transform = `translateX(${-p * w * 1.04}px)`; }
          else l.hold.style.opacity = 1 - p;
        }
        if (f.kind === 'kaydir') for (const l of [f.b.l, f.b.r]) l.shade.style.opacity = .28 * (1 - p);
        return;
      }
      // Kâğıdın köşesi C=(W, cy), çekildiği nokta P; başlangıç noktası sırt çizgisi
      const cy = f.top ? 0 : H, up = f.top ? 1 : -1;
      const lift = Math.sin(Math.PI * Math.pow(p, .8)) * H * .15;
      let x = W - 2 * W * p, y = cy + up * lift + f.dy * Math.sin(Math.PI * clamp(p, 0, 1));
      // Kâğıt sırttan kopamaz: P, sırtın iki ucuna sayfanın izin verdiğinden uzak olamaz
      let r = Math.hypot(x, y - cy);
      if (r > W) { x *= W / r; y = cy + (y - cy) * W / r; }
      const fy = H - cy, D = Math.hypot(W, H);
      r = Math.hypot(x, y - fy);
      if (r > D) { x *= D / r; y = fy + (y - fy) * D / r; }

      let vx = W - x, vy = cy - y, d = Math.hypot(vx, vy);
      if (d < .6) { vx = .6; vy = 0; d = .6; x = W - .6; y = cy; }
      const nx = vx / d, ny = vy / d, mx = (W + x) / 2, my = (cy + y) / 2;
      const rect = [[0, 0], [W, 0], [W, H], [0, H]];
      const keep = cut(rect, mx, my, -nx, -ny), fold = cut(rect, mx, my, nx, ny);
      const poly = q => q.length > 2 ? `polygon(${q.map(c => c[0].toFixed(1) + 'px ' + c[1].toFixed(1) + 'px').join(',')})` : 'polygon(0 0,0 0,0 0)';

      const front = f.a.r.el.style, flap = f.flap.el.style;
      // Ön yüzdeki (x,y), arka yüzde u=W-x noktasıdır; kat çizgisine göre yansıması düz bir dönüştür
      const a = 2 * nx * nx - 1, b = 2 * nx * ny, k = (W - mx) * nx - my * ny;
      const M = [a, b, -b, 1 - 2 * ny * ny, W - 2 * k * nx, -2 * k * ny];
      if (this.hot) {
        // Kabın sağ kenarı kat çizgisine oturur ve ötesini keser; içindeki yaprak ters yönde döndürülür, yerinde kalır
        const S = this.L.hs, ox = mx - S * nx + S * ny, oy = my - S * ny - S * nx;
        const inv = [nx, -ny, ny, nx, -(nx * ox + ny * oy), ny * ox - nx * oy];
        f.a.r.hold.style.transform = f.flap.hold.style.transform = mat([nx, ny, -ny, nx, ox, oy]);
        front.transform = mat(inv); flap.transform = mat(mul(inv, M));
      } else {
        front.clipPath = poly(keep);
        flap.transform = mat(M); flap.clipPath = poly(fold.map(([u, v]) => [W - u, v]));
      }

      // Işık ve gölge: kat çizgisi boyunca uzanan şeritler
      const len = D * 2, high = Math.sin(Math.PI * clamp(p, 0, 1));
      const strip = (e, ox, oy, dx, dy, w, o) => {
        const s = e.style, u = w / B, v = len / B;
        s.transform = mat([dx * u, dy * u, -dy * v, dx * v, ox + dy * D, oy - dx * D]); s.opacity = o.toFixed(3);
      };
      const depth = d / 2;
      // Yaprak sola yatarken ya da soldan çıkarken kıvrım gölgesi tümüyle söner; yoksa çevirme bitince birden silinirdi
      const lay = clamp((p - .76) / .24, 0, 1), full = .35 + .65 * Math.min(1, depth / (W * .2));
      strip(this.curl, W - mx, my, -nx, ny, clamp(depth, 6, W * .34), spread || this.hot ? full * (1 - lay * lay * (3 - 2 * lay)) : .35 + (full - .35) * (1 - Math.max(0, p - .86) / .14 * .9));
      strip(this.bend, mx, my, -nx, -ny, clamp(depth * .5, 4, W * .16), Math.min(1, high * 1.6));
      strip(this.under, mx, my, nx, ny, clamp(depth * .9, 8, W * .4), Math.min(1, high * 1.5));

      // Kıvrılan kâğıdın serbest kenarlarının altına düşen gölge
      const side = fold.filter(c => c[0] > W - .5).map(c => c[1]), edge = fold.filter(c => Math.abs(c[1] - cy) < .5).map(c => c[0]);
      this.cast.style.transform = mat(M);
      const y0 = Math.min(...side, H), y1 = Math.max(...side, 0), x0 = Math.min(...edge, W), x1 = Math.max(...edge, 0), sw = 10 + 26 * high;
      // Üst köşeden çevirirken parçalar dikey olarak aynalanır
      const put = (e, on, l, t, w, h) => { const s = e.style; s.opacity = on ? (high * .9).toFixed(3) : 0; if (on) s.transform = mat([w / B, 0, 0, (f.top ? -h : h) / B, l, f.top ? t + h : t]); };
      const hs = sw * .7, ty = f.top ? -hs : H, A = side.length > 1, E = edge.length > 1;
      put(this.castA, A, -sw, y0, sw, y1 - y0); put(this.castB, E, W - x1, ty, x1 - x0, hs); put(this.castC, A && E, -sw, ty, sw, hs);
    }

    // ---------- Dokunma ve fare ----------
    bindPointer() {
      let g = null, wheel = 0, wt = 0;
      const st = this.stage;
      const inText = (e, leaf) => { const r = leaf.clip.getBoundingClientRect(); return e.clientX > r.left - 4 && e.clientX < r.right + 4 && e.clientY > r.top && e.clientY < r.bottom; };
      const local = (e, q) => { const r = q || this.box.getBoundingClientRect(); return [(e.clientX - r.left) / this.k - this.L.spine, (e.clientY - r.top) / this.k]; };
      const selected = () => { const s = getSelection(); return s && !s.isCollapsed && st.contains(s.anchorNode); };

      st.addEventListener('pointerdown', e => {
        if (!this.ready || e.button || (g && g.id !== e.pointerId)) return;
        this.busy = performance.now();
        const leafEl = e.target.closest && e.target.closest('.leaf');
        const onText = leafEl && leafEl.leaf && !leafEl.leaf.el.classList.contains('solo') && inText(e, leafEl.leaf);
        g = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), had: selected(), drag: false, free: e.pointerType !== 'mouse' || !onText, lx: e.clientX, lt: performance.now(), v: 0 };
        if (g.free && e.pointerType === 'mouse') e.preventDefault();
      });
      st.addEventListener('pointermove', e => {
        if (!g || g.id !== e.pointerId) return;
        const dx = e.clientX - g.x, dy = e.clientY - g.y;
        if (!g.drag) {
          if (!g.free || g.dead) return;
          if (Math.hypot(dx, dy) < 9) return;
          if (Math.abs(dx) < Math.abs(dy) || selected()) { g.dead = true; return; }
          if (this.flip) this.settle(true);
          g.box = this.box.getBoundingClientRect(); // kitap sürüklerken yer değiştirmez, bir kez ölçmek yeter
          const [x, y] = local(e, g.box);
          const dir = dx < 0 ? 1 : -1;
          if (!this.begin(dir, y < this.L.ph * .4)) { g.dead = true; this.on.edge(dir); return; }
          g.drag = true; g.dir = dir; g.sx = x;
          const W = this.L.pw, L = this.L.spread ? -W : 0;
          g.gain = dir > 0 ? 1 / Math.max(W * .3, x - L) : 1 / Math.max(W * .3, W - x);
          try { st.setPointerCapture(e.pointerId); } catch (_) { /* önemsiz */ }
        }
        const now = performance.now();
        if (now > g.lt) { g.v = g.v * .5 + (e.clientX - g.lx) / (now - g.lt) * .5; g.lx = e.clientX; g.lt = now; }
        const f = this.flip;
        if (!f) return;
        const m = (local(e, g.box)[0] - g.sx) * g.gain;
        f.p = clamp(g.dir > 0 ? -m : 1 - m, 0, 1);
        f.dy = clamp(dy / this.k * .8, -this.L.ph * .4, this.L.ph * .4);
        if (!f.req) { f.req = true; requestAnimationFrame(() => { f.req = false; if (this.flip === f && f.target === undefined) this.draw(); }); }
      });
      const end = e => {
        if (!g || g.id !== e.pointerId) return;
        const q = g; g = null;
        if (q.drag) {
          const f = this.flip;
          if (!f) return;
          const done = q.dir > 0 ? f.p : 1 - f.p, v = -q.v * q.dir;
          const go = e.type !== 'pointercancel' && (v > .35 || (done > .32 && v > -.3));
          this.play((q.dir > 0) === go ? 1 : 0, 620 / this.S.speed, easeOut);
          return;
        }
        if (e.type === 'pointercancel' || performance.now() - q.t > 450 || Math.hypot(e.clientX - q.x, e.clientY - q.y) > 9) return;
        if (q.had) { getSelection().removeAllRanges(); return; }
        setTimeout(() => { if (!selected()) this.tap(e); }, 0);
      };
      st.addEventListener('pointerup', end);
      st.addEventListener('pointercancel', end);
      st.addEventListener('click', e => { if (e.target.closest('a')) e.preventDefault(); });
      st.addEventListener('mousedown', e => { if (g && g.free && !e.target.closest('mark')) e.preventDefault(); });
      st.addEventListener('dragstart', e => e.preventDefault());
      st.addEventListener('wheel', e => {
        if (e.ctrlKey) return;
        const now = performance.now();
        if (now - wt > 260) wheel = 0;
        wt = now; wheel += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (Math.abs(wheel) > 60 && !this.flip) { this.turn(wheel > 0 ? 1 : -1); wheel = 0; }
      }, { passive: true });
    }
    tap(e) {
      const t = e.target;
      const a = t.closest('a[data-to],a[data-ext]'), m = t.closest('mark[data-note]'), im = t.closest('.lf-flow img');
      if (a) { a.dataset.ext ? this.on.link(a.dataset.ext) : this.on.jump(a.dataset.to); return; }
      if (m) { this.on.note(m.dataset.note, m.getBoundingClientRect()); return; }
      const z = e.clientX / this.stage.clientWidth;
      if (z < .24) this.turn(-1); else if (z > .76) this.turn(1);
      else if (im && !t.closest('.solo')) this.on.image(im.src);
      else this.on.center();
    }

    // Seçili metni kitap konumuna çevirir
    selection() {
      const s = getSelection();
      if (!s || s.isCollapsed || !s.rangeCount) return null;
      const r = s.getRangeAt(0), host = n => (n.nodeType === 1 ? n : n.parentElement).closest('.leaf');
      const A = host(r.startContainer);
      if (!A || !A.leaf || A.leaf.page === null || (A.leaf !== this.vc.l && A.leaf !== this.vc.r)) return null;
      const L = A.leaf, bk = L.flow.firstElementChild;
      const at = (n, o) => { const q = document.createRange(); q.setStart(bk, 0); q.setEnd(n, o); return plain(q.toString()).length; };
      const a = at(r.startContainer, r.startOffset);
      const b = A.contains(r.endContainer) ? at(r.endContainer, r.endOffset) : L.range()[1];
      const text = this.book.sections[L.sec].text.slice(a, b);
      return text.trim() ? { sec: L.sec, a, b, text: text.replace(/\s+/g, ' ').trim(), rect: r.getBoundingClientRect() } : null;
    }

    search(q) {
      const out = [], n = q.toLocaleLowerCase('tr');
      if (n.length < 2) return out;
      this.book.sections.forEach((s, sec) => {
        const t = s.low || (s.low = s.text.toLocaleLowerCase('tr'));
        for (let i = t.indexOf(n); i >= 0 && out.length < 300; i = t.indexOf(n, i + n.length)) {
          const a = Math.max(0, i - 48), b = Math.min(s.text.length, i + n.length + 70);
          out.push({ sec, a: i, b: i + n.length, pre: (a ? '…' : '') + s.text.slice(a, i), hit: s.text.slice(i, i + n.length), post: s.text.slice(i + n.length, b) + '…' });
        }
      });
      return out;
    }
    async showFound(r) {
      const old = this.find;
      this.find = r;
      if (old) this.refresh(old.sec);
      if (r) { this.refresh(r.sec); await this.goTo(r.sec, r.a, true); }
    }
  }

  // Tam sayfa resim sayfaya oranca uymazsa boşluk, resmin kenar rengiyle doldurulur
  function edgeColor(im) {
    try {
      const c = document.createElement('canvas'); c.width = c.height = 12;
      const g = c.getContext('2d'); g.drawImage(im, 0, 0, 12, 12);
      const d = g.getImageData(0, 0, 12, 12).data, t = [0, 0, 0];
      let n = 0;
      for (let y = 0; y < 12; y++) for (const x of [0, 11]) { const i = (y * 12 + x) * 4; for (let k = 0; k < 3; k++) t[k] += d[i + k]; n++; }
      return `rgb(${t.map(v => Math.round(v / n)).join(',')})`;
    } catch (_) { return ''; }
  }

  const isVoid = leaf => leaf.el.classList.contains('void');

  // Kenar boşlukları düşülünce kitaba kalan yer
  function space(w, h, spread, framed, low) {
    if (low && framed) return [w - 28, h - 12];
    if (spread) return [w - clamp(w * .07, 44, 150), h - clamp(h * .07, 28, 76)];
    const ins = framed ? (w < 700 ? 12 : 26) : 0;
    return [w - ins * 2, h - ins * 2];
  }

  // Dışbükey çokgeni bir doğrunun (n yönündeki) tarafına kırpar
  function cut(pts, mx, my, nx, ny) {
    const out = [], s = p => (p[0] - mx) * nx + (p[1] - my) * ny;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], u = s(a), v = s(b);
      if (u >= 0) out.push(a);
      if ((u >= 0) !== (v >= 0)) { const t = u / (u - v); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    return out;
  }

  function wrap(root, a, b, fn) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), hits = [];
    let at = 0;
    for (let n; (n = w.nextNode());) {
      const len = plain(n.data).length;
      if (at + len > a && at < b) hits.push([n, Math.max(0, a - at), Math.min(len, b - at), len]);
      at += len;
      if (at >= b) break;
    }
    for (let [n, i, j, len] of hits) {
      if (!plain(n.data).slice(i, j).trim()) continue;
      if (j < len) n.splitText(rawIndex(n.data, j));
      if (i > 0) n = n.splitText(rawIndex(n.data, i));
      const m = document.createElement('mark');
      fn(m); n.replaceWith(m); m.appendChild(n);
    }
  }

  window.Reader = Reader;
})();
