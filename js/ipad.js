'use strict';
// iPad ve iPhone sürümü: ana ekrana kurulum, internetsiz çalışma, güncelleme. store.js'ten sonra, app.js'ten önce yüklenir.
(function () {
  const root = document.documentElement;
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  root.classList.toggle('ios', isIOS);
  localStorage.setItem('hediye', '1'); // bu sürümle kitap gelmez; EPUB dosyaları cihazdan eklenir

  // Durum çubuğu sayfanın rengini alır
  const post = Host.post, tint = document.querySelector('meta[name="theme-color"]');
  Host.post = (type, v) => { if (type === 'theme') tint.content = String(v).split('|')[0]; else post(type, v); };

  function say(text, ms) {
    const t = document.getElementById('toast');
    t.textContent = text; t.hidden = false;
    setTimeout(() => { if (t.textContent === text) t.hidden = true; }, ms || 5000);
  }

  // Safari'de açıldıysa nasıl kurulacağını anlatır. Ana ekrandaki uygulamanın kitaplığı Safari'dekinden ayrıdır.
  // Tam ekran tarayıcıyla okuyan uyarıyı kapatabilir; bir daha çıkmaz.
  if (isIOS && !standalone && !localStorage.getItem('kurKapali')) {
    const p = document.createElement('section'), b = document.createElement('b'), s = document.createElement('p');
    p.id = 'kur';
    b.textContent = 'Önce ana ekrana ekle';
    s.textContent = 'Paylaş düğmesine, sonra “Ana Ekrana Ekle”ye dokun ve Sahaf’ı oradan aç. Kitaplarını da orada ekle; burada eklediklerin oraya geçmez.';
    const x = document.createElement('button');
    x.className = 'ico'; x.title = 'Uyarıyı kapat'; x.setAttribute('aria-label', 'Uyarıyı kapat');
    x.innerHTML = '<svg><use href="#i-x"/></svg>';
    x.onclick = () => { localStorage.setItem('kurKapali', '1'); p.remove(); };
    p.append(x, b, s);
    document.querySelector('.lib-top').after(p);
  }

  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => 0); // sistem yer açarken kitapları silmesin

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    const sw = navigator.serviceWorker, first = !sw.controller;
    let swapped = false;
    sw.addEventListener('controllerchange', () => { if (!first && !swapped) { swapped = true; location.reload(); } });
    sw.register('sw.js').then(reg => {
      // Önceki açılışta inmiş yeni sürüm varsa hemen geçilir; okurken inen sürüm bir sonraki açılışı bekler
      if (reg.waiting && sw.controller) { reg.waiting.postMessage('gec'); return; }
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w.addEventListener('statechange', () => {
          if (w.state === 'installed' && sw.controller) say('Yeni sürüm indi. Sahaf’ı kapatıp açınca geçerli olacak.');
          if (w.state === 'activated' && first && standalone) say('Sahaf artık internetsiz de açılır.');
        });
      });
    }).catch(e => console.warn('internetsiz çalışma kurulamadı', e));
  }
})();
