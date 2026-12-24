'use strict';
// Temalar, yazı tipleri ve çalışma anında çizilen dokular (kâğıt, ahşap, keten, taş).
(function () {
  const THEMES = {
    acik:  { ad: 'Açık',       paper: '#ffffff', ink: '#1b1b1d', soft: '#77777c', acc: '#1f6f5c', desk: '#d9dcdd', ui: 'light' },
    krem:  { ad: 'Krem',       paper: '#fbf6e9', ink: '#2a2620', soft: '#857c6b', acc: '#1f6f5c', desk: '#cfc8b8', ui: 'light', tex: 'grain' },
    sepya: { ad: 'Sepya',      paper: '#f0e0c0', ink: '#4a3420', soft: '#92775a', acc: '#8a4b1c', desk: '#b79f78', ui: 'light', tex: 'grain' },
    eski:  { ad: 'Eski kitap', paper: '#e6d2a4', ink: '#35240f', soft: '#80643a', acc: '#7c3513', desk: '#4b3520', ui: 'light', tex: 'aged' },
    gazete:{ ad: 'Gazete',     paper: '#dddbd4', ink: '#222220', soft: '#6f6e69', acc: '#28506b', desk: '#a9a8a3', ui: 'light', tex: 'news' },
    koyu:  { ad: 'Koyu',       paper: '#23262a', ink: '#ccd0d2', soft: '#858c92', acc: '#7cc0a8', desk: '#131517', ui: 'dark' },
    murekkep: { ad: 'Mürekkep', paper: '#16222f', ink: '#c6d3de', soft: '#7e91a3', acc: '#e0b15e', desk: '#0b131b', ui: 'dark' },
    gece:  { ad: 'Gece',       paper: '#000000', ink: '#a5a5a5', soft: '#626262', acc: '#7cc0a8', desk: '#000000', ui: 'dark' },
    ozel:  { ad: 'Özel',       ui: 'light', tex: 'grain' }
  };
  const PAPERS = ['#ffffff', '#f7f1e1', '#f3ead2', '#e9d8b4', '#e4ecdf', '#dfe8ee', '#f1e0dc', '#cfccc4', '#3a3530', '#25303a', '#1f2a24', '#101010'];
  const INKS = ['#000000', '#2e2618', '#4a3420', '#1d3a2f', '#1c2f4a', '#4d1f24', '#666666', '#b9b2a4', '#d8d8d8', '#e8c98a', '#9fc6b2', '#ffffff'];

  const DESKS = { tema: 'Temaya uygun', ahsap: 'Ahşap masa', keten: 'Keten örtü', tas: 'Taş', kadife: 'Yeşil çuha', gece: 'Gece', resim: 'Kendi resmim' };

  const FONTS = {
    'Literata': { ad: 'Literata', css: '"Literata", serif' },
    'EB Garamond': { ad: 'EB Garamond', css: '"EB Garamond", serif', k: 1.1 },
    'Lora': { ad: 'Lora', css: '"Lora", serif' },
    'Merriweather': { ad: 'Merriweather', css: '"Merriweather", serif', k: .94 },
    'Nunito Sans': { ad: 'Nunito Sans', css: '"Nunito Sans", sans-serif' },
    'Atkinson': { ad: 'Atkinson Hyperlegible', css: '"Atkinson", sans-serif' },
    'OpenDyslexic': { ad: 'OpenDyslexic', css: '"OpenDyslexic", sans-serif', k: .86 },
    'yayinci': { ad: 'Kitabın kendi fontu', css: '"Literata", serif' }
  };

  function lum(hex) {
    const n = parseInt(hex.slice(1), 16);
    return ((n >> 16) * .299 + ((n >> 8) & 255) * .587 + (n & 255) * .114) / 255;
  }
  function mix(a, b, t) {
    const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const x = p(a), y = p(b);
    return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }
  // Sırt gölgesinin rengi: siyah değil, kâğıdın kendi renginin koyusu (siyah, sarımsı kâğıtta gri ve kirli durur)
  function shade(hex, dark) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    if (dark) return [r, g, b].map(v => Math.round(v * 255 * .22)).join();
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
    const s0 = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
    let hue = d < .05 ? 32 : 60 * (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
    if (hue > 32 && hue < 75) hue = 32 + (hue - 32) * .2; // sarı koyulaşınca yeşile kaçar; kahveye çek
    const s = d < .05 ? .12 : Math.min(.5, Math.max(.2, s0 * .75)), L = .28, a = s * L;
    return [0, 8, 4].map(n => { const k = (n + hue / 30) % 12; return Math.round(255 * (L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }).join();
  }
  function theme(id, S) {
    const t = Object.assign({}, THEMES[id] || THEMES.krem);
    if (id === 'ozel') {
      const dark = lum(S.paper) < .45;
      Object.assign(t, { paper: S.paper, ink: S.ink, soft: mix(S.paper, S.ink, .55), acc: mix(S.ink, dark ? '#7cc0a8' : '#1f6f5c', .7), desk: mix(S.paper, '#000000', dark ? .5 : .22), ui: dark ? 'dark' : 'light', tex: dark ? null : 'grain' });
    }
    t.shade = shade(t.paper, t.ui === 'dark');
    // Çevrilen kâğıdın boş arka yüzü: açık temalarda ön yüzden az koyu, koyu temalarda biraz açık
    t.back = '#' + [1, 3, 5].map(i => Math.min(255, Math.round(parseInt(t.paper.slice(i, i + 2), 16) * (t.ui === 'dark' ? 1.25 : .965))).toString(16).padStart(2, '0')).join('');
    // Simsiyah kâğıtta (Gece) sırt ışığı leke gibi durur, gölge de görünmez; ikisi de çizilmez
    const black = Math.max(...[1, 3, 5].map(i => parseInt(t.paper.slice(i, i + 2), 16))) < 16;
    t.glow = black ? 0 : t.ui === 'dark' ? (lum(t.paper) < .03 ? .018 : .035) : t.tex === 'aged' ? .16 : .42;
    return t;
  }

  // ---- Dokular ----
  function rng(seed) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function canvas(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h); return c; }

  function noise(g, w, h, r, amp, base) {
    const im = g.getImageData(0, 0, w, h), d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = (r() - .5) * amp;
      if (base) { d[i] = d[i + 1] = d[i + 2] = v < 0 ? 0 : 255; d[i + 3] = Math.abs(v); }
      else { d[i] += v; d[i + 1] += v; d[i + 2] += v; }
    }
    g.putImageData(im, 0, 0);
  }
  // Yumuşak büyük lekeler: küçük gürültüyü büyüterek elde edilir
  function clouds(g, w, h, r, color, alpha, cells) {
    const s = canvas(cells, Math.round(cells * h / w), (q, a, b) => {
      const im = q.createImageData(a, b);
      for (let i = 0; i < im.data.length; i += 4) { im.data[i] = color[0]; im.data[i + 1] = color[1]; im.data[i + 2] = color[2]; im.data[i + 3] = Math.pow(r(), 2) * 255 * alpha; }
      q.putImageData(im, 0, 0);
    });
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(s, 0, 0, w, h);
  }

  const THEMED = new Set(['grain', 'news', 'aged']); // kâğıt dokuları; çizilmiş hâli saklanır, masa resimleri saklanmaz
  const DRAW = {
    grain: () => canvas(256, 256, (g, w, h) => noise(g, w, h, rng(7), 16, true)),
    news: () => canvas(320, 320, (g, w, h) => {
      const r = rng(21);
      noise(g, w, h, r, 34, true);
      g.lineWidth = 1;
      for (let i = 0; i < 160; i++) { g.strokeStyle = `rgba(60,55,45,${.03 + r() * .07})`; const x = r() * w, y = r() * h, a = r() * 6.3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 9, y + Math.sin(a) * 9); g.stroke(); }
    }),
    // Eski kitap: sararmış kenarlar, rutubet lekeleri, pas benekleri, lifler
    aged: () => canvas(700, 1000, (g, w, h) => {
      const r = rng(1933);
      clouds(g, w, h, r, [120, 78, 24], .20, 7);
      clouds(g, w, h, r, [255, 244, 208], .34, 11);
      clouds(g, w, h, r, [96, 60, 20], .14, 26);
      for (const [x0, y0, x1, y1, a, n] of [[0, 0, 0, h, .34, .16], [0, h, 0, 0, .40, .20], [w, 0, 0, 0, .46, .22]]) {
        const k = g.createLinearGradient(x0, y0, x1, y1);
        k.addColorStop(0, `rgba(92,52,12,${a})`); k.addColorStop(n * .35, `rgba(110,66,18,${a * .42})`); k.addColorStop(n, 'rgba(120,76,24,0)');
        g.fillStyle = k; g.fillRect(0, 0, w, h);
      }
      // Sayfanın dışına taşan tek bir soluk su lekesi
      const wet = g.createRadialGradient(w * .93, h * .9, 60, w * .93, h * .9, 190);
      wet.addColorStop(0, 'rgba(120,76,24,.03)'); wet.addColorStop(.84, 'rgba(110,64,16,.07)'); wet.addColorStop(.95, 'rgba(96,54,12,.12)'); wet.addColorStop(1, 'rgba(96,54,12,0)');
      g.fillStyle = wet; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 95; i++) {
        const x = r() * w, y = r() * h, R = .6 + Math.pow(r(), 4) * 6;
        const k = g.createRadialGradient(x, y, 0, x, y, R);
        k.addColorStop(0, `rgba(116,58,14,${.14 + r() * .24})`); k.addColorStop(1, 'rgba(116,58,14,0)');
        g.fillStyle = k; g.fillRect(x - R, y - R, R * 2, R * 2);
      }
      for (let i = 0; i < 420; i++) { g.strokeStyle = `rgba(${r() < .5 ? '90,56,20' : '255,246,214'},${.04 + r() * .10})`; g.lineWidth = .7; const x = r() * w, y = r() * h, a = r() * 6.3, l = 5 + r() * 16; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l, y + Math.sin(a) * l, x + Math.cos(a + .6) * l * 1.6, y + Math.sin(a + .6) * l * 1.6); g.stroke(); }
      const f = canvas(w, h, (q) => noise(q, w, h, r, 26, true));
      g.drawImage(f, 0, 0);
    }),
    ahsap: () => canvas(1200, 800, (g, w, h) => {
      const r = rng(5), n = 5, ph = h / n;
      for (let p = 0; p < n; p++) {
        const tone = r() * 14 - 7, y0 = p * ph;
        g.fillStyle = `rgb(${92 + tone},${61 + tone * .8},${38 + tone * .6})`; g.fillRect(0, y0, w, ph + 1);
        const ph1 = r() * 9, ph2 = r() * 9, kx = r() * w;
        for (let i = 0; i < 74; i++) {
          const y = y0 + (i + r() * .7) * ph / 74, bend = Math.exp(-Math.pow((i / 74 - .5) * 3, 2)) * 9;
          g.strokeStyle = r() < .72 ? `rgba(38,20,8,${.05 + r() * .22})` : `rgba(188,136,86,${.04 + r() * .13})`;
          g.lineWidth = .5 + r() * 1.7; g.beginPath();
          for (let x = 0; x <= w; x += 24) { const d = (x - kx) / 90; const yy = y + Math.sin(x / 210 + ph1) * 3 + Math.sin(x / 77 + ph2) * 1.1 + bend * Math.exp(-d * d) * (i < 37 ? -1 : 1); x ? g.lineTo(x, yy) : g.moveTo(x, yy); }
          g.stroke();
        }
        g.fillStyle = 'rgba(12,6,2,.62)'; g.fillRect(0, y0, w, 2); g.fillStyle = 'rgba(226,176,120,.12)'; g.fillRect(0, y0 + 2, w, 1.4);
      }
      noise(g, w, h, r, 12);
    }),
    keten: () => canvas(240, 240, (g, w, h) => {
      const r = rng(9);
      g.fillStyle = '#a59c8b'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < w; i += 3) { g.fillStyle = `rgba(${r() < .5 ? '255,250,238' : '58,48,34'},${.05 + r() * .15})`; g.fillRect(i, 0, 1.6, h); g.fillStyle = `rgba(${r() < .5 ? '255,250,238' : '58,48,34'},${.05 + r() * .15})`; g.fillRect(0, i, w, 1.6); }
      noise(g, w, h, r, 22);
    }),
    tas: () => canvas(700, 700, (g, w, h) => {
      const r = rng(14);
      g.fillStyle = '#6c7174'; g.fillRect(0, 0, w, h);
      clouds(g, w, h, r, [30, 34, 38], .5, 8); clouds(g, w, h, r, [190, 196, 198], .32, 15); clouds(g, w, h, r, [24, 28, 32], .3, 44);
      noise(g, w, h, r, 30);
    }),
    kadife: () => canvas(420, 420, (g, w, h) => {
      const r = rng(3);
      g.fillStyle = '#1d4a3b'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 9000; i++) { g.strokeStyle = `rgba(${r() < .5 ? '120,186,156' : '4,20,14'},${r() * .14})`; const x = r() * w, y = r() * h, a = r() * 6.3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5); g.stroke(); }
      noise(g, w, h, r, 14);
    }),
    gece: () => canvas(1100, 800, (g, w, h) => {
      const r = rng(77), k = g.createLinearGradient(0, 0, 0, h);
      k.addColorStop(0, '#070b16'); k.addColorStop(1, '#1b2740'); g.fillStyle = k; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 420; i++) { g.fillStyle = `rgba(225,232,255,${.1 + r() * .7 * (1 - i / 500)})`; g.beginPath(); g.arc(r() * w, r() * h, .3 + Math.pow(r(), 6) * 1.7, 0, 6.3); g.fill(); }
    })
  };
  const cache = new Map(), drawn = new Map();
  function textureCanvas(name) { if (!drawn.has(name)) drawn.set(name, DRAW[name]()); return drawn.get(name); }
  function texture(name) {
    if (!cache.has(name)) cache.set(name, new Promise(ok => (THEMED.has(name) ? textureCanvas(name) : DRAW[name]()).toBlob(b => ok(`url("${URL.createObjectURL(b)}")`), name === 'ahsap' || name === 'tas' || name === 'gece' ? 'image/jpeg' : 'image/png', .9)));
    return cache.get(name);
  }

  // ---- Sayfa sesi: kayıt değil, süzülmüş gürültüden üretilir ----
  let ac, bufs = [], bufSpeed = 0;
  const KINDS = 4; // hışırtı baştan üretilip saklanır, çevirirken yalnızca çalınır; dört çeşit ve değişen süzgeç aynılığı giderir
  function noiseBuffer(dur) {
    const n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    let lp = 0, crack = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n, env = Math.pow(Math.sin(Math.PI * Math.pow(t, .62)), 1.7) * .55 + (t > .78 ? Math.exp(-(t - .78) * 46) * .5 : 0);
      if (Math.random() < .004) crack = (Math.random() - .5) * 1.4;
      crack *= .93;
      lp += ((Math.random() * 2 - 1) - lp) * .62;
      d[i] = (lp * .8 + crack * .5) * env;
    }
    return buf;
  }
  function sound(speed, k) {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (bufSpeed !== speed) { bufs = []; bufSpeed = speed; }
    return bufs[k] || (bufs[k] = noiseBuffer(.42 / speed));
  }
  function rustle(speed) {
    try {
      const buf = sound(speed, Math.floor(Math.random() * KINDS)), dur = buf.duration;
      if (ac.state !== 'running') ac.resume(); // iPad'de arama gelince "interrupted" olur
      const s = ac.createBufferSource(), f = ac.createBiquadFilter(), v = ac.createGain();
      s.buffer = buf; f.type = 'bandpass'; f.Q.value = .55;
      f.frequency.setValueAtTime(1500 + Math.random() * 400, ac.currentTime);
      f.frequency.linearRampToValueAtTime(3700 + Math.random() * 700, ac.currentTime + dur * .6);
      f.frequency.linearRampToValueAtTime(1300, ac.currentTime + dur);
      v.gain.value = .3;
      s.connect(f).connect(v).connect(ac.destination); s.start();
    } catch (_) { /* ses yoksa sessiz çevir */ }
  }

  // Kitap açılınca, sayfa çevrilmeden önce ses hazırlanır; her çeşit ayrı bir anda, arayüzü bekletmeden
  rustle.prep = (speed, k = 0) => { try { sound(speed, k); } catch (_) { return; } if (k + 1 < KINDS) setTimeout(() => rustle.prep(speed, k + 1), 60); };

  Object.assign(window, { THEMES, DESKS, FONTS, PAPERS, INKS, themeOf: theme, texture, textureCanvas, rustle });
})();
