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

    // Jual rokok eceran langsung dari kasir.
    const jual = el('button', 'btn', '🚬 Jual Eceran');
    jual.onclick = () => {
      if (saving) return;
      const packs = products.filter(p => !p.pack_id);
      if (!packs.length) return toast('Belum ada barang.');
      const s = el('div', 'sheet');
      s.innerHTML = `<div><h2>Jual eceran</h2>
        <label>Rokok<select class="field" data-pack>${packs.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
        <div data-new><label>Isi batang per bungkus<input class="field" type="number" min="2" max="100" inputmode="numeric" data-isi></label>
        <label>Harga per batang (Rp)<input class="field" type="number" min="0" inputmode="numeric" value="2500" data-harga></label></div>
        <label>Jumlah batang<input class="field" type="number" min="1" inputmode="numeric" value="2" data-qty></label>
        <div class="row"><button class="btn" data-x>Batal</button><button class="btn primary" data-ok>Masukkan keranjang</button></div></div>`;
      const q = sel => s.querySelector(sel);
      const find1 = () => products.find(p => p.pack_id === q('[data-pack]').value);
      const sync = () => { q('[data-new]').hidden = !!find1(); };
      q('[data-pack]').onchange = sync; sync();
      s.onclick = async ev => {
        if (ev.target === s || ev.target.matches('[data-x]')) return s.remove();
        if (!ev.target.matches('[data-ok]')) return;
        const qty = Number(q('[data-qty]').value);
        if (!Number.isInteger(qty) || qty < 1) return toast('Isi jumlah batang.');
        let e = find1();
        if (!e) {
          const pack = packs.find(p => p.id === q('[data-pack]').value);
          const isi = Number(q('[data-isi]').value), harga = Number(q('[data-harga]').value);
          if (!Number.isInteger(isi) || isi < 2 || isi > 100 || !(harga > 0)) return toast('Isi jumlah batang per bungkus dan harganya.');
          ev.target.disabled = true;
          const { data, error } = await sb.from('pos_products').insert({
            name: pack.name + ' Eceran', category: pack.category, stock: 0, min_stock: 0,
            cost_price: Math.round(Number(pack.cost_price) / isi), sell_price: harga, pack_id: pack.id, pack_size: isi
          }).select().single();
          if (error) { ev.target.disabled = false; return toast('Gagal: ' + error.message + '. Pastikan eceran-v2.sql sudah dijalankan.'); }
          await loadProducts();
          e = products.find(p => p.id === data.id);
        }
        s.remove();
        if (e) setQty(e.id, (cart.get(e.id) || 0) + qty);
      };
      document.body.append(s);
    };
    document.getElementById('refreshBtn').before(jual);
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
      const low = products.filter(p => p.active && !p.pack_id && p.stock <= p.min_stock);
      if (!low.length) return toast('Tidak ada stok menipis.');
      open('https://wa.me/?text=' + encodeURIComponent('Daftar belanja NBS KIOS:\n' + low.map(p => `- ${p.name} (sisa ${p.stock})`).join('\n')), '_blank');
    };
    card.replaceChildren(el('h2', '', 'Penjualan 7 hari'), error ? el('p', 'muted', 'Grafik gagal dimuat.') : bars, share);
  };
  new MutationObserver(draw).observe(count, { childList: true });
})();
