(() => {
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });

  if (document.getElementById('cartList')) {
    // Tahan transaksi: simpan keranjang dulu, layani pembeli lain.
    const KEY = 'nbs_tahan';
    const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (_) { return []; } };
    const write = list => { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch (_) { return false; } };
    const box = el('div', 'tahan');
    const draw = () => {
      box.replaceChildren();
      const hold = el('button', 'btn full', '⏸ Tahan transaksi');
      hold.onclick = () => {
        if (saving || !cart.size) return toast('Keranjang masih kosong.');
        const name = document.getElementById('customer').value.trim() || new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
        if (!write([...read(), { name, items: [...cart] }])) return toast('Gagal menyimpan di HP ini.');
        resetSale(); draw(); toast('Transaksi ditahan.');
      };
      box.append(hold);
      read().forEach((h, i) => {
        const b = el('button', 'btn', `▶ ${h.name} (${h.items.reduce((n, x) => n + x[1], 0)})`);
        b.onclick = async () => {
          if (saving) return;
          if (cart.size) return toast('Selesaikan atau tahan keranjang sekarang dulu.');
          const list = read(); list.splice(i, 1); write(list);
          h.items.forEach(([id, qty]) => cart.set(id, qty));
          await loadProducts(); saveCart(); draw();
        };
        box.append(b);
      });
    };
    document.getElementById('cartList').before(box);
    draw();

    // Cari barang dengan suara.
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (Speech) {
      const mic = el('button', 'btn', '🎤 Cari suara');
      mic.onclick = () => {
        const r = new Speech();
        r.lang = 'id-ID';
        r.onresult = e => {
          const s = document.getElementById('search');
          s.value = e.results[0][0].transcript.replace(/\.$/, '');
          s.dispatchEvent(new Event('input'));
        };
        r.onerror = () => toast('Suara tidak terbaca. Cek izin mikrofon.');
        r.start();
      };
      document.getElementById('refreshBtn').before(mic);
    }
    return;
  }

  // Admin: grafik 7 hari dan daftar belanja.
  const count = document.getElementById('kProducts');
  if (!count) return;
  const card = el('div', 'panel grafik');
  count.closest('.admin-grid').after(card);
  const draw = async () => {
    const start = new Date(); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - 6);
    const { data, error } = await sb.from('pos_sales').select('total,created_at').is('voided_at', null).gte('created_at', start.toISOString()).limit(1000);
    const days = [...Array(7)].map((_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return { d, sum: 0 }; });
    (data || []).forEach(s => { const day = days.find(x => x.d.toDateString() === new Date(s.created_at).toDateString()); if (day) day.sum += Number(s.total); });
    const max = Math.max(1, ...days.map(x => x.sum));
    const bars = el('div', 'bars');
    days.forEach(x => {
      const col = el('button', 'bar');
      const fill = el('i'); fill.style.height = `${Math.max(3, x.sum / max * 100)}%`;
      col.append(fill, el('small', '', x.d.toLocaleDateString('id-ID', { weekday: 'short' })));
      col.onclick = () => toast(`${x.d.toLocaleDateString('id-ID')}: ${rp(x.sum)}`);
      bars.append(col);
    });
    const share = el('button', 'btn full', '🛒 Kirim daftar belanja ke WhatsApp');
    share.onclick = () => {
      const low = products.filter(p => p.active && p.stock <= p.min_stock);
      if (!low.length) return toast('Tidak ada stok menipis.');
      open('https://wa.me/?text=' + encodeURIComponent('Daftar belanja NBS KIOS:\n' + low.map(p => `- ${p.name} (sisa ${p.stock})`).join('\n')), '_blank');
    };
    card.replaceChildren(el('h2', '', 'Penjualan 7 hari'), error ? el('p', 'muted', 'Grafik gagal dimuat.') : bars, share);
  };
  new MutationObserver(draw).observe(count, { childList: true });
})();
