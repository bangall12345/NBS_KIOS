(() => {
  const $ = id => document.getElementById(id);
  if (!$('cartPanel')) return;
  const items = [
    ['▦', 'Kasir', () => scrollTo(0, 0)],
    ['⌕', 'Cari', () => { scrollTo(0, 0); $('search').focus(); }],
    ['🛒', 'Keranjang', () => $('cartPanel').scrollIntoView()],
    ['▤', 'Admin', () => location.href = 'admin.html']
  ];
  const nav = document.createElement('nav');
  nav.className = 'botnav';
  items.forEach(([icon, label, go], i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.innerHTML = `<i>${icon}</i><span>${label}</span>`;
    if (!i) b.className = 'on';
    b.onclick = () => {
      nav.querySelector('.on')?.classList.remove('on');
      b.classList.add('on');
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
