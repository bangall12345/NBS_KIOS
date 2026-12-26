let mfaFactorId = null, products = [], sales = [], salesLimit = 100;

// ---------- Login & MFA ----------
async function init() {
  const { data } = await sb.auth.getSession();
  if (!data.session) return showLogin();
  const { data: role, error } = await sb.from('user_roles').select('role').eq('user_id', data.session.user.id).maybeSingle();
  if (error) return toast(error.message);
  if (role?.role !== 'admin') { $('loginPanel').hidden = true; $('storePanel').hidden = false; return; }
  $('storePanel').hidden = true;
  const { data: aal, error: aalError } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError) return toast(aalError.message);
  if (aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') return showMfa().catch(e => toast(e.message));
  $('loginPanel').hidden = $('mfaPanel').hidden = true;
  $('dashboard').hidden = false;
  await loadStoreInfo(); fillSettings();
  await Promise.all([loadProducts(), loadToday()]);
}
function showLogin() { $('loginPanel').hidden = false; $('mfaPanel').hidden = $('dashboard').hidden = true; }

async function showMfa() {
  $('loginPanel').hidden = true; $('mfaPanel').hidden = false;
  const { data: factors, error } = await sb.auth.mfa.listFactors();
  if (error) throw error;
  const verified = (factors?.totp || [])[0];
  if (verified) {
    mfaFactorId = verified.id; $('mfaEnroll').hidden = true;
    $('mfaHelp').textContent = 'Masukkan kode 6 digit dari aplikasi authenticator.';
    return;
  }
  for (const f of factors?.all || []) if (f.factor_type === 'totp' && f.status === 'unverified') await sb.auth.mfa.unenroll({ factorId: f.id });
  const { data, error: enrollError } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'NBS KIOS Admin' });
  if (enrollError) throw enrollError;
  mfaFactorId = data.id;
  $('mfaQr').src = data.totp.qr_code; $('mfaSecret').textContent = data.totp.secret; $('mfaOpen').href = data.totp.uri;
  $('mfaEnroll').hidden = false;
  $('mfaHelp').textContent = 'Daftarkan akun pada aplikasi authenticator, lalu masukkan kode 6 digit.';
}
$('mfaForm').onsubmit = async e => {
  e.preventDefault();
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: mfaFactorId, code: $('mfaCode').value.trim() });
  if (error) return toast('Kode salah atau kedaluwarsa.');
  $('mfaCode').value = ''; await init();
};
$('loginForm').onsubmit = async e => {
  e.preventDefault();
  const { error } = await sb.auth.signInWithPassword({ email: $('email').value, password: $('password').value });
  if (error) return toast(error.message);
  await init();
};
$('logoutBtn').onclick = $('mfaLogout').onclick = async () => { await sb.auth.signOut(); location.reload(); };

// ---------- Tab ----------
const loaders = { inventory: loadProducts, stock: loadStockHistory, sales: loadSales, expenses: loadExpenses, reports: loadReport };
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.view').forEach(x => x.classList.toggle('active', x.id === 'view-' + b.dataset.view));
  loaders[b.dataset.view]?.();
});

// Kunci tombol selama proses agar data tidak tersimpan dua kali.
function onSubmit(formId, handler) {
  $(formId).onsubmit = async e => {
    e.preventDefault();
    const btn = $(formId).querySelector('button.primary');
    if (btn.disabled) return;
    btn.disabled = true;
    try { await handler(e.target); } catch (err) { toast(err.message); }
    btn.disabled = false;
  };
}
const must = ({ data, error }) => { if (error) throw error; return data; };
async function fetchAll(build) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const rows = must(await build().range(from, from + 999));
    all.push(...rows);
    if (rows.length < 1000) return all;
  }
}

// ---------- Periode (waktu lokal perangkat) ----------
function range(kind, fromValue, toValue) {
  const day = (offset = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offset); return d; };
  if (kind === 'today') return [day(), day(1)];
  if (kind === '7') return [day(-6), day(1)];
  if (kind === 'month') { const d = day(); d.setDate(1); return [d, day(1)]; }
  if (kind === 'custom') {
    const from = fromValue ? new Date(fromValue + 'T00:00') : null;
    let to = null; if (toValue) { to = new Date(toValue + 'T00:00'); to.setDate(to.getDate() + 1); }
    return [from, to];
  }
  return [null, null];
}
const report = async (from, to) => must(await sb.rpc('pos_report', { p_from: from?.toISOString() ?? null, p_to: to?.toISOString() ?? null }));

async function loadToday() {
  try {
    const r = await report(...range('today'));
    $('kSales').textContent = rp(r.revenue); $('kCount').textContent = r.count; $('kProfit').textContent = rp(r.profit);
  } catch (e) { toast(e.message); }
}

// ---------- Barang ----------
async function loadProducts() {
  try { products = await fetchAll(() => sb.from('pos_products').select('*').order('name')); }
  catch (e) { return toast(e.message); }
  const active = products.filter(p => p.active);
  const low = active.filter(p => p.stock <= p.min_stock);
  $('kProducts').textContent = active.length;
  $('kLow').textContent = low.length;
  $('stockProduct').innerHTML = $('adjustProduct').innerHTML = '<option value="">Pilih barang…</option>' +
    active.map(p => `<option value="${p.id}">${esc(p.name)} — stok ${p.stock}</option>`).join('');
  fillPhotoOptions();
  renderProducts();
}
function renderProducts() {
  const q = $('productSearch').value.trim().toLowerCase(), filter = $('productFilter').value;
  const rows = products.filter(p => (filter === 'inactive' ? !p.active : p.active) && (filter !== 'low' || p.stock <= p.min_stock)
    && `${p.name} ${p.category} ${p.barcode || ''}`.toLowerCase().includes(q));
  $('productRows').innerHTML = rows.map(p => `<tr><td>${p.image_url ? `<img class="thumb" src="${esc(p.image_url)}" alt="">` : `<span class="thumb">${esc(p.name.slice(0, 1).toUpperCase())}</span>`}<b>${esc(p.name)}</b></td><td>${esc(p.category)}</td><td>${esc(p.barcode || '-')}</td>
    <td class="${p.stock <= p.min_stock ? 'low' : ''}">${p.active ? `<button type="button" class="stok-btn" data-stock="${p.id}">${p.stock} ＋</button>` : p.stock}</td><td>${rp(p.cost_price)}</td><td>${rp(p.sell_price)}</td>
    <td><button class="btn" data-edit="${p.id}">Edit</button> <button class="btn ${p.active ? 'danger' : ''}" data-toggle="${p.id}">${p.active ? 'Nonaktifkan' : 'Aktifkan'}</button></td></tr>`).join('')
    || '<tr><td colspan="7">Tidak ada barang.</td></tr>';
}
$('productSearch').oninput = $('productFilter').onchange = renderProducts;
$('lowCard').onclick = () => { $('productFilter').value = 'low'; document.querySelector('[data-view="inventory"]').click(); renderProducts(); };
$('productRows').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.stock) return addStock(products.find(x => x.id === b.dataset.stock));
  const p = products.find(x => x.id === (b.dataset.edit || b.dataset.toggle));
  if (b.dataset.edit) return editProduct(p);
  if (p.active && !confirm(`Nonaktifkan "${p.name}"? Riwayat penjualan tidak dihapus.`)) return;
  const { error } = await sb.from('pos_products').update({ active: !p.active, updated_at: new Date().toISOString() }).eq('id', p.id);
  if (error) return toast(error.message);
  await loadProducts();
};

// Ketuk angka stok untuk langsung menambah.
function addStock(p) {
  const s = document.createElement('div');
  s.className = 'sheet';
  s.innerHTML = `<div><h2>${esc(p.name)}</h2><p class="muted">Stok sekarang ${p.stock}. Tambah berapa?</p>
    <input class="field" type="number" min="1" max="100000" inputmode="numeric" value="1">
    <div class="row">${[5, 10, 20, 50].map(n => `<button class="btn" data-n="${n}">${n}</button>`).join('')}</div>
    <div class="row"><button class="btn" data-x>Batal</button><button class="btn primary" data-ok>Tambah stok</button></div></div>`;
  const input = s.querySelector('input');
  s.onclick = async e => {
    if (e.target === s || e.target.matches('[data-x]')) return s.remove();
    if (e.target.dataset.n) input.value = e.target.dataset.n;
    if (!e.target.matches('[data-ok]')) return;
    const qty = Number(input.value);
    if (!Number.isInteger(qty) || qty < 1) return toast('Isi jumlah minimal 1.');
    e.target.disabled = true;
    const { data, error } = await sb.rpc('pos_record_stock_in', { p_product_id: p.id, p_quantity: qty });
    if (error) { e.target.disabled = false; return toast('Gagal: ' + error.message); }
    s.remove();
    toast(`${p.name}: stok sekarang ${data[0].new_stock}.`);
    await loadProducts();
  };
  document.body.append(s);
}

// Perkecil foto lalu unggah, hasilnya alamat foto.
async function uploadPhoto(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 800 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.8));
  const path = crypto.randomUUID() + '.jpg';
  must(await sb.storage.from('pos-images').upload(path, blob, { contentType: 'image/jpeg' }));
  return sb.storage.from('pos-images').getPublicUrl(path).data.publicUrl;
}

function editProduct(p) {
  $('productForm').reset();
  $('modalTitle').textContent = p ? 'Edit Barang' : 'Tambah Barang';
  $('pId').value = p?.id || ''; $('pName').value = p?.name || ''; $('pCategory').value = p?.category || '';
  $('pBarcode').value = p?.barcode || ''; $('pStock').value = p?.stock ?? ''; $('pMin').value = p?.min_stock ?? 5;
  $('pStock').disabled = !!p;
  $('stockHint').textContent = p ? 'Stok diubah lewat menu Stok (Masuk / Koreksi) agar tercatat.' : 'Jumlah barang yang tersedia sekarang.';
  $('pCost').value = p?.cost_price != null ? Number(p.cost_price) : '';
  $('pPrice').value = p?.sell_price != null ? Number(p.sell_price) : '';
  $('categoryList').innerHTML = [...new Set(products.map(x => x.category))].map(c => `<option value="${esc(c)}">`).join('');
  $('pPack').innerHTML = '<option value="">Bukan eceran</option>' + products.filter(x => x.active && !x.pack_id && x.id !== p?.id).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('');
  $('pPack').value = p?.pack_id || ''; $('pPackSize').value = p?.pack_size || '';
  $('productModal').classList.add('open');
}
$('newProduct').onclick = () => editProduct(null);
$('closeModal').onclick = () => $('productModal').classList.remove('open');
onSubmit('productForm', async () => {
  const id = $('pId').value;
  const row = {
    name: $('pName').value.trim(), category: $('pCategory').value.trim(), barcode: $('pBarcode').value.trim() || null,
    min_stock: Number($('pMin').value), cost_price: Number($('pCost').value), sell_price: Number($('pPrice').value),
    updated_at: new Date().toISOString()
  };
  row.pack_id = $('pPack').value || null;
  row.pack_size = row.pack_id ? Number($('pPackSize').value) : null;
  if (row.pack_id && !(row.pack_size >= 2)) return toast('Isi jumlah batang per bungkus.');
  if (!id) row.stock = Number($('pStock').value);
  if (row.sell_price < row.cost_price && !confirm('Harga jual lebih rendah dari harga modal. Tetap simpan?')) return;
  const file = $('pPhoto').files[0];
  if (file) row.image_url = await uploadPhoto(file);
  const { error } = id ? await sb.from('pos_products').update(row).eq('id', id) : await sb.from('pos_products').insert(row);
  if (error) return toast(error.code === '23505' ? 'Barcode sudah dipakai barang lain (cek juga barang nonaktif).' : error.message);
  $('productModal').classList.remove('open');
  toast(id ? 'Perubahan disimpan.' : 'Barang ditambahkan.');
  await loadProducts();
});

// ---------- Foto Stok ----------
let photoBlob = null;
function fillPhotoOptions() {
  const selected = $('photoProduct').value;
  $('photoProduct').innerHTML = '<option value="">＋ Barang baru</option>' +
    products.filter(p => p.active).map(p => `<option value="${p.id}">${esc(p.name)} — stok ${p.stock}</option>`).join('');
  $('photoProduct').value = selected;
  $('categoryList').innerHTML = [...new Set(products.map(x => x.category))].map(c => `<option value="${esc(c)}">`).join('');
  togglePhotoNew();
}
function togglePhotoNew() {
  const isNew = !$('photoProduct').value;
  $('photoNew').hidden = !isNew;
  ['photoName', 'photoCategory', 'photoCost', 'photoPrice'].forEach(id => { $(id).required = isNew; });
}
$('photoProduct').onchange = togglePhotoNew;

// Foto diperkecil dulu agar hemat kuota dan penyimpanan.
$('photoFile').onchange = async () => {
  const file = $('photoFile').files[0];
  photoBlob = null; $('photoPreview').hidden = true;
  if (!file) return;
  try {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, 800 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    photoBlob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.8));
    $('photoPreview').src = canvas.toDataURL('image/jpeg', 0.6); $('photoPreview').hidden = false;
    // Bila barcode terlihat di foto, barangnya dipilih otomatis.
    if ('BarcodeDetector' in window) {
      const [code] = await new BarcodeDetector().detect(image).catch(() => []);
      if (code) {
        const found = products.find(p => p.active && p.barcode === code.rawValue);
        if (found) { $('photoProduct').value = found.id; toast('Barang dikenali dari barcode: ' + found.name); }
        else { $('photoProduct').value = ''; $('photoBarcode').value = code.rawValue; }
        togglePhotoNew();
      }
    }
  } catch (_) { toast('Foto tidak bisa dibaca. Coba ambil ulang.'); }
};

onSubmit('photoForm', async form => {
  if (!photoBlob) return toast('Ambil foto barang dulu.');
  const id = $('photoProduct').value, qty = Number($('photoQty').value);
  const path = crypto.randomUUID() + '.jpg';
  must(await sb.storage.from('pos-images').upload(path, photoBlob, { contentType: 'image/jpeg' }));
  const image_url = sb.storage.from('pos-images').getPublicUrl(path).data.publicUrl;
  let message;
  if (id) {
    const data = must(await sb.rpc('pos_record_stock_in', { p_product_id: id, p_quantity: qty }));
    const { error } = await sb.from('pos_products').update({ image_url, updated_at: new Date().toISOString() }).eq('id', id);
    message = `${data[0].product_name}: stok sekarang ${data[0].new_stock}.` + (error ? ' Foto gagal disimpan.' : '');
  } else {
    const { error } = await sb.from('pos_products').insert({
      name: $('photoName').value.trim(), category: $('photoCategory').value.trim(), barcode: $('photoBarcode').value.trim() || null,
      cost_price: Number($('photoCost').value), sell_price: Number($('photoPrice').value), stock: qty, image_url
    });
    if (error) return toast(error.code === '23505' ? 'Barcode sudah dipakai barang lain.' : error.message);
    message = `Barang baru tersimpan dengan stok ${qty}.`;
  }
  form.reset(); photoBlob = null; $('photoPreview').hidden = true; $('photoProduct').value = '';
  toast(message);
  await loadProducts();
});

// ---------- Stok ----------
onSubmit('stockInForm', async form => {
  const cost = $('stockCost').value;
  const data = must(await sb.rpc('pos_record_stock_in', {
    p_product_id: $('stockProduct').value, p_quantity: Number($('stockQty').value), p_cost_price: cost === '' ? null : Number(cost),
    p_supplier: $('stockSupplier').value.trim() || null, p_note: $('stockNote').value.trim() || null
  }));
  form.reset();
  toast(`Stok masuk tersimpan. ${data[0].product_name} sekarang ${data[0].new_stock}.`);
  await Promise.all([loadProducts(), loadStockHistory()]);
});
onSubmit('adjustForm', async form => {
  must(await sb.rpc('pos_adjust_stock', { p_product_id: $('adjustProduct').value, p_new_stock: Number($('adjustQty').value), p_reason: $('adjustReason').value }));
  form.reset(); toast('Koreksi stok tersimpan.');
  await Promise.all([loadProducts(), loadStockHistory()]);
});
async function loadStockHistory() {
  const { data, error } = await sb.from('pos_stock_movements').select('*').order('created_at', { ascending: false }).limit(200);
  if (error) return toast(error.message);
  const sign = x => x.movement_type === 'Penjualan' ? '−' : x.movement_type === 'Penyesuaian' ? '±' : '+';
  $('stockRows').innerHTML = data.map(x => `<tr><td>${waktu(x.created_at)}</td><td><b>${esc(x.product_name)}</b></td>
    <td><span class="movement ${x.movement_type === 'Masuk' ? 'in' : ''}">${esc(x.movement_type)}</span></td>
    <td>${sign(x)}${x.quantity}</td><td>${x.stock_after ?? '-'}</td><td>${esc([x.supplier, x.note].filter(Boolean).join(' · ') || '-')}</td></tr>`).join('')
    || '<tr><td colspan="6">Belum ada riwayat stok.</td></tr>';
}

// ---------- Penjualan ----------
async function loadSales() {
  const { data, error } = await sb.from('pos_sales').select('*').order('created_at', { ascending: false }).limit(salesLimit);
  if (error) return toast(error.message);
  sales = data;
  $('moreSales').hidden = data.length < salesLimit;
  $('salesRows').innerHTML = data.map(s => `<tr class="${s.voided_at ? 'voided' : ''}"><td>${waktu(s.created_at)}</td><td>#${s.sale_number}</td>
    <td>${esc(s.customer_name || '-')}</td><td>${esc(s.payment_method)}</td><td>${rp(s.total)}</td><td>${rp(s.profit)}</td>
    <td><button class="btn" data-receipt="${s.id}">Struk</button> ${s.voided_at ? `<span class="movement" title="${esc(s.void_reason)}">Batal</span>`
      : `<button class="btn danger" data-void="${s.id}">Batalkan</button>`}</td></tr>`).join('') || '<tr><td colspan="7">Belum ada transaksi.</td></tr>';
}
$('salesRows').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.receipt) return showReceipt(b.dataset.receipt);
  const sale = sales.find(s => s.id === b.dataset.void);
  const reason = prompt(`Batalkan transaksi #${sale.sale_number} (${rp(sale.total)})?\nStok akan dikembalikan. Tulis alasannya:`);
  if (reason === null) return;
  const { error } = await sb.rpc('pos_void_sale', { p_sale_id: sale.id, p_reason: reason });
  if (error) return toast(error.message);
  toast('Transaksi dibatalkan.');
  await Promise.all([loadSales(), loadProducts(), loadToday()]);
};
$('reloadSales').onclick = () => Promise.all([loadSales(), loadToday()]);
$('moreSales').onclick = () => { salesLimit += 100; loadSales(); };

// ---------- Pengeluaran ----------
onSubmit('expenseForm', async form => {
  must(await sb.from('pos_expenses').insert({ name: $('expenseName').value.trim(), amount: Number($('expenseAmount').value), note: $('expenseNote').value.trim() || null }));
  form.reset(); toast('Pengeluaran tersimpan.');
  await loadExpenses();
});
async function loadExpenses() {
  const { data, error } = await sb.from('pos_expenses').select('*').order('created_at', { ascending: false }).limit(200);
  if (error) return toast(error.message);
  $('expenseRows').innerHTML = data.map(x => `<tr><td>${waktu(x.created_at)}</td><td>${esc(x.name)}</td><td>${esc(x.note || '-')}</td><td>${rp(x.amount)}</td>
    <td><button class="btn danger" data-del="${x.id}">Hapus</button></td></tr>`).join('') || '<tr><td colspan="5">Belum ada pengeluaran.</td></tr>';
}
$('expenseRows').onclick = async e => {
  const b = e.target.closest('[data-del]');
  if (!b || !confirm('Hapus pengeluaran ini?')) return;
  const { error } = await sb.from('pos_expenses').delete().eq('id', b.dataset.del);
  if (error) return toast(error.message);
  await loadExpenses();
};

// ---------- Laporan ----------
const selectedRange = () => range($('period').value, $('dateFrom').value, $('dateTo').value);
async function loadReport() {
  $('customDates').hidden = $('period').value !== 'custom';
  try {
    const r = await report(...selectedRange());
    $('rRevenue').textContent = rp(r.revenue); $('rProfit').textContent = rp(r.profit);
    $('rExpense').textContent = rp(r.expense); $('rNet').textContent = rp(r.profit - r.expense);
    $('rSummary').textContent = `${r.count} transaksi · total diskon ${rp(r.discount)}`;
    $('methodRows').innerHTML = r.methods.map(m => `<tr><td>${esc(m.method)}</td><td>${m.count}</td><td>${rp(m.total)}</td></tr>`).join('') || '<tr><td colspan="3">Belum ada data.</td></tr>';
    $('topRows').innerHTML = r.top.map(t => `<tr><td>${esc(t.name)}</td><td>${t.qty}</td><td>${rp(t.total)}</td></tr>`).join('') || '<tr><td colspan="3">Belum ada data.</td></tr>';
  } catch (e) { toast(e.message); }
}
$('period').onchange = $('dateFrom').onchange = $('dateTo').onchange = loadReport;

$('exportCsv').onclick = async () => {
  const [from, to] = selectedRange();
  let rows;
  try {
    rows = await fetchAll(() => {
      let q = sb.from('pos_sales').select('*').order('created_at');
      if (from) q = q.gte('created_at', from.toISOString());
      if (to) q = q.lt('created_at', to.toISOString());
      return q;
    });
  } catch (e) { return toast(e.message); }
  if (!rows.length) return toast('Tidak ada transaksi pada periode ini.');
  // Teks yang diawali = + - @ diberi tanda kutip agar tidak dijalankan sebagai rumus Excel.
  const cell = v => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const csv = [['Waktu', 'Nomor', 'Pelanggan', 'Metode', 'Diskon', 'Total', 'Modal', 'Laba', 'Status', 'Alasan batal'],
    ...rows.map(s => [waktu(s.created_at), Number(s.sale_number), s.customer_name, s.payment_method, Number(s.discount), Number(s.total),
      Number(s.cost_total), Number(s.profit), s.voided_at ? 'Batal' : 'Selesai', s.void_reason])]
    .map(r => r.map(cell).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'penjualan-nbs-kios.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

// ---------- Pengaturan struk ----------
function fillSettings() {
  $('sName').value = storeInfo.store_name || ''; $('sAddress').value = storeInfo.address || '';
  $('sPhone').value = storeInfo.phone || ''; $('sFooter').value = storeInfo.footer || '';
}
onSubmit('settingsForm', async () => {
  must(await sb.from('pos_settings').update({ store_name: $('sName').value.trim(), address: $('sAddress').value.trim(),
    phone: $('sPhone').value.trim(), footer: $('sFooter').value.trim() }).eq('id', 1));
  await loadStoreInfo(); toast('Pengaturan struk disimpan.');
});

init();

// ---------- Daftar: Google & OTP email ----------
$('googleBtn').onclick = async () => {
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
  if (error) toast(error.message);
};
onSubmit('otpForm', async () => {
  const email = $('otpEmail').value.trim();
  if ($('otpBox').hidden) {
    must(await sb.auth.signInWithOtp({ email }));
    $('otpBox').hidden = false; $('otpBtn').textContent = 'Verifikasi kode';
    return toast('Kode dikirim. Cek email Anda.');
  }
  must(await sb.auth.verifyOtp({ email, token: $('otpCode').value.trim(), type: 'email' }));
  await init();
});
onSubmit('storeForm', async () => {
  must(await sb.rpc('pos_buat_toko', { p_nama: $('storeName').value.trim() }));
  await init();
});
