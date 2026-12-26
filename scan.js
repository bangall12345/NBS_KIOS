// Scan barang dari tampilan kemasan (tanpa barcode). Semua diproses di HP.
(() => {
  if (!$('scanBtn')) return;
  const KEY = 'nbs_scan_v1';
  let memory = {}; try { memory = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) {}
  const photoSig = new Map();
  let ui, video, media, timer, last = null, streak = 0, hold = null, torch = false;

  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  // Ciri gambar: sebaran warna + pola 8×8 pada kotak tengah.
  function signature(src) {
    const w = src.videoWidth || src.naturalWidth, h = src.videoHeight || src.naturalHeight;
    if (!w) return null;
    const s = Math.min(w, h) * 0.65;
    g.drawImage(src, (w - s) / 2, (h - s) / 2, s, s, 0, 0, 32, 32);
    const d = g.getImageData(0, 0, 32, 32).data, hist = Array(64).fill(0), grid = Array(192).fill(0);
    for (let i = 0; i < 1024; i++) {
      const [r, gr, b] = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
      hist[(r >> 6) * 16 + (gr >> 6) * 4 + (b >> 6)]++;
      const c = (Math.floor(i / 128) * 8 + Math.floor((i % 32) / 4)) * 3;
      grid[c] += r / 16; grid[c + 1] += gr / 16; grid[c + 2] += b / 16;
    }
    return { h: hist, g: grid.map(Math.round) };
  }
  function similar(a, b) {
    let inter = 0, dot = 0, x = 0, y = 0;
    for (let i = 0; i < 64; i++) inter += Math.min(a.h[i], b.h[i]);
    const ma = a.g.reduce((n, v) => n + v, 0) / 192, mb = b.g.reduce((n, v) => n + v, 0) / 192;
    for (let i = 0; i < 192; i++) { const p = a.g[i] - ma, q = b.g[i] - mb; dot += p * q; x += p * p; y += q * q; }
    return 0.5 * inter / 1024 + 0.5 * Math.max(0, dot / (Math.sqrt(x * y) || 1));
  }
  function rank(sig) {
    return products.map(p => {
      const list = [...(memory[p.id] || []), ...(photoSig.has(p.id) ? [photoSig.get(p.id)] : [])];
      return { p, score: Math.max(0, ...list.map(v => similar(sig, v))) };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
  }
  function loadPhotos() {
    products.filter(p => p.image_url && !photoSig.has(p.id)).forEach(p => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => { try { photoSig.set(p.id, signature(img)); } catch (_) {} };
      img.src = p.image_url;
    });
  }
  function learn(id, sig) {
    memory[id] = [...(memory[id] || []), sig].slice(-8);
    try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch (_) { toast('Memori scan di HP ini penuh.'); }
  }
  const q = s => ui.querySelector(s);
  function summary() {
    const t = totals();
    q('.scan-total').textContent = `${t.count} barang · ${rp(t.total)}`;
  }
  function add(p, sig) {
    if (p.stock <= 0) return toast(p.name + ' habis.');
    setQty(p.id, (cart.get(p.id) || 0) + 1);
    hold = sig; streak = 0; navigator.vibrate?.(80);
    q('.scan-status').textContent = '✓ ' + p.name + ' masuk keranjang';
    q('.scan-picks').replaceChildren(choice(p, '＋1 lagi', () => add(p, sig)));
    summary();
  }
  function choice(p, label, go) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'scan-pick';
    b.textContent = `${label || p.name} · ${rp(p.sell_price)}`;
    b.onclick = go; return b;
  }
  // Barang belum dikenal: cari namanya sekali, foto saat ini disimpan.
  function teach() {
    const sig = signature(video); if (!sig) return;
    clearInterval(timer);
    const box = q('.scan-teach'); box.hidden = false;
    const input = box.querySelector('input'), list = box.querySelector('.scan-list');
    const draw = () => list.replaceChildren(...products.filter(p => p.name.toLowerCase().includes(input.value.toLowerCase())).slice(0, 30)
      .map(p => choice(p, '', () => { learn(p.id, sig); closeTeach(); add(p, sig); })));
    input.value = ''; input.oninput = draw; draw();
  }
  function closeTeach() { q('.scan-teach').hidden = true; clearInterval(timer); timer = setInterval(tick, 350); }
  let detector;
  async function tick() {
    if (!video.videoWidth || saving) return;
    const sig = signature(video);
    if (hold) { if (similar(sig, hold) > 0.8) return; hold = null; q('.scan-status').textContent = 'Arahkan barang berikutnya'; }
    if (detector) {
      const [code] = await detector.detect(video).catch(() => []);
      const p = code && products.find(x => x.barcode === code.rawValue);
      if (p) return add(p, sig);
    }
    // Layar polos tidak dicocokkan.
    const avg = sig.g.reduce((n, v) => n + v, 0) / 192;
    if (sig.g.reduce((n, v) => n + Math.abs(v - avg), 0) / 192 < 6) return;
    const [a, b] = rank(sig);
    if (!a || a.score < 0.62) { q('.scan-status').textContent = 'Belum dikenali. Ketuk "Ajari barang".'; q('.scan-picks').replaceChildren(); return; }
    const sure = a.score >= 0.86 && a.score - (b?.score || 0) >= 0.06;
    streak = sure && last === a.p.id ? streak + 1 : 0; last = a.p.id;
    if (streak >= 2) return add(a.p, sig);
    q('.scan-status').textContent = sure ? 'Tahan sebentar…' : 'Yang mana?';
    q('.scan-picks').replaceChildren(...rank(sig).slice(0, 3).filter(x => x.score >= 0.62)
      .map(x => choice(x.p, '', () => { learn(x.p.id, sig); add(x.p, sig); })));
  }
  function close() {
    clearInterval(timer); media?.getTracks().forEach(t => t.stop()); ui?.remove(); ui = null;
    document.body.classList.remove('scanning');
  }
  $('scanBtn').onclick = async () => {
    if (ui) return;
    ui = document.createElement('div'); ui.className = 'scan-screen';
    ui.innerHTML = `<video playsinline muted></video><div class="scan-frame"></div>
      <div class="scan-top"><button data-x aria-label="Tutup">✕</button><b>Scan Barang</b><button data-torch aria-label="Senter">⚡</button></div>
      <div class="scan-bottom"><p class="scan-status">Arahkan barang ke kotak</p><div class="scan-picks"></div>
        <button class="btn full" data-teach>＋ Ajari barang</button>
        <button class="btn primary full" data-pay><span class="scan-total"></span> · Bayar ›</button></div>
      <div class="scan-teach" hidden><input class="field" placeholder="Cari nama barang…"><div class="scan-list"></div><button class="btn full" data-back>Batal</button></div>`;
    document.body.append(ui); document.body.classList.add('scanning'); summary();
    q('[data-x]').onclick = close;
    q('[data-teach]').onclick = teach;
    q('[data-back]').onclick = closeTeach;
    q('[data-pay]').onclick = () => { close(); $('cartPanel').scrollIntoView(); };
    q('[data-torch]').onclick = () => { torch = !torch; media?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch }] }).catch(() => toast('Senter tidak didukung.')); };
    video = q('video'); hold = null; torch = false;
    try {
      media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (!ui) return media.getTracks().forEach(t => t.stop());
      video.srcObject = media; await video.play();
      detector = 'BarcodeDetector' in window ? new BarcodeDetector() : null;
      loadPhotos(); timer = setInterval(tick, 350);
    } catch (e) { close(); toast('Kamera tidak bisa dibuka: ' + e.message); }
  };
  $('scanBtn').hidden = false;
  $('scanBtn').textContent = '📷 Scan Barang';
  $('scanBtn').classList.add('primary', 'scan-main');
  document.addEventListener('visibilitychange', () => { if (document.hidden && ui) close(); });
})();
