let products = [], category = 'Semua', stream = null, detector = null, scanActive = false, saving = false;
let clientRef = null; // tetap sama bila transaksi yang sama dicoba ulang
const cart = new Map(); // id barang -> jumlah
const CART_KEY = 'nbs_cart';

async function init() {
  const { data, error } = await sb.auth.getSession();
  if (error || !data.session) return location.replace('admin.html');
  const me = data.session.user;
  const { data: role } = await sb.from('user_roles').select('role').eq('user_id', me.id).maybeSingle();
  if (role?.role !== 'admin') return location.replace('admin.html');
  const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!aal || (aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2')) return location.replace('admin.html');
  $('userLabel').textContent = me.email || 'Admin';
  restoreCart();
  await Promise.all([loadStoreInfo(), loadProducts()]);
  sb.channel('nbs-pos-stock').on('postgres_changes', { event: '*', schema: 'public', table: 'pos_products' }, loadProducts).subscribe();
}

function restoreCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(CART_KEY) || 'null');
    if (saved) { saved.items.forEach(([id, qty]) => cart.set(id, qty)); clientRef = saved.ref; }
  } catch (_) {}
}
function saveCart() {
  try { localStorage.setItem(CART_KEY, JSON.stringify({ items: [...cart], ref: clientRef })); } catch (_) {}
}

async function loadProducts() {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('pos_products').select('*').eq('active', true).order('name').range(from, from + 999);
    if (error) {
      $('products').innerHTML = `<div class="empty">${esc(error.message)}<br>Pastikan SQL NBS KIOS sudah dijalankan.</div>`;
      return;
    }
    all.push(...data);
    if (data.length < 1000) break;
  }
  // Stok eceran = sisa batang + isi semua bungkus.
  for (const p of all) {
    const pack = p.pack_id && all.find(x => x.id === p.pack_id);
    if (pack) p.stock += pack.stock * p.pack_size;
  }
  products = all;
  // Sesuaikan keranjang bila stok berkurang atau barang dinonaktifkan di perangkat lain.
  if (!saving) for (const [id, qty] of cart) {
    const p = find(id);
    if (!p || p.stock <= 0) { cart.delete(id); toast('Ada barang habis/nonaktif yang dikeluarkan dari keranjang.'); }
    else if (qty > p.stock) { cart.set(id, p.stock); toast(`Jumlah ${p.name} disesuaikan dengan stok.`); }
  }
  renderCategories(); renderProducts(); renderCart();
}
const find = id => products.find(p => p.id === id);

function renderCategories() {
  const cats = ['Semua', ...new Set(products.map(p => p.category).filter(Boolean))];
  if (!cats.includes(category)) category = 'Semua';
  $('categories').innerHTML = cats.map(c => `<button class="chip ${c === category ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
}
$('categories').onclick = e => {
  const b = e.target.closest('[data-cat]'); if (!b) return;
  category = b.dataset.cat; renderCategories(); renderProducts();
};

function renderProducts() {
  const q = $('search').value.trim().toLowerCase();
  const list = products.filter(p => (category === 'Semua' || p.category === category) && `${p.name} ${p.barcode || ''}`.toLowerCase().includes(q));
  $('products').innerHTML = list.length ? list.map(p => `
    <button class="product" data-id="${p.id}" ${p.stock <= 0 ? 'disabled' : ''}>
      ${p.image_url ? `<img class="pimg" src="${esc(p.image_url)}" alt="" loading="lazy">` : `<span class="picon">${esc((p.name || '?').slice(0, 1).toUpperCase())}</span>`}<b>${esc(p.name)}</b>
      <small>${esc(p.category)} · <span class="stock ${p.stock <= p.min_stock ? 'low' : ''}">${p.stock <= 0 ? 'Habis' : 'Stok ' + p.stock}</span></small>
      <strong>${rp(p.sell_price)}</strong></button>`).join('')
    : `<div class="empty">${products.length ? 'Barang tidak ditemukan.' : 'Belum ada barang. Tambahkan lewat menu Admin.'}</div>`;
}
$('products').onclick = e => { const b = e.target.closest('[data-id]'); if (b) setQty(b.dataset.id, (cart.get(b.dataset.id) || 0) + 1); };

function setQty(id, qty) {
  const p = find(id); if (!p || saving) return;
  if (qty > p.stock) { toast(`Stok ${p.name} hanya ${p.stock}.`); qty = p.stock; }
  if (qty <= 0) cart.delete(id); else cart.set(id, qty);
  clientRef = null;
  renderCart();
}

function totals() {
  let count = 0, subtotal = 0;
  for (const [id, qty] of cart) { const p = find(id); if (p) { count += qty; subtotal += qty * Number(p.sell_price); } }
  const discount = Math.min(Math.max(0, Math.round(Number($('discount').value) || 0)), subtotal);
  return { count, subtotal, discount, total: subtotal - discount };
}

function renderCart() {
  const rows = [...cart].map(([id, qty]) => [find(id), qty]).filter(([p]) => p);
  $('cartList').innerHTML = rows.length ? rows.map(([p, qty]) => `
    <div class="cart-row"><div><b>${esc(p.name)}</b><div class="muted">${rp(p.sell_price)} × ${qty} = ${rp(p.sell_price * qty)}</div></div>
      <div class="qty"><button data-id="${p.id}" data-d="-1" aria-label="Kurangi">−</button>
      <input type="number" min="0" inputmode="numeric" value="${qty}" data-qty="${p.id}" aria-label="Jumlah">
      <button data-id="${p.id}" data-d="1" aria-label="Tambah">+</button></div></div>`).join('')
    : '<div class="empty">Belum ada barang dipilih.</div>';
  renderTotals();
  if (products.length) saveCart();
}
$('cartList').onclick = e => { const b = e.target.closest('[data-d]'); if (b) setQty(b.dataset.id, cart.get(b.dataset.id) + Number(b.dataset.d)); };
$('cartList').onchange = e => { if (e.target.dataset.qty) setQty(e.target.dataset.qty, Math.floor(Number(e.target.value) || 0)); };

function renderTotals() {
  const { count, subtotal, total } = totals();
  const cash = $('payment').value === 'Tunai';
  $('itemCount').textContent = count;
  $('barCount').textContent = `${count} barang`; $('barTotal').textContent = rp(total);
  updateCartBar(count);
  $('subtotal').textContent = rp(subtotal);
  $('grandTotal').textContent = rp(total);
  $('cashBox').hidden = !cash;
  const paid = Number($('paid').value) || 0, diff = paid - total;
  $('changeLabel').textContent = paid && diff < 0 ? 'Kurang' : 'Kembalian';
  $('change').textContent = rp(paid ? Math.abs(diff) : 0);
  $('change').classList.toggle('low', paid > 0 && diff < 0);
  const nominals = [...new Set([total, ...[5000, 10000, 20000, 50000, 100000].map(n => Math.ceil(total / n) * n)])].slice(0, 4);
  $('quickCash').innerHTML = total ? nominals.map((n, i) => `<button type="button" class="chip" data-cash="${n}">${i ? rp(n) : 'Uang pas'}</button>`).join('') : '';
  $('checkoutBtn').disabled = saving || !count || (cash && paid < total);
}
$('quickCash').onclick = e => { const b = e.target.closest('[data-cash]'); if (b) { $('paid').value = b.dataset.cash; renderTotals(); } };
['discount', 'paid'].forEach(id => $(id).addEventListener('input', renderTotals));
$('discount').addEventListener('input', () => { clientRef = null; });
$('payment').onchange = renderTotals;

// Di HP keranjang ada di bawah daftar barang; bilah ini membawa kasir ke sana.
let cartVisible = false;
function updateCartBar(count = totals().count) {
  $('cartBar').hidden = !count || cartVisible;
  document.body.classList.toggle('has-cartbar', !!count);
}
new IntersectionObserver(([entry]) => { cartVisible = entry.isIntersecting; updateCartBar(); }).observe($('checkoutBtn'));
$('cartBar').onclick = () => $('cartPanel').scrollIntoView();

function resetSale() {
  cart.clear(); clientRef = null;
  $('customer').value = ''; $('discount').value = ''; $('paid').value = ''; $('payment').value = 'Tunai';
  renderCart();
}
$('clearCart').onclick = () => { if (!saving && (!cart.size || confirm('Kosongkan keranjang?'))) resetSale(); };

$('checkoutBtn').onclick = async () => {
  if (saving || !cart.size) return;
  const { discount, total } = totals();
  saving = true; renderTotals(); $('checkoutBtn').textContent = 'Menyimpan…';
  clientRef = clientRef || crypto.randomUUID(); saveCart();
  let result;
  try {
    result = await sb.rpc('pos_checkout', {
      p_items: [...cart].map(([id, qty]) => ({ product_id: id, quantity: qty })),
      p_payment_method: $('payment').value, p_client_ref: clientRef,
      p_customer_name: $('customer').value.trim() || null, p_discount: discount,
      p_paid: $('payment').value === 'Tunai' ? Number($('paid').value) : null,
      p_expected_total: total
    });
  } catch (e) { result = { error: e }; }
  saving = false; $('checkoutBtn').textContent = 'Selesaikan Transaksi';
  if (result.error) { toast('Transaksi gagal: ' + result.error.message); await loadProducts(); return; }
  resetSale();
  toast('Transaksi berhasil disimpan.');
  await showReceipt(result.data.id);
  await loadProducts();
};

$('search').addEventListener('input', renderProducts);
// Scanner barcode USB/Bluetooth mengetik kode lalu menekan Enter.
function addByCode(code) {
  const p = products.find(x => x.barcode && x.barcode === code);
  if (!p) return false;
  if (p.stock <= 0) toast(`${p.name} habis.`); else setQty(p.id, (cart.get(p.id) || 0) + 1);
  $('search').value = ''; renderProducts();
  return true;
}
$('search').addEventListener('keydown', e => {
  if (e.key === 'Enter' && $('search').value.trim() && !addByCode($('search').value.trim())) toast('Barcode tidak terdaftar.');
});
$('refreshBtn').onclick = loadProducts;
$('logoutBtn').onclick = async () => {
  try { localStorage.removeItem(CART_KEY); } catch (_) {}
  await sb.auth.signOut(); location.replace('admin.html');
};

// Kamera: hanya ditampilkan di browser yang mendukung.
$('scanBtn').hidden = !('BarcodeDetector' in window);
$('scanBtn').onclick = async () => {
  if (scanActive) return;
  try {
    detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'] });
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    $('video').srcObject = stream; $('scanner').style.display = 'block';
    await $('video').play(); scanActive = true; scanLoop();
  } catch (e) { stopScan(); toast('Kamera tidak bisa dibuka: ' + e.message); }
};
async function scanLoop() {
  if (!scanActive) return;
  try {
    const codes = await detector.detect($('video'));
    if (codes.length) { if (!addByCode(codes[0].rawValue)) toast('Barcode tidak terdaftar: ' + codes[0].rawValue); return stopScan(); }
  } catch (_) {}
  requestAnimationFrame(scanLoop);
}
function stopScan() {
  scanActive = false; stream?.getTracks().forEach(t => t.stop()); stream = null;
  $('scanner').style.display = 'none';
}
$('stopScan').onclick = stopScan;

addEventListener('offline', () => toast('Koneksi internet terputus. Transaksi belum bisa disimpan.'));
renderCart();
init();
