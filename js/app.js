'use strict';
// Arayüz: kitaplık, çubuklar, ayarlar, içindekiler, notlar, arama.
(function () {
  const $ = id => document.getElementById(id);
  const S = Settings, root = document.documentElement;
  // h('button.ico', {onclick}, ...çocuklar) — metinler her zaman düz metin olarak eklenir
  function h(tag, props, ...kids) {
    const [t, ...cls] = tag.split('.');
    const e = document.createElement(t || 'div');
    if (cls.length) e.className = cls.join(' ');
    for (const k in props || {}) {
      if (k === 'style') e.style.cssText = props[k];
      else if (k in e) e[k] = props[k]; else e.setAttribute(k, props[k]);
    }
    e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
    return e;
  }
  const icon = n => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#i-' + n); s.append(u); return s; };
  const COLORS = { sari: '#f2c230', yesil: '#5fbf74', mavi: '#58a9e6', pembe: '#ec7ba6' };

  const phone = Host.kind === 'android' || isIOS || matchMedia('(pointer: coarse)').matches;
  let book = null, rec = null, opening = 0;
  // Kitabın kâğıt boyu, çubuklar açıkken pencerede kalan yere göre seçilir. Çubukları gizlemek ve tam ekran bunu değiştirmez.
  const BARS = 102; // üst ve alt çubuk; style.css içindeki .fixed #stage ile aynı
  let room = null, leftFull = -1e4;
  function roomNow() {
    if (phone) return { w: $('stage').clientWidth, h: $('stage').clientHeight, keep: false };
    const full = document.fullscreenElement || performance.now() - leftFull < 600; // tam ekrandan çıkınca pencere biraz sonra küçülür
    if (!full || !room) room = { w: innerWidth, h: Math.max(240, innerHeight - BARS), keep: true };
    return room;
  }
  const reader = new Reader($('stage'), {
    phone, room: roomNow,
    move: onMove, center: () => { const q = document.body.classList.contains('quiet'); if (q && windowed()) setBars(true); else quiet(!q); },
    edge: dir => toast(dir > 0 ? 'Kitabın sonuna geldin.' : 'Kitabın başındasın.'),
    link: u => ask('Bağlantı tarayıcıda açılsın mı?', u, 'Aç').then(ok => ok && Host.post('open', u)),
    jump: to => { const at = book.resolve(to); if (at) reader.goTo(at.sec, at.off, true); },
    note: (id, r) => notePop(rec.notes.find(n => n.id === id), r),
    image: src => { $('viewer').firstElementChild.src = src; $('viewer').hidden = false; }
  });
  window.sahaf = { reader }; // hata ayıklama ve sınama için

  // ---------- Tema ----------
  const sysDark = matchMedia('(prefers-color-scheme: dark)');
  const activeTheme = () => S.auto ? (sysDark.matches ? S.night : S.day) : S.theme;
  let themeJob = 0;
  async function applyTheme() {
    const job = ++themeJob, id = activeTheme(), t = themeOf(id, S);
    root.classList.toggle('dark', t.ui === 'dark');
    for (const [k, v] of [['--paper', t.paper], ['--ink', t.ink], ['--soft', t.soft], ['--acc', t.acc], ['--desk', t.desk], ['--gs', t.shade], ['--gh', t.glow], ['--back', t.back]]) root.style.setProperty(k, v);
    reader.light(t.shade, t.ui === 'dark'); reader.paper(t.tex);
    $('warm').style.opacity = S.warm / 100 * .5;
    $('dark').style.opacity = (100 - S.bright) / 100 * .82;
    if (phone) { $('warm').hidden = !S.warm; $('dark').hidden = S.bright >= 100; } // boş dursa da her karede ekrana karıştırılırdı
    Host.post('theme', (document.body.classList.contains('read') ? (S.desk === 'tema' && innerWidth < 700 ? t.paper : t.desk) : getComputedStyle(root).getPropertyValue('--bg').trim()) + '|' + t.ui);
    const tex = t.tex ? await texture(t.tex) : 'none';
    let desk = 'none', tile = false;
    if (S.desk === 'resim') { const b = await Store.asset('desk').catch(() => null); if (b) desk = `url("${deskUrl(b)}")`; }
    else if (S.desk !== 'tema') { desk = await texture(S.desk); tile = S.desk === 'keten' || S.desk === 'kadife'; }
    if (job !== themeJob) return;
    root.style.setProperty('--tex', tex);
    root.style.setProperty('--texsize', t.tex === 'aged' ? '100% 100%' : 'auto');
    $('reader').style.backgroundImage = desk;
    $('reader').classList.toggle('tile', tile);
  }
  let du, dub;
  const deskUrl = b => { if (dub !== b.size + b.type) { if (du) URL.revokeObjectURL(du); du = URL.createObjectURL(b); dub = b.size + b.type; } return du; };
  sysDark.addEventListener('change', () => S.auto && applyTheme());
  matchMedia('(min-width: 700px)').addEventListener('change', () => applyTheme()); // ekran dönünce kenar rengi de değişir
  function setTheme(id) {
    S.auto = false; S.theme = id;
    if (themeOf(id, S).ui === 'dark') S.night = id; else S.day = id;
    saveSettings(); applyTheme();
  }
  const toggleNight = () => setTheme(themeOf(activeTheme(), S).ui === 'dark' ? S.day : S.night);

  // ---------- Kitaplık ----------
  let covers = [];
  function coverEl(b) {
    const c = h('div.cv');
    if (b.cover) { const u = URL.createObjectURL(Store.image(b.cover)); covers.push(u); c.append(h('img', { src: u, alt: '' })); }
    else c.append(h('div.fake', null, h('span', null, b.title), h('small', null, b.author || '')));
    return c;
  }
  async function drawLibrary() {
    const list = await Store.list();
    covers.forEach(URL.revokeObjectURL); covers = [];
    const cmp = (f) => (a, b) => f(a).localeCompare(f(b), 'tr');
    list.sort({ son: (a, b) => (b.read || b.added) - (a.read || a.added), ad: cmp(b => b.title), yazar: cmp(b => b.author || 'zzz'), eklenme: (a, b) => b.added - a.added }[S.sort]);
    const q = $('lib-q').value.trim().toLocaleLowerCase('tr');
    const hits = list.filter(b => !q || (b.title + ' ' + b.author).toLocaleLowerCase('tr').includes(q));
    const last = !q && list.filter(b => b.read && b.pct < 1).sort((a, b) => b.read - a.read)[0];
    $('resume').hidden = !last;
    if (last) $('resume').replaceChildren(coverEl(last), h('div', null, h('p', null, 'Kaldığın yer: %' + Math.round(last.pct * 100)), h('h2', null, last.title), h('p', null, last.author || ''), h('button.primary', null, 'Okumaya devam et')));
    $('resume').onclick = last ? () => openBook(last.id) : null;
    $('grid').replaceChildren(...hits.map(b => h('article.bookc', null,
      h('button.op', { onclick: () => openBook(b.id), title: b.title }, coverEl(b), h('h3', null, b.title), h('p', null, b.author || 'Yazar belirtilmemiş'), h('div.prog', { 'aria-label': 'Okunan: %' + Math.round(b.pct * 100) }, h('i', { style: `width:${b.pct * 100}%` }))),
      h('button.ico.more', { title: 'Kitap seçenekleri', 'aria-label': b.title + ' seçenekleri', onclick: e => bookMenu(b, e.currentTarget.getBoundingClientRect()) }, icon('dots')))));
    $('lib-empty').hidden = !!hits.length;
    $('lib-empty').textContent = q ? `"${$('lib-q').value.trim()}" ile eşleşen kitap yok.` : 'Kitaplığın boş. "Kitap ekle" ile EPUB dosyası seç' + (phone ? '.' : ' ya da dosyayı bu pencereye sürükle.');
  }
  function bookMenu(b, r) {
    const it = (t, fn) => h('button.t', { onclick: () => { closePop(); fn(); } }, t);
    showPop('menu', r, it('Aç', () => openBook(b.id)),
      it('Baştan başla', async () => { const x = await Store.get(b.id); x.loc = null; x.pct = 0; await Store.put(x); openBook(b.id); }),
      it('Kitaplıktan sil', async () => { if (await ask('Kitap silinsin mi?', `"${b.title}" notları ve yer imleriyle birlikte bu cihazdaki kitaplıktan kaldırılacak.`, 'Sil', true)) { await Store.remove(b.id); drawLibrary(); } }));
  }

  async function addBuffers(bufs, open) {
    let last = null, bad = 0;
    for (const { name, buf } of bufs) {
      try { last = await Store.add(buf); } catch (e) { bad++; console.warn(name, e); toast(`${name}: ${e.message || 'açılamadı'}`); }
    }
    if (last && open && bufs.length === 1) return openBook(last.id);
    if (!document.body.classList.contains('read')) await drawLibrary();
    if (last && !bad) toast(bufs.length > 1 ? bufs.length + ' kitap eklendi.' : `"${last.title}" eklendi.`);
  }
  const addFiles = async (files, open) => {
    const list = [...files].filter(f => /\.epub$/i.test(f.name) || f.type === 'application/epub+zip');
    if (!list.length) { toast('Yalnızca EPUB dosyaları eklenebilir.'); return; }
    await addBuffers(await Promise.all(list.map(async f => ({ name: f.name, buf: await f.arrayBuffer() }))), open);
  };
  // "Birlikte aç" ile gelen dosya: kabuk adresi verir, uygulama kendi köprüsünden okur
  window.sahafOpen = async (url, name) => { try { const r = await fetch(url); await addBuffers([{ name, buf: await r.arrayBuffer() }], true); } catch (_) { toast('Dosya okunamadı.'); } };

  // ---------- Okuma ----------
  async function openBook(id) {
    const job = ++opening;
    try {
      const [r, buf] = await Promise.all([Store.get(id), Store.file(id)]);
      if (!r || !buf) throw new Error('Kitap dosyası bulunamadı.');
      const b = await Book.open(buf);
      if (job !== opening) { b.close(); return; }
      if (book) closeBook(true);
      book = b; rec = r; rec.read = Date.now();
      document.body.className = 'read'; frame();
      $('reader').hidden = false;
      $('t-title').textContent = book.title;
      document.title = book.title + ' — Sahaf';
      applyTheme();
      Host.post('reading', S.awake ? '1' : '0');
      wake(true);
      await reader.open(book, rec);
      if (Host.kind === 'web') localStorage.setItem('acik', id); // sistem uygulamayı arka planda kapatırsa aynı sayfadan sürer
      if (!localStorage.getItem('ipucu2')) {
        localStorage.setItem('ipucu2', '1');
        toast(phone ? 'Yazı boyutu, font ve ayarlar için sayfanın ortasına dokun.' : 'Düğmeleri kaldırmak için Gizle’ye bas. Sağ tık da menüyü açar.', 7000);
      }
    } catch (e) { console.error(e); toast(e.message || 'Kitap açılamadı.'); if (book === null) closeBook(); }
  }
  function closeBook(silent) {
    opening++;
    closeAll();
    if (book) { flush(); const b = book; reader.close(); b.close(); }
    book = rec = null;
    if (silent) return;
    localStorage.removeItem('acik');
    document.body.className = 'lib';
    $('reader').hidden = true;
    document.title = 'Sahaf';
    if (document.fullscreenElement) document.exitFullscreen();
    Host.post('reading', '-1');
    wake(false); applyTheme(); drawLibrary();
  }
  let lock = null;
  async function wake(on) {
    if (Host.kind === 'android' || !navigator.wakeLock) return;
    try { if (on && S.awake) lock = await navigator.wakeLock.request('screen'); else if (lock) { await lock.release(); lock = null; } } catch (_) { lock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else if (book) wake(true); });
  addEventListener('pagehide', () => flush());

  let saveT;
  function flush() { clearTimeout(saveT); if (rec) { rec.loc = { ...reader.anchor }; return Store.put(rec).catch(() => toast('Kaldığın yer kaydedilemedi.')); } }
  const save = () => { clearTimeout(saveT); saveT = setTimeout(flush, 500); };

  function onMove(i) {
    if (!rec) return;
    rec.pct = i.pct;
    save();
    $('b-one').classList.toggle('on', !reader.L.spread); $('b-two').classList.toggle('on', reader.L.spread);
    $('t-ch').textContent = i.chapter;
    const pct = '%' + Math.round(i.pct * 100);
    $('p-page').textContent = i.pages && i.page ? `${i.page} / ${i.pages}` : pct;
    const min = Math.round(i.left / 1050);
    $('p-left').textContent = i.last ? 'Son sayfa' : min < 1 ? 'Bölüm bitiyor' : innerWidth < 640 ? `${min} dk` : `Bölümün bitmesine ~${min} dk`;
    if (!sliding) { $('p-bar').value = i.pct * 1000; $('p-bar').style.setProperty('--v', i.pct * 100 + '%'); }
    $('b-undo').hidden = !reader.hist.length;
    $('b-mark').classList.toggle('on', !!markHere());
  }
  let sliding = false;
  $('p-bar').oninput = e => {
    sliding = true;
    const p = e.target.value / 1000, at = p * book.total;
    e.target.style.setProperty('--v', p * 100 + '%');
    const i = book.sections.findIndex((s, k, a) => k === a.length - 1 || a[k + 1].start > at), ch = book.chapterAt(i, at - book.sections[i].start);
    $('p-tip').textContent = `%${Math.round(p * 100)}` + (ch ? ' · ' + ch.label : ''); $('p-tip').hidden = false;
  };
  $('p-bar').onchange = e => { sliding = false; $('p-tip').hidden = true; reader.hist.push(reader.here()); reader.goPct(e.target.value / 1000); };

  // Bilgisayarda çubuklar görünür durur; Gizle ya da tam ekran onları kaldırır, sayfanın ortasına tıklayınca geri gelirler.
  // Telefonda sayfa boş açılır, ortaya dokununca gelirler.
  const windowed = () => !phone && !document.fullscreenElement;
  const fixed = () => windowed() && S.bars;
  function setBars(on) { S.bars = on; saveSettings(); closePop(); frame(); if (!on) toast('Geri getirmek için sayfanın ortasına tıkla ya da G’ye bas.', 3200); }
  function toggleBars() { if (windowed()) setBars(!S.bars); else quiet(!document.body.classList.contains('quiet')); }
  function setPages(two) { S.spread = two ? 'cift' : 'tek'; refit(); }
  function quiet(on) { on = on && !fixed(); document.body.classList.toggle('quiet', on); if (on) closePop(); }
  function frame() {
    document.body.classList.toggle('fixed', fixed()); quiet(true);
    const t = document.fullscreenElement ? 'Tam ekrandan çık' : 'Tam ekran';
    $('b-full').title = t + (phone ? '' : ' (F11)'); $('b-full').setAttribute('aria-label', t); $('b-full').querySelector('span').textContent = t;
  }
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) { leftFull = performance.now(); setTimeout(() => reader.resized(), 700); } if (!book) return; closePop(); frame(); if (document.fullscreenElement) toast('Çıkmak için Esc. Menü için sağ tıkla.', 2600); });

  // ---------- Yer imleri ve notlar ----------
  function markHere() {
    if (!rec || !reader.vc.v) return null;
    const a = reader.here(), b = reader.hereEnd();
    return rec.marks.find(m => m.sec === a.sec && m.off >= a.off && (m.off < b.off || m.off === a.off));
  }
  function toggleMark() {
    const m = markHere();
    if (m) rec.marks.splice(rec.marks.indexOf(m), 1);
    else {
      const a = reader.here(), s = book.sections[a.sec], ch = book.chapterAt(a.sec, a.off);
      rec.marks.push({ ...a, at: Date.now(), ch: ch ? ch.label : '', text: s.text.slice(a.off, a.off + 90).replace(/\s+/g, ' ').trim() });
    }
    reader.relabel(); flush();
    toast(m ? 'Yer imi kaldırıldı.' : 'Yer imi kondu.');
  }
  function addNote(sel, color, text) {
    const n = { id: Date.now().toString(36), sec: sel.sec, a: sel.a, b: sel.b, color, text: text || '', quote: sel.text.slice(0, 600), at: Date.now() };
    rec.notes.push(n);
    getSelection().removeAllRanges(); closePop(); reader.refresh(n.sec); flush();
    return n;
  }
  const dropNote = n => { rec.notes.splice(rec.notes.indexOf(n), 1); reader.refresh(n.sec); flush(); };
  async function editNote(n) { const t = await write('Not', n.text); if (t !== null) { n.text = t; reader.refresh(n.sec); flush(); } }
  function copy(t) { (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).catch(() => { const a = h('textarea', { value: t, style: 'position:fixed;opacity:0' }); document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); }).then(() => toast('Kopyalandı.')); }

  let selT;
  document.addEventListener('selectionchange', () => {
    clearTimeout(selT);
    if (!book) return;
    selT = setTimeout(() => {
      const s = book && reader.selection();
      if (!s) { if ($('pop').dataset.kind === 'sel') closePop(); return; }
      showPop('sel', s.rect,
        Object.keys(COLORS).map(c => h('button.c', { style: '--c:' + COLORS[c], title: 'Vurgula', 'aria-label': 'Vurgula: ' + c, onclick: () => addNote(s, c) })),
        h('button.t', { onclick: async () => { const t = await write('Not', ''); if (t) addNote(s, 'sari', t); } }, 'Not'),
        h('button.t', { onclick: () => { copy(s.text); getSelection().removeAllRanges(); closePop(); } }, 'Kopyala'),
        s.text.length < 60 && h('button.t', { onclick: () => { closePop(); getSelection().removeAllRanges(); openPanel('ara', s.text); } }, 'Ara'));
    }, 260);
  });
  document.addEventListener('copy', e => { const t = String(getSelection()).replace(/\u00AD/g, ''); if (t && e.clipboardData) { e.clipboardData.setData('text/plain', t); e.preventDefault(); } });
  function notePop(n, r) {
    if (!n) return;
    showPop('note', r, Object.keys(COLORS).map(c => h('button.c' + (n.color === c ? '.on' : ''), { style: '--c:' + COLORS[c], 'aria-label': c, onclick: () => { n.color = c; closePop(); reader.refresh(n.sec); flush(); } })),
      h('button.t', { onclick: () => { closePop(); editNote(n); } }, n.text ? 'Notu aç' : 'Not ekle'), h('button.t', { onclick: () => { closePop(); dropNote(n); } }, 'Sil'));
  }
  function showPop(kind, r, ...kids) {
    const p = $('pop');
    p.className = kind === 'menu' ? 'menu' : ''; p.dataset.kind = kind;
    p.replaceChildren(...kids.flat().filter(Boolean)); p.hidden = false;
    const w = p.offsetWidth, ht = p.offsetHeight, touch = kind === 'sel' && phone;
    // Dokunmatikte sistemin kendi seçim menüsü üstte açılır; bizimki altta durur
    p.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    p.style.top = Math.max(8, Math.min(innerHeight - ht - 14, touch ? innerHeight : r.top - ht - 12 > 8 ? r.top - ht - 12 : r.bottom + 12)) + 'px';
  }
  function closePop() { $('pop').hidden = true; $('pop').dataset.kind = ''; }
  document.addEventListener('pointerdown', e => { if (!$('pop').hidden && $('pop').dataset.kind !== 'sel' && !$('pop').contains(e.target)) { closePop(); e.stopPropagation(); } }, true);

  // ---------- Sağ tık menüsü (telefonda bunun yerine ortaya dokununca çubuklar açılır) ----------
  function refit() { saveSettings(); clearTimeout(relT); relT = setTimeout(() => reader.relayout(), 60); if (panel === 'ayar') drawSettings(); }
  function setSize(d) { S.fs = Math.max(11, Math.min(44, S.fs + d)); refit(); }
  function quickMenu(x, y) {
    if (!book) return;
    const out = h('output', null, S.fs), size = d => { setSize(d); out.textContent = S.fs; };
    const font = h('select', { 'aria-label': 'Yazı tipi', onchange: () => { S.font = font.value; refit(); } }, Object.entries(FONTS).map(([id, f]) => h('option', { value: id }, f.ad)));
    font.value = S.font;
    const dots = Object.keys(THEMES).map(id => { const t = themeOf(id, S); return h('button.th' + (id === activeTheme() ? '.on' : ''), { title: t.ad, 'aria-label': 'Kitap rengi: ' + t.ad, style: `background:${t.paper};color:${t.ink}`, onclick: e => { setTheme(id); dots.forEach(b => b.classList.toggle('on', b === e.currentTarget)); } }, 'A'); });
    const it = (t, fn, key) => h('button.t', { onclick: () => { closePop(); fn(); } }, t, key && Host.kind !== 'android' && h('kbd', null, key));
    showPop('menu', { left: x, width: 0, top: y, bottom: y },
      h('div.qr', null, h('span', null, 'Yazı boyutu'), h('div.step', null, h('button', { 'aria-label': 'Yazıyı küçült', onclick: () => size(-1) }, 'A−'), out, h('button', { 'aria-label': 'Yazıyı büyüt', onclick: () => size(1) }, 'A+'))),
      h('div.qr', null, h('span', null, 'Yazı tipi'), font),
      h('div.ths', null, dots),
      it('Tüm ayarlar', () => openPanel('ayar'), 'A'), it('İçindekiler ve notlar', () => openPanel('icindekiler'), 'İ'), it('Kitapta ara', () => openPanel('ara'), 'Ctrl+F'),
      it(markHere() ? 'Yer imini kaldır' : 'Yer imi koy', toggleMark, 'B'), innerWidth > 640 && it(reader.L.spread ? 'Tek sayfa göster' : 'Çift sayfa göster', () => setPages(!reader.L.spread), 'D'), windowed() && it(S.bars ? 'Çubukları gizle' : 'Çubukları göster', toggleBars, 'G'), Host.kind !== 'android' && it(document.fullscreenElement ? 'Tam ekrandan çık' : 'Tam ekran', full, 'F11'), it('Kitaplığa dön', () => closeBook()));
    const p = $('pop');
    p.style.left = Math.max(8, Math.min(innerWidth - p.offsetWidth - 8, x)) + 'px';
    p.style.top = Math.max(8, Math.min(innerHeight - p.offsetHeight - 8, y)) + 'px';
  }
  $('stage').addEventListener('contextmenu', e => {
    if (e.pointerType === 'touch' || String(getSelection()).trim()) return; // dokunmatikte uzun basma, metin seçmek içindir
    e.preventDefault(); quickMenu(e.clientX, e.clientY);
  });

  // ---------- Pencereler ----------
  let modalDone = null;
  function modal(body, focus) { return new Promise(ok => { modalDone = v => { $('modal').hidden = true; modalDone = null; ok(v); }; $('modal').replaceChildren(body); $('modal').hidden = false; (focus || body.querySelector('.primary')).focus(); }); }
  const ask = (t, p, yes, danger) => modal(h('div', null, h('h2', null, t), h('p', { style: 'overflow-wrap:anywhere' }, p), h('div.acts', null, h('button', { onclick: () => modalDone(false) }, 'Vazgeç'), h('button.primary' + (danger ? '.danger' : ''), { onclick: () => modalDone(true) }, yes))));
  const write = (t, v) => { const a = h('textarea', { value: v, placeholder: 'Notunu yaz' }); return modal(h('div', null, h('h2', null, t), a, h('div.acts', null, h('button', { onclick: () => modalDone(null) }, 'Vazgeç'), h('button.primary', { onclick: () => modalDone(a.value.trim()) }, 'Kaydet'))), a); };
  $('modal').onclick = e => { if (e.target === $('modal') && modalDone) modalDone(null); };
  $('viewer').onclick = () => { $('viewer').hidden = true; };
  let toastT;
  function toast(t, ms) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, ms || 2300); }

  // ---------- Yan panel ----------
  let panel = null;
  function openPanel(name, arg) {
    closePop(); panel = name;
    $('panel').className = 'sheet' + (name === 'ayar' ? '' : ' tall'); $('panel').hidden = $('veil').hidden = false;
    $('veil').style.background = name === 'ayar' ? 'none' : 'rgba(0,0,0,.28)';
    ({ ayar: drawSettings, icindekiler: () => drawToc('bolum'), ara: () => drawSearch(arg) })[name]();
  }
  function closePanel() { if (!panel) return; if (panel === 'ara' && reader.find) reader.showFound(null); panel = null; $('panel').hidden = $('veil').hidden = true; $('panel').replaceChildren(); }
  $('veil').onclick = closePanel;
  const xbtn = () => h('button.ico', { onclick: closePanel, 'aria-label': 'Kapat', title: 'Kapat' }, icon('x'));
  function closeAll() { closePop(); closePanel(); $('viewer').hidden = true; if (modalDone) modalDone(null); }

  function drawToc(tab) {
    const body = h('div.sh-body'), go = (s, o) => { closePanel(); quiet(true); reader.goTo(s, o, true); };
    const pct = (s, o) => '%' + Math.round((book.sections[s].start + o) / book.total * 100);
    const byPos = (a, b) => a.sec - b.sec || (a.off ?? a.a) - (b.off ?? b.a);
    if (tab === 'bolum') {
      const cur = reader.info().toc;
      body.append(...book.toc.map((t, i) => h('button.item' + (i === cur ? '.on' : ''), { style: `padding-left:${10 + t.depth * 18}px`, onclick: () => go(t.sec, t.off) }, t.label)));
      if (!book.toc.length) body.append(h('p.none', null, 'Bu kitapta içindekiler listesi yok.'));
      setTimeout(() => { const o = body.querySelector('.on'); if (o) o.scrollIntoView({ block: 'center' }); }, 0);
    } else if (tab === 'imler') {
      body.append(...[...rec.marks].sort(byPos).map(m => h('div.ir', null, h('button.item', { onclick: () => go(m.sec, m.off) }, m.text || m.ch || 'Kapak', h('small', null, [m.ch, pct(m.sec, m.off)].filter(Boolean).join(' · '))), h('button.ico', { title: 'Sil', 'aria-label': 'Yer imini sil', onclick: () => { rec.marks.splice(rec.marks.indexOf(m), 1); reader.relabel(); flush(); drawToc(tab); } }, icon('x')))));
      if (!rec.marks.length) body.append(h('p.none', null, 'Henüz yer imi yok. Okurken üstteki şerit simgesine dokun.'));
    } else {
      const list = [...rec.notes].sort(byPos);
      body.append(...list.map(n => h('div.ir', null, h('button.item.q', { style: '--c:' + COLORS[n.color], onclick: () => go(n.sec, n.a) }, n.quote.slice(0, 180), h('small', null, n.text || pct(n.sec, n.a))), h('button.ico', { title: 'Sil', 'aria-label': 'Notu sil', onclick: () => { dropNote(n); drawToc(tab); } }, icon('x')))));
      if (list.length) body.append(h('button.link', { onclick: () => copy(book.title + '\n\n' + list.map(n => '"' + n.quote + '"' + (n.text ? '\n— ' + n.text : '')).join('\n\n')) }, 'Hepsini kopyala'));
      else body.append(h('p.none', null, 'Henüz not yok. Bir yeri seçip renk ver ya da not yaz.'));
    }
    const T = (id, t) => h('button' + (id === tab ? '.on' : ''), { onclick: () => drawToc(id) }, t);
    $('panel').replaceChildren(h('div.sh-top', { style: 'padding-left:10px' }, h('div.tabs', null, T('bolum', 'İçindekiler'), T('imler', 'Yer imleri'), T('notlar', 'Notlar')), xbtn()), body);
  }

  function drawSearch(q) {
    const body = h('div.sh-body'), inp = h('input', { type: 'search', placeholder: 'Kitapta ara', value: q || '', autocomplete: 'off' });
    let t;
    const run = () => {
      const v = inp.value.trim();
      if (v.length < 2) { body.replaceChildren(h('p.none', null, 'Aramak için en az iki harf yaz.')); return; }
      const list = reader.search(v);
      body.replaceChildren(h('p.none', null, list.length ? (list.length >= 300 ? 'İlk 300 sonuç' : list.length + ' sonuç') : 'Sonuç yok.'),
        ...list.map(r => h('button.item', { onclick: () => { reader.showFound(r); quiet(true); if (innerWidth < 640) { panel = null; $('panel').hidden = $('veil').hidden = true; toast('Aranan yer işaretlendi.'); } } }, r.pre, h('b.hit', null, r.hit), r.post, h('small', null, (book.chapterAt(r.sec, r.a) || { label: '' }).label))));
    };
    inp.oninput = () => { clearTimeout(t); t = setTimeout(run, 180); };
    $('veil').style.background = 'none';
    $('panel').replaceChildren(h('div.sh-top', { style: 'padding-left:12px' }, h('label.field', { style: 'flex:1' }, icon('search'), inp), xbtn()), body);
    run(); inp.focus();
  }

  // ---------- Ayarlar ----------
  let relT;
  function drawSettings() {
    const keep = $('panel').querySelector('.sh-body'), top = keep ? keep.scrollTop : 0;
    const lay = () => { saveSettings(); clearTimeout(relT); relT = setTimeout(() => reader.relayout(), 60); drawSettings(); };
    const seg = (k, opts, fn) => h('div.seg', { role: 'group' }, Object.entries(opts).map(([v, t]) => h('button' + (String(S[k]) === v ? '.on' : ''), { 'aria-pressed': String(S[k]) === v, onclick: () => { S[k] = v; (fn || lay)(); } }, t)));
    const tog = (k, fn) => h('button.tog' + (S[k] ? '.on' : ''), { role: 'switch', 'aria-checked': !!S[k], onclick: () => { S[k] = !S[k]; (fn || lay)(); } });
    const step = (k, by, min, max, show) => h('div.step', null,
      h('button', { 'aria-label': 'Azalt', onclick: () => { S[k] = Math.max(min, +(S[k] - by).toFixed(2)); lay(); } }, k === 'fs' ? 'A−' : '−'), h('output', null, show(S[k])),
      h('button', { 'aria-label': 'Artır', onclick: () => { S[k] = Math.min(max, +(S[k] + by).toFixed(2)); lay(); } }, k === 'fs' ? 'A+' : '+'));
    const range = (k, min, max, fn) => { const r = h('input', { type: 'range', min, max }); r.value = S[k]; const v = () => r.style.setProperty('--v', (S[k] - min) / (max - min) * 100 + '%'); v(); r.oninput = () => { S[k] = +r.value; v(); saveSettings(); fn(); }; return r; };
    const row = (t, c) => h('div.row', null, h('span', null, t), c);
    const save2 = () => { saveSettings(); drawSettings(); };
    const act = activeTheme();
    const swatch = (k, list) => h('div.sw', null, list.map(c => h('button' + (S[k] === c ? '.on' : ''), { style: 'background:' + c, 'aria-label': c, onclick: () => { S[k] = c; setTheme('ozel'); drawSettings(); } })),
      h('label', { title: 'Başka renk seç' }, icon('plus'), h('input', { type: 'color', value: S[k], onchange: e => { S[k] = e.target.value; setTheme('ozel'); drawSettings(); } })));
    const body = h('div.sh-body', null,
      h('div.grp', null, row('Yazı boyutu', step('fs', 1, 11, 44, v => v))),
      h('div.grp', null, h('h3', null, 'Kitap rengi'),
        h('div.themes', null, Object.keys(THEMES).map(id => { const t = themeOf(id, S); return h('button' + (id === act ? '.on' : ''), { style: `background-color:${t.paper};color:${t.ink}`, 'aria-pressed': id === act, onclick: () => { setTheme(id); drawSettings(); } }, 'Aa', h('small', null, t.ad)); })),
        act === 'ozel' && h('div', { style: 'padding-top:14px' }, 'Kâğıt', swatch('paper', PAPERS), 'Yazı', swatch('ink', INKS)),
        h('div', { style: 'height:8px' }), row('Cihazın koyu moduna uy', tog('auto', () => { if (S.auto) { const t = themeOf(S.theme, S); if (t.ui === 'dark') S.night = S.theme; else S.day = S.theme; } else S.theme = act; save2(); applyTheme(); }))),
      h('div.grp', null, h('h3', null, 'Arka plan'),
        h('div.chips', null, Object.entries(DESKS).map(([id, t]) => h('button' + (S.desk === id ? '.on' : ''), { onclick: () => { if (id === 'resim') { $('deskfile').click(); return; } S.desk = id; applyTheme(); lay(); } }, t)))),
      h('div.grp', null, h('h3', null, 'Yazı tipi'),
        h('div.fonts', null, Object.entries(FONTS).map(([id, f]) => h('button' + (S.font === id ? '.on' : ''), { style: 'font-family:' + f.css, onclick: () => { S.font = id; lay(); } }, f.ad)))),
      h('div.grp', null, h('h3', null, 'Metin'),
        row('Satır aralığı', step('lh', .1, 1.1, 2.4, v => v.toFixed(1).replace('.', ','))),
        row('Yazı kalınlığı', step('wt', 100, 300, 700, v => v)), row('Kenar boşluğu', step('margin', 1, 0, 4, v => v + 1)),
        row('Hizalama', seg('align', { justify: 'İki yana', left: 'Sola' })), row('Heceleme', tog('hyph'))),
      h('div.grp', null, h('h3', null, 'Sayfa çevirme'),
        seg('effect', { kivrim: 'Kâğıt', kaydir: 'Kaydır', solma: 'Solma', yok: 'Yok' }, () => { save2(); if (reader.ready) reader.turn(reader.vn.v ? 1 : -1); }),
        h('div', { style: 'height:6px' }), row('Hız', (() => { const r = h('input', { type: 'range', min: 5, max: 20 }); r.value = S.speed * 10; const v = () => r.style.setProperty('--v', (S.speed - .5) / 1.5 * 100 + '%'); v(); r.oninput = () => { S.speed = r.value / 10; v(); saveSettings(); }; return r; })()),
        row('Kâğıt sesi', tog('sound', save2)), row('Görünüm', seg('spread', { auto: 'Otomatik', tek: 'Tek', cift: 'Çift' })), row('Başlık ve sayfa numarası', tog('labels'))),
      h('div.grp', null, h('h3', null, 'Ekran'),
        row('Parlaklık', range('bright', 20, 100, applyTheme)), row('Sıcak ışık', range('warm', 0, 100, applyTheme)),
        row('Okurken ekran kapanmasın', tog('awake', () => { save2(); Host.post('reading', S.awake ? '1' : '0'); wake(S.awake); })),
        Host.kind === 'android' && row('Ses tuşlarıyla sayfa çevir', tog('volkeys', () => { save2(); Host.post('volkeys', S.volkeys ? '1' : '0'); }))),
      h('button.link', { onclick: () => { const s = S.sort; Object.assign(S, DEFAULTS, { sort: s }); applyTheme(); frame(); lay(); } }, 'Varsayılan ayarlara dön'));
    $('panel').replaceChildren(h('div.sh-top', null, h('h2', null, 'Görünüm'), xbtn()), body);
    body.scrollTop = top;
  }
  $('deskfile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; await Store.asset('desk', f); S.desk = 'resim'; saveSettings(); applyTheme(); reader.relayout(); if (panel === 'ayar') drawSettings(); };

  // ---------- Düğmeler, klavye, sürükle-bırak ----------
  $('b-lib').onclick = () => closeBook();
  $('b-find').onclick = () => openPanel('ara');
  $('b-mark').onclick = toggleMark;
  $('b-toc').onclick = () => openPanel('icindekiler');
  $('b-night').onclick = toggleNight;
  $('b-set').onclick = () => openPanel('ayar');
  $('b-undo').onclick = () => reader.goBack();
  $('b-less').onclick = () => { setSize(-1); toast('Yazı boyutu ' + S.fs, 1200); };
  $('b-more').onclick = () => { setSize(1); toast('Yazı boyutu ' + S.fs, 1200); };
  const full = () => phone ? quiet(true) : document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen().catch(() => 0);
  $('b-full').onclick = full;
  $('b-one').onclick = () => setPages(false);
  $('b-two').onclick = () => setPages(true);
  $('b-hide').onclick = toggleBars;
  if (phone) $(isIOS ? 'b-full' : 'b-hide').hidden = true; // telefonda ikisi aynı işi görür; iPad'de adı "Gizle"
  $('lib-night').onclick = toggleNight;
  $('lib-add').onclick = () => $('file').click();
  $('file').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) addFiles(f); };
  $('lib-q').oninput = drawLibrary;
  $('lib-sort').value = S.sort;
  $('lib-sort').onchange = e => { S.sort = e.target.value; saveSettings(); drawLibrary(); };

  // Geri tuşu: önce açık olanı kapat, sonra kitaplığa dön. Yapacak iş kalmadıysa false döner.
  window.sahafBack = () => {
    if (modalDone) modalDone(null);
    else if (!$('viewer').hidden) $('viewer').hidden = true;
    else if (!$('pop').hidden) { getSelection().removeAllRanges(); closePop(); }
    else if (panel) closePanel();
    else if (document.fullscreenElement) document.exitFullscreen();
    else if (book) closeBook();
    else return false;
    return true;
  };
  window.sahafTurn = d => { if (book && !panel && !modalDone && S.volkeys) reader.turn(d); };

  addEventListener('keydown', e => {
    if (e.key === 'Escape') { window.sahafBack(); return; }
    if (modalDone || !book) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); openPanel('ara'); return; }
    if (e.target.matches('input:not([type=range]),textarea,select') || e.ctrlKey || e.metaKey || e.altKey) return;
    const size = d => { setSize(d); toast('Yazı boyutu ' + S.fs); };
    const onBtn = e.target.matches('button,input');
    const k = e.key.toLocaleLowerCase('tr');
    const map = {
      arrowright: () => reader.turn(1), pagedown: () => reader.turn(1), arrowdown: () => reader.turn(1), arrowleft: () => reader.turn(-1), pageup: () => reader.turn(-1), arrowup: () => reader.turn(-1),
      home: () => reader.goTo(0, 0, true), end: () => reader.goTo(book.sections.length - 1, book.sections[book.sections.length - 1].text.length, true),
      '+': () => size(1), '=': () => size(1), '-': () => size(-1), b: toggleMark, k: toggleNight, a: () => panel ? closePanel() : openPanel('ayar'), i: () => panel ? closePanel() : openPanel('icindekiler'), 'ı': () => panel ? closePanel() : openPanel('icindekiler'), f11: full, f: full, g: toggleBars, d: () => innerWidth > 640 && setPages(!reader.L.spread)
    };
    if ((k === ' ' || k === 'enter') && !onBtn) { e.preventDefault(); reader.turn(e.shiftKey ? -1 : 1); return; }
    if (map[k] && !(e.target.type === 'range' && k.startsWith('arrow'))) { e.preventDefault(); map[k](); }
  });

  // Odak çerçevesi yalnızca klavyeyle (Tab) gezinirken görünür, tıklayınca değil
  addEventListener('keydown', e => { if (e.key === 'Tab') root.classList.add('kbd'); }, true);
  addEventListener('pointerdown', () => root.classList.remove('kbd'), true);

  let dragN = 0;
  addEventListener('dragenter', e => { if ([...(e.dataTransfer ? e.dataTransfer.types : [])].includes('Files')) { dragN++; $('drop').hidden = false; } });
  addEventListener('dragleave', () => { if (dragN && !--dragN) $('drop').hidden = true; });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); dragN = 0; $('drop').hidden = true; if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files, true); });
  addEventListener('contextmenu', e => { if (!e.target.closest('input,textarea')) e.preventDefault(); });

  // ---------- Başlangıç ----------
  (async () => {
    applyTheme();
    Host.post('volkeys', S.volkeys ? '1' : '0');
    if (localStorage.getItem('hediye') !== '1') { // ilk açılışta birlikte gelen kitap kitaplığa konur
      try { const r = await fetch('books/Borular.epub'); if (r.ok) { await Store.add(await r.arrayBuffer()); localStorage.setItem('hediye', '1'); } } catch (e) { console.warn(e); }
    }
    try { await drawLibrary(); } catch (e) { $('lib-empty').hidden = false; $('lib-empty').textContent = 'Kitaplık açılamadı: ' + e.message; }
    const id = Host.kind === 'web' && localStorage.getItem('acik');
    if (id && await Store.get(id).catch(() => null)) await openBook(id);
    Host.post('ready');
  })();
})();
