'use strict';
// Kitaplık (IndexedDB) ve ayarlar (localStorage). Her şey cihazda kalır.
(function () {
  let dbp;
  const db = () => dbp || (dbp = new Promise((ok, no) => {
    const r = indexedDB.open('sahaf', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('books', { keyPath: 'id' }); r.result.createObjectStore('files'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }));
  async function tx(stores, mode, fn) {
    const d = await db();
    return new Promise((ok, no) => {
      const t = d.transaction(stores, mode);
      const req = fn(t);
      t.oncomplete = () => ok(req && req.result);
      t.onerror = t.onabort = () => no(t.error || new Error('Kaydedilemedi'));
    });
  }

  // Safari'nin gizli sekmesi resim dosyasını (Blob) saklayamaz; iPad'de düz bayt olarak yazılır, okurken geri çevrilir
  const pack = async b => isIOS && b ? { buf: await b.arrayBuffer(), type: b.type } : b;
  const unpack = b => b && b.buf ? new Blob([b.buf], { type: b.type }) : b;

  const Store = {
    image: unpack,
    list: () => tx('books', 'readonly', t => t.objectStore('books').getAll()),
    get: id => tx('books', 'readonly', t => t.objectStore('books').get(id)),
    file: id => tx('files', 'readonly', t => t.objectStore('files').get(id)),
    put: rec => tx('books', 'readwrite', t => t.objectStore('books').put(rec)),
    remove: id => tx(['books', 'files'], 'readwrite', t => { t.objectStore('books').delete(id); t.objectStore('files').delete(id); }),
    asset: async (k, v) => {
      if (v === undefined) return unpack(await tx('files', 'readonly', t => t.objectStore('files').get('asset:' + k)));
      const x = await pack(v);
      return tx('files', 'readwrite', t => t.objectStore('files').put(x, 'asset:' + k));
    },

    // Aynı kitabın yeni sürümü eklenirse dosya yenilenir, notlar ve kalınan yer korunur
    async add(buffer) {
      const b = await Book.open(buffer);
      const old = await Store.get(b.id);
      const rec = Object.assign({ added: Date.now(), read: 0, pct: 0, loc: null, marks: [], notes: [] }, old,
        { id: b.id, title: b.title, author: b.author, size: buffer.byteLength, cover: await pack(await thumb(b.coverBlob())) });
      b.close();
      await tx(['books', 'files'], 'readwrite', t => { t.objectStore('files').put(buffer, rec.id); t.objectStore('books').put(rec); });
      return rec;
    }
  };

  // Kapaklar küçültülerek saklanır, kitaplık hızlı açılır
  async function thumb(blob) {
    if (!blob) return null;
    try {
      const img = await createImageBitmap(blob);
      const k = Math.min(1, 420 / img.width);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      return await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.86));
    } catch (_) { return blob; }
  }

  const DEFAULTS = {
    theme: 'krem', day: 'krem', night: 'koyu', auto: false, paper: '#f3ead2', ink: '#2e2618',
    font: 'Literata', fs: 19, lh: 1.6, wt: 400, margin: 2, align: 'justify', hyph: true,
    effect: 'kivrim', speed: 1, sound: true, spread: 'auto', desk: 'tema', labels: true,
    bright: 100, warm: 0, awake: true, volkeys: true, bars: true, page: null, sort: 'son'
  };
  const Settings = Object.assign({}, DEFAULTS);
  try { Object.assign(Settings, JSON.parse(localStorage.getItem('ayar') || '{}')); } catch (_) { /* varsayılanlar */ }
  const saveSettings = () => { try { localStorage.setItem('ayar', JSON.stringify(Settings)); } catch (_) { /* yer yok */ } };

  // Windows ve Android kabuklarıyla konuşan köprü
  const Host = {
    kind: window.SahafAndroid ? 'android' : (window.chrome && window.chrome.webview) ? 'windows' : 'web',
    post(type, value) {
      const v = value === undefined ? '' : String(value);
      if (Host.kind === 'android') window.SahafAndroid.post(type, v);
      else if (Host.kind === 'windows') window.chrome.webview.postMessage(type + '\n' + v);
      else if (type === 'open') window.open(v, '_blank', 'noopener');
    }
  };

  // iPad kendini Mac olarak tanıtır; dokunmatik ekranı onu ele verir
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  Object.assign(window, { Store, Settings, DEFAULTS, saveSettings, Host, isIOS });
})();
