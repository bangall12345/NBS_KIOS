const sb = createNbsClient();
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const rp = n => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
const tgl = d => d ? new Date(d).toLocaleDateString('id-ID') : '-';
const hidup = t => t.aktif && (!t.sampai || new Date(t.sampai) > new Date());
let toko = [];

async function load() {
  const { data: s } = await sb.auth.getSession();
  if (!s.session) return $('info').textContent = 'Masuk dulu lewat dashboard toko, lalu buka halaman ini lagi.';
  const { data, error } = await sb.rpc('pos_platform_stores');
  if (error) return $('info').textContent = error.message;
  toko = data;
  const total = k => toko.reduce((a, t) => a + Number(t[k]), 0), on = toko.filter(hidup).length;
  $('stats').innerHTML = [['Total toko', toko.length], ['Aktif', on], ['Nonaktif', toko.length - on], ['Transaksi', total('transaksi')]]
    .map(([a, b]) => `<div class="box"><small>${a}</small><b>${b}</b></div>`).join('') +
    `<div class="box wide"><small>Omzet semua toko</small><b>${rp(total('omzet'))}</b></div>`;
  draw();
}

function shown() {
  const q = $('cari').value.toLowerCase(), f = $('filter').value;
  const rows = toko.filter(t => `${t.nama} ${t.email}`.toLowerCase().includes(q) && (f !== 'aktif' || hidup(t)) && (f !== 'mati' || !hidup(t)));
  return f === 'omzet' ? rows.sort((a, b) => b.omzet - a.omzet) : rows;
}

function draw() {
  const rows = shown();
  $('info').textContent = rows.length + ' toko ditampilkan';
  $('list').innerHTML = rows.map(t => `<article data-id="${t.id}">
    <span class="badge ${hidup(t) ? '' : 'off'}">${hidup(t) ? 'Aktif' : t.aktif ? 'Habis' : 'Nonaktif'}</span>
    <h3>${esc(t.nama)}</h3><div class="m">${esc(t.email)}${t.telepon ? ' · ' + esc(t.telepon) : ''}</div>
    <p>${t.barang} barang · ${t.transaksi} transaksi · <b>${rp(t.omzet)}</b><br>
    <small>Daftar ${tgl(t.dibuat)} · Login ${tgl(t.login)} · Masa aktif ${t.sampai ? tgl(t.sampai) : 'tanpa batas'}</small></p>
    <input data-note value="${esc(t.catatan)}" placeholder="Catatan pribadi" maxlength="200">
    <div class="row"><button data-a="note">Simpan catatan</button><button data-a="30" class="gold">+30 hari</button><button data-a="365">+1 tahun</button>
    <button data-a="0">Tanpa batas</button><button data-a="copy">Salin email</button><button data-a="toggle" class="red">${t.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button></div></article>`).join('');
}

$('list').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  const card = b.closest('article'), t = toko.find(x => x.id === card.dataset.id), a = b.dataset.a;
  if (a === 'copy') { await navigator.clipboard.writeText(t.email || ''); return b.textContent = 'Tersalin'; }
  if (a !== 'note' && b.dataset.yakin !== '1') { b.dataset.yakin = '1'; return b.textContent = 'Ketuk lagi'; }
  b.disabled = true;
  const { error } = a === 'toggle' ? await sb.rpc('pos_platform_set_active', { p_store: t.id, p_active: !t.aktif })
    : a === 'note' ? await sb.rpc('pos_platform_set_note', { p_store: t.id, p_note: card.querySelector('[data-note]').value })
    : await sb.rpc('pos_platform_set_expiry', { p_store: t.id, p_days: Number(a) });
  if (error) { b.disabled = false; return alert(error.message); }
  load();
};

$('cari').oninput = $('filter').onchange = draw;
$('muat').onclick = load;
$('unduh').onclick = () => {
  const cell = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const keys = ['nama', 'email', 'telepon', 'barang', 'transaksi', 'omzet', 'dibuat', 'sampai', 'aktif', 'catatan'];
  const csv = [keys, ...shown().map(t => keys.map(k => t[k]))].map(r => r.map(cell).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = 'toko-nbs.csv'; a.click();
};
load();
