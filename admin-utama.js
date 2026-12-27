const sb = createNbsClient();
const info = document.getElementById('info'), list = document.getElementById('list');
const el = (tag, text) => { const n = document.createElement(tag); n.textContent = text; return n; };

async function load() {
  const { data: s } = await sb.auth.getSession();
  if (!s.session) { info.textContent = 'Masuk dulu lewat dashboard toko, lalu buka halaman ini lagi.'; return; }
  const { data, error } = await sb.rpc('pos_platform_overview');
  if (error) { info.textContent = error.message; return; }
  info.textContent = data.length + ' toko terdaftar';
  list.replaceChildren(...data.map(t => {
    const card = document.createElement('section'); card.className = 'panel'; card.style.cssText = 'margin-bottom:12px;padding:14px';
    const button = el('button', t.aktif ? 'Nonaktifkan' : 'Aktifkan'); button.className = 'btn' + (t.aktif ? '' : ' primary');
    button.onclick = async () => {
      if (button.dataset.yakin !== '1') { button.dataset.yakin = '1'; button.textContent = 'Ketuk lagi untuk yakin'; return; }
      button.disabled = true;
      const { error: e } = await sb.rpc('pos_platform_set_active', { p_store: t.store_id, p_active: !t.aktif });
      if (e) { info.textContent = e.message; button.disabled = false; return; }
      load();
    };
    card.append(el('h3', t.nama + (t.aktif ? '' : ' (nonaktif)')), el('p', t.email || '-'),
      el('p', 'Daftar: ' + new Date(t.dibuat).toLocaleDateString('id-ID') + ' · ' + t.barang + ' barang · ' + t.transaksi + ' transaksi'), button);
    return card;
  }));
}
load();
