(() => {
  const $ = id => document.getElementById(id);
  if (!$('cartPanel')) return;
  const items = [
    ['<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10v10h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 20v-5h4v5"/></svg>', 'Kasir', () => scrollTo(0, 0)],
    ['<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>', 'Cari', () => { scrollTo(0, 0); $('search').focus(); }],
    ['<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M7 12h10"/></svg>', 'Scan', () => { const s = $('scanBtn'); if (s && !s.hidden) s.click(); else { scrollTo(0, 0); $('search').focus(); } }],
    ['<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8h14l-1 13H6zM9 10V7a3 3 0 0 1 6 0v3"/></svg>', 'Keranjang', () => $('cartPanel').scrollIntoView()],
    ['<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>', 'Admin', () => location.href = 'admin.html']
  ];
  const nav = document.createElement('nav');
  nav.className = 'botnav';
  items.forEach(([icon, label, go], i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.innerHTML = `<i>${icon}</i><span>${label}</span>`;
    if (!i) b.className = 'on';
    if (label === 'Scan') b.className = 'scan-fab';
    b.onclick = () => {
      if (label !== 'Scan') nav.querySelector('.on')?.classList.remove('on');
      if (label !== 'Scan') b.classList.add('on');
      go();
    };
    nav.append(b);
  });
  document.body.append(nav);

  const share = document.createElement('button');
  share.type = 'button';
  share.className = 'btn share-btn';
  share.textContent = 'Bagikan';
  share.onclick = async () => {
    const text = $('receiptBody').innerText;
    try {
      if (navigator.share) await navigator.share({ title: 'Struk NBS KIOS', text });
      else { await navigator.clipboard.writeText(text); share.textContent = 'Tersalin ✓'; setTimeout(() => share.textContent = 'Bagikan', 1800); }
    } catch (e) {
      if (e.name !== 'AbortError') share.textContent = 'Gagal, coba lagi';
    }
  };
  $('closeReceipt').before(share);
})();
