'use strict';
// EPUB 2/3 çözücü. Kitabı, okuyucunun sayfalara dökebileceği temizlenmiş bölümlere çevirir.
(function () {
  const SHY = '\u00AD', SHY_RE = /\u00AD/g;
  const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' };
  const BIG = 60000, CHUNK = 30000; // çok uzun bölümler parçalara ayrılır

  const xml = s => new DOMParser().parseFromString(s.replace(/^\uFEFF/, ''), 'application/xml');
  const all = (n, name) => [...n.getElementsByTagNameNS('*', name)];
  const one = (n, name) => all(n, name)[0] || null;
  const txt = n => n ? n.textContent.replace(/\s+/g, ' ').trim() : '';

  function join(base, rel) {
    try { rel = decodeURIComponent(rel); } catch (_) { /* olduğu gibi kalsın */ }
    const parts = rel.startsWith('/') ? [] : base.split('/').slice(0, -1);
    for (const p of rel.split('/')) {
      if (p === '..') parts.pop();
      else if (p && p !== '.') parts.push(p);
    }
    return parts.join('/');
  }

  function hash(s) {
    let a = 0x811c9dc5, b = 5381;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = (Math.imul(b, 33) + c) | 0; }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }

  // ---- CSS: kitabın stilini korur, okuyucu ayarlarının (font, renk, aralık) önüne geçmesini engeller ----
  function splitSel(s) {
    const out = []; let d = 0, cur = '';
    for (const c of s) {
      if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--;
      if (c === ',' && !d) { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur);
    return out.map(x => x.trim()).filter(Boolean);
  }

  function absSize(v) {
    const m = /^([\d.]+)(px|pt|rem)$/.exec(v);
    if (m) { const k = m[1] / (m[2] === 'px' ? 16 : m[2] === 'pt' ? 12 : 1); return `calc(var(--fs) * ${+k.toFixed(3)})`; }
    const names = { 'xx-small': .6, 'x-small': .75, small: .89, medium: 1, large: 1.2, 'x-large': 1.5, 'xx-large': 2 };
    return names[v] ? `calc(var(--fs) * ${names[v]})` : null;
  }

  const DROP = ['color', 'background', 'position', 'top', 'left', 'right', 'bottom', 'z-index', 'overflow', 'columns', 'column-count',
    'column-width', 'user-select', '-webkit-user-select', 'hyphens', '-webkit-hyphens', 'transform', 'animation', 'transition', 'opacity', 'visibility', 'content'];

  function tame(st, heading, body) {
    for (const p of DROP) st.removeProperty(p);
    if (body) for (const p of ['margin', 'padding', 'width', 'height', 'max-width', 'font-size']) st.removeProperty(p);
    for (const p of ['width', 'height', 'min-width', 'min-height', 'margin-top', 'margin-bottom']) if (/v[wh]/.test(st.getPropertyValue(p))) st.removeProperty(p);
    const fs = absSize(st.getPropertyValue('font-size'));
    if (fs) st.setProperty('font-size', fs);
    const ff = st.getPropertyValue('font-family');
    if (ff && !/monospace|courier|consolas/i.test(ff)) st.setProperty('font-family', `var(--uf, ${ff})`);
    if (st.getPropertyValue('line-height')) st.setProperty('line-height', heading ? '1.25' : 'var(--lh)');
    if (!heading && /^(justify|left|start)$/.test(st.getPropertyValue('text-align'))) st.setProperty('text-align', 'var(--ta)');
    for (const side of ['before', 'after']) {
      const v = st.getPropertyValue('page-break-' + side) || st.getPropertyValue('break-' + side);
      if (/always|page|left|right/.test(v)) { st.removeProperty('page-break-' + side); st.setProperty('break-' + side, 'column'); }
    }
  }

  function scopeCss(text, cls) {
    const sheet = new CSSStyleSheet();
    try { sheet.replaceSync(text); } catch (_) { return ''; }
    const walk = rules => {
      let out = '';
      for (const r of rules) {
        if (r instanceof CSSStyleRule) {
          let heading = false, body = false;
          const sel = splitSel(r.selectorText).map(s => {
            s = s.replace(/#(-?[_a-zA-Z][\w-]*)/g, '[data-id="$1"]');
            if (/\bh[1-6]\b/i.test(s)) heading = true;
            if (/^(html|body|:root)\b/i.test(s)) {
              if (/^(html|body|:root|html\s*>?\s*body)$/i.test(s)) body = true;
              return s.replace(/^html\s*>?\s*body|^(html|body|:root)/i, '.bk.' + cls);
            }
            return `.bk.${cls} ${s}`;
          }).join(',');
          tame(r.style, heading, body);
          if (r.style.length) out += `${sel}{${r.style.cssText}}\n`;
        } else if (r instanceof CSSFontFaceRule) out += r.cssText + '\n';
        else if (r instanceof CSSMediaRule && !/amzn|print/i.test(r.conditionText)) out += `@media ${r.conditionText}{${walk(r.cssRules)}}\n`;
      }
      return out;
    };
    return walk(sheet.cssRules);
  }

  // ---- Türkçe heceleme: kural tabanlı ve kesin; tarayıcı sözlüğüne gerek yok ----
  const VOW = 'aeıioöuüâîûAEIİOÖUÜÂÎÛ';
  function hyphenTr(word) {
    if (word.length < 5) return word;
    let out = '', from = 0, first = true;
    for (let i = 0; i < word.length; i++) {
      if (!VOW.includes(word[i])) continue;
      if (first) { first = false; continue; }
      const cut = VOW.includes(word[i - 1]) ? i : i - 1;
      if (cut - from >= 1 && cut >= 2 && word.length - cut >= 2) { out += word.slice(from, cut) + SHY; from = cut; }
    }
    return out + word.slice(from);
  }
  const WORD = /[A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]{5,}/g;
  function hyphenate(root) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      if (n.parentElement && n.parentElement.closest('h1,h2,h3,h4,h5,h6,pre,code')) continue;
      // Paragrafın son sözcüğü bölünmez; yoksa son satırda tek hece kalabiliyor
      let e = n;
      while (e && !(e.nextSibling && e.nextSibling.textContent.trim()) && !(e.nodeType === 1 && /^(P|LI|DIV|BLOCKQUOTE|TD|BODY)$/i.test(e.nodeName))) e = e.nextSibling || e.parentNode;
      const last = !e || !(e.nextSibling && e.nextSibling.textContent.trim()) || e.nodeType === 1 && /^(P|LI|DIV|BLOCKQUOTE|TD|BODY)$/i.test(e.nodeName);
      n.data = n.data.replace(WORD, (m, at, all) => last && !/[^\s.,;:!?…'"’”»)\]-]/.test(all.slice(at + m.length)) ? m : hyphenTr(m));
    }
  }

  // ---- Metin konumları: yumuşak tireler sayılmaz, böylece ayar değişse de yer imleri kaymaz ----
  const plain = s => s.replace(SHY_RE, '');
  function rawIndex(data, k) {
    let i = 0;
    for (; i < data.length; i++) { if (data[i] === SHY) continue; if (k-- === 0) break; }
    return i;
  }

  const BLOCK_BAD = 'script,style,link,meta,iframe,object,embed,form,input,button,audio,video,title,base,template';

  class Book {
    static async open(buffer) { const b = new Book(); await b.load(buffer); return b; }

    async load(buffer) {
      const zip = this.zip = new Zip(buffer);
      const cont = zip.text('META-INF/container.xml');
      if (!cont) throw new Error('Bu dosya geçerli bir EPUB değil.');
      const root = one(xml(cont), 'rootfile');
      const opfPath = root && root.getAttribute('full-path');
      const opfText = opfPath && zip.text(opfPath);
      if (!opfText) throw new Error('Kitabın içerik dosyası bulunamadı.');
      const enc = zip.text('META-INF/encryption.xml');
      this.locked = new Set();
      if (enc) {
        for (const d of all(xml(enc), 'EncryptedData')) {
          const ref = one(d, 'CipherReference');
          if (ref) this.locked.add(join('', ref.getAttribute('URI') || ''));
        }
        if ([...this.locked].some(p => /\.x?html?$/i.test(p))) throw new Error('Bu kitap kopya korumalı (DRM); açılamıyor.');
      }
      const opf = xml(opfText);
      this.urls = new Map();

      const meta = one(opf, 'metadata') || opf;
      const uid = opf.documentElement.getAttribute('unique-identifier');
      const idEl = all(meta, 'identifier').find(x => x.getAttribute('id') === uid) || one(meta, 'identifier');
      this.title = txt(one(meta, 'title')) || 'Adsız kitap';
      this.author = all(meta, 'creator').map(txt).filter(Boolean).join(', ');
      this.lang = (txt(one(meta, 'language')) || 'tr').toLowerCase();
      this.id = hash([txt(idEl), this.title, this.author].join('|'));

      const items = new Map();
      for (const it of all(one(opf, 'manifest') || opf, 'item'))
        items.set(it.getAttribute('id'), { path: join(opfPath, it.getAttribute('href') || ''), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '' });

      const spine = one(opf, 'spine');
      const docs = all(spine || opf, 'itemref').map(r => items.get(r.getAttribute('idref'))).filter(i => i && zip.find(i.path));
      if (!docs.length) throw new Error('Kitapta okunacak bölüm bulunamadı.');

      // Kapak
      const mc = all(meta, 'meta').find(m => m.getAttribute('name') === 'cover');
      const vals = [...items.values()];
      const cov = vals.find(i => /\bcover-image\b/.test(i.props)) || (mc && items.get(mc.getAttribute('content'))) || vals.find(i => /^image\//.test(i.type) && /cover|kapak/i.test(i.path));
      this.coverPath = cov && /^image\//.test(cov.type) ? cov.path : null;

      // Bölümler
      this.css = []; this.cssIndex = new Map(); this.sections = []; this.anchors = new Map();
      for (const d of docs) this.addDoc(d.path);
      if (!this.sections.length) throw new Error('Kitapta okunacak metin bulunamadı.');
      let at = 0;
      for (const s of this.sections) { s.start = at; at += Math.max(1, s.text.length); }
      this.total = at;

      // İçindekiler
      const nav = vals.find(i => /\bnav\b/.test(i.props));
      const ncx = items.get(spine && spine.getAttribute('toc')) || vals.find(i => /dtbncx/.test(i.type));
      this.toc = [];
      if (nav) this.readNav(nav.path);
      if (!this.toc.length && ncx) this.readNcx(ncx.path);
      if (!this.toc.length) this.sections.forEach((s, i) => {
        const h = s.el.querySelector('h1,h2,h3');
        if (h && txt(h)) this.toc.push({ label: txt(h), depth: 0, sec: i, off: 0 });
      });
    }

    url(path) {
      if (this.urls.has(path)) return this.urls.get(path);
      let u = null;
      const b = !this.locked.has(path) && this.zip.bytes(path);
      if (b) u = URL.createObjectURL(new Blob([b], { type: MIME[(path.split('.').pop() || '').toLowerCase()] || 'application/octet-stream' }));
      this.urls.set(path, u);
      return u;
    }

    coverBlob() {
      const b = this.coverPath && this.zip.bytes(this.coverPath);
      return b ? new Blob([b], { type: MIME[this.coverPath.split('.').pop().toLowerCase()] || 'image/jpeg' }) : null;
    }

    sheet(path, text) {
      const key = path + (text ? hash(text) : '');
      if (this.cssIndex.has(key)) return this.cssIndex.get(key);
      const cls = 'c' + this.cssIndex.size;
      this.cssIndex.set(key, cls);
      const resolve = (p, t, depth) => (t || '')
        .replace(/@import\s+(?:url\()?["']?([^"')\s;]+)["']?\)?[^;]*;/gi, (_, r) => { const q = join(p, r); return depth < 4 ? resolve(q, this.zip.text(q), depth + 1) : ''; })
        .replace(/url\(\s*["']?([^"')]+)["']?\s*\)/gi, (m, r) => {
          if (/^(data|blob):/i.test(r)) return m;
          if (/^[a-z]+:/i.test(r) || !/\.(ttf|otf|woff2?)([?#]|$)/i.test(r)) return 'url("")';
          return `url("${this.url(join(p, r.replace(/[?#].*$/, ''))) || ''}")`;
        });
      this.css.push(scopeCss(resolve(path, text || this.zip.text(path), 0), cls));
      return cls;
    }

    addDoc(path) {
      const src = this.zip.text(path);
      let doc = new DOMParser().parseFromString(src, 'application/xhtml+xml');
      if (doc.getElementsByTagName('parsererror').length) doc = new DOMParser().parseFromString(src, 'text/html');
      const body = doc.body || one(doc, 'body');
      if (!body) return;
      const cls = [];
      for (const l of doc.querySelectorAll('link[rel~="stylesheet"], style'))
        cls.push(l.localName === 'style' ? this.sheet(path, l.textContent) : this.sheet(join(path, l.getAttribute('href') || '')));

      // Temizlik ekrana bağlı olmayan bir belgede yapılır; yoksa tarayıcı kitaptaki resim adreslerini istemeye kalkar
      const inert = document.implementation.createHTMLDocument(''), el = inert.createElement('div');
      el.className = ['bk', ...cls, body.getAttribute('class') || ''].join(' ').trim();
      el.lang = doc.documentElement.getAttribute('lang') || doc.documentElement.getAttribute('xml:lang') || this.lang;
      if (body.id) el.dataset.id = body.id;
      for (const c of [...body.childNodes]) el.appendChild(inert.importNode(c, true));
      this.clean(el, path);
      document.adoptNode(el);

      const text = plain(el.textContent);
      const imgs = el.querySelectorAll('img');
      if (!text.trim() && !imgs.length) return;
      const solo = !text.trim() && imgs.length === 1;
      if (solo) el.replaceChildren(imgs[0]);

      const parts = text.length > BIG ? this.split(el) : [el];
      this.anchors.set(path, { sec: this.sections.length, off: 0 });
      for (const p of parts) {
        const sec = this.sections.length;
        const s = { path, el: p, text: plain(p.textContent), solo, hy: /^tr/i.test(el.lang) };
        this.sections.push(s);
        for (const a of p.querySelectorAll('[data-id]')) {
          const k = path + '#' + a.dataset.id;
          if (!this.anchors.has(k)) this.anchors.set(k, { sec, node: a });
        }
      }
    }

    clean(el, path) {
      // Yalnızca tek resim taşıyan SVG'ler (kapak sayfaları) düz resme çevrilir
      for (const svg of el.querySelectorAll('svg')) {
        const im = svg.querySelectorAll('image');
        if (im.length === 1 && !svg.querySelector('path,text,rect,circle')) {
          const img = el.ownerDocument.createElement('img');
          img.setAttribute('src', im[0].getAttribute('href') || im[0].getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '');
          svg.replaceWith(img);
        }
      }
      for (const b of el.querySelectorAll(BLOCK_BAD)) b.remove();
      const w = document.createTreeWalker(el, NodeFilter.SHOW_COMMENT), dead = [];
      while (w.nextNode()) dead.push(w.currentNode);
      dead.forEach(n => n.remove());

      for (const n of el.querySelectorAll('*')) {
        for (const a of [...n.attributes]) {
          const name = a.name.toLowerCase();
          if (name.startsWith('on') || ['srcset', 'contenteditable', 'tabindex', 'bgcolor', 'color', 'face', 'background'].includes(name)) n.removeAttribute(a.name);
        }
        if (n.id) { n.dataset.id = n.id; n.removeAttribute('id'); }
        if (n.localName === 'a' && n.getAttribute('name')) n.dataset.id = n.dataset.id || n.getAttribute('name');
        if (n.style && n.getAttribute('style')) tame(n.style, /^h[1-6]$/.test(n.localName), false);
        if (n.localName === 'a' && n.hasAttribute('href')) {
          const h = n.getAttribute('href');
          n.removeAttribute('target');
          if (/^(https?|mailto):/i.test(h)) n.dataset.ext = h;
          else if (!/^[a-z]+:/i.test(h)) {
            const [f, frag] = h.split('#');
            n.dataset.to = (f ? join(path, f) : path) + (frag ? '#' + decodeURIComponent(frag) : '');
          }
          n.setAttribute('href', '#');
        }
        if (n.localName === 'img') {
          const s = n.getAttribute('src') || '';
          n.removeAttribute('src'); n.removeAttribute('width'); n.removeAttribute('height');
          if (/^data:image\//i.test(s)) n.setAttribute('src', s);
          else if (s && !/^[a-z]+:/i.test(s)) n.dataset.src = join(path, s);
        }
        if (n.localName === 'image' || n.localName === 'use') {
          for (const a of [...n.attributes]) if (/href$/.test(a.name) && !a.value.startsWith('#')) {
            const u = /^[a-z]+:/i.test(a.value) ? null : this.url(join(path, a.value));
            n.removeAttribute(a.name);
            if (u) n.setAttribute('href', u);
          }
        }
      }
    }

    split(el) {
      let host = el;
      while (host.children.length === 1 && host.firstElementChild.children.length > 1 && !host.firstElementChild.matches('p,table,ul,ol')) host = host.firstElementChild;
      const kids = [...host.childNodes];
      if (kids.length < 4) return [el];
      const chain = [];
      for (let n = host; n !== el; n = n.parentElement) chain.unshift(n);
      const parts = [];
      let into = null, len = Infinity;
      for (const k of kids) {
        if (len > CHUNK && k.nodeType === 1) {
          const r = el.cloneNode(false);
          into = r;
          for (const c of chain) { const x = c.cloneNode(false); into.appendChild(x); into = x; }
          parts.push(r); len = 0;
        }
        if (!into) continue;
        len += k.textContent.length;
        into.appendChild(k);
      }
      return parts.length ? parts : [el];
    }

    // "dosya#kimlik" -> { sec, off }
    resolve(to) {
      const a = this.anchors.get(to) || this.anchors.get(to.split('#')[0]);
      if (!a) return null;
      if (!a.node) return { sec: a.sec, off: 0 };
      if (a.off === undefined) {
        const r = document.createRange();
        r.setStart(this.sections[a.sec].el, 0); r.setEndBefore(a.node);
        a.off = plain(r.toString()).length;
      }
      return { sec: a.sec, off: a.off };
    }

    readNav(path) {
      const doc = xml(this.zip.text(path));
      const navs = all(doc, 'nav');
      const nav = navs.find(n => /\btoc\b/.test(n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '')) || navs[0];
      const walk = (ol, depth) => {
        for (const li of ol.children) {
          const a = [...li.children].find(c => /^(a|span)$/.test(c.localName));
          if (a) this.addToc(txt(a), a.getAttribute('href'), path, depth);
          const sub = [...li.children].find(c => c.localName === 'ol');
          if (sub) walk(sub, depth + 1);
        }
      };
      const ol = nav && one(nav, 'ol');
      if (ol) walk(ol, 0);
    }

    readNcx(path) {
      const map = one(xml(this.zip.text(path) || '<x/>'), 'navMap');
      const walk = (n, depth) => {
        for (const p of n.children) if (p.localName === 'navPoint') {
          const c = [...p.children].find(x => x.localName === 'content');
          this.addToc(txt([...p.children].find(x => x.localName === 'navLabel')), c && c.getAttribute('src'), path, depth);
          walk(p, depth + 1);
        }
      };
      if (map) walk(map, 0);
    }

    addToc(label, href, base, depth) {
      if (!label || !href) return;
      const [f, frag] = href.split('#');
      const at = this.resolve(join(base, f) + (frag ? '#' + decodeURIComponent(frag) : ''));
      if (at) this.toc.push({ label, depth: Math.min(depth, 4), sec: at.sec, off: at.off });
    }

    chapterAt(sec, off) {
      let best = null;
      for (const t of this.toc) if (t.sec < sec || (t.sec === sec && t.off <= off)) best = t;
      return best;
    }

    close() { for (const u of this.urls.values()) if (u) URL.revokeObjectURL(u); this.urls.clear(); }
  }

  window.Book = Book;
  window.TextPos = { SHY, plain, rawIndex, hyphenate, hyphenTr };
})();
