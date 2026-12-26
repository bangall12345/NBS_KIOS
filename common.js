// Fungsi bersama halaman Kasir dan Admin.
// Logout otomatis bila perangkat tidak dipakai selama 2 jam.
const IDLE_MS = 2 * 60 * 60 * 1000, ACT_KEY = 'nbs_aktif';
const idle = () => { try { const t = Number(localStorage.getItem(ACT_KEY)); return t > 0 && Date.now() - t > IDLE_MS; } catch (_) { return false; } };
const touch = () => { try { localStorage.setItem(ACT_KEY, Date.now()); } catch (_) {} };
if (idle()) { try { localStorage.removeItem(`sb-${new URL(window.NBS_SUPABASE_URL).hostname.split('.')[0]}-auth-token`); } catch (_) {} }
touch();
const sb = createNbsClient();
const $ = id => document.getElementById(id);
const rp = n => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(n) || 0);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const waktu = s => new Date(s).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3500);
}

let storeInfo = { store_name: 'NBS KIOS', address: '', phone: '', footer: 'Terima kasih telah berbelanja.' };
async function loadStoreInfo() {
  const { data } = await sb.from('pos_settings').select('*').eq('id', 1).maybeSingle();
  if (data) storeInfo = data;
}

// Struk dibuat dari data yang tersimpan di server, sehingga cetak ulang selalu sama.
async function showReceipt(saleId) {
  const [{ data: sale, error }, { data: items, error: itemError }] = await Promise.all([
    sb.from('pos_sales').select('*').eq('id', saleId).single(),
    sb.from('pos_sale_items').select('*').eq('sale_id', saleId).order('product_name')
  ]);
  if (error || itemError) return toast('Struk gagal dimuat: ' + (error || itemError).message);
  const line = (a, b, strong) => `<div class="rline${strong ? ' strong' : ''}"><span>${a}</span><span>${b}</span></div>`;
  $('receiptBody').innerHTML = `
    <h2>${esc(storeInfo.store_name)}</h2>
    <p class="rcenter">${[storeInfo.address, storeInfo.phone].filter(Boolean).map(esc).join('<br>')}</p>
    ${sale.voided_at ? '<p class="rcenter strong">*** DIBATALKAN ***</p>' : ''}
    <p>No: #${esc(sale.sale_number)}<br>${waktu(sale.created_at)}${sale.customer_name ? '<br>Pelanggan: ' + esc(sale.customer_name) : ''}</p>
    <hr>
    ${items.map(i => `<div class="ritem">${esc(i.product_name)}${line(`${i.quantity} × ${rp(i.unit_price)}`, rp(i.line_total))}</div>`).join('')}
    <hr>
    ${Number(sale.discount) ? line('Subtotal', rp(Number(sale.total) + Number(sale.discount))) + line('Diskon', '−' + rp(sale.discount)) : ''}
    ${line('TOTAL', rp(sale.total), true)}
    ${line(esc(sale.payment_method), rp(sale.paid ?? sale.total))}
    ${sale.payment_method === 'Tunai' ? line('Kembalian', rp(sale.change_due)) : ''}
    <p class="rcenter">${esc(storeInfo.footer || '')}</p>`;
  $('receipt').classList.add('open');
}
if ($('receipt')) {
  $('closeReceipt').onclick = () => $('receipt').classList.remove('open');
  $('printReceipt').onclick = () => window.print();
}
// Label kolom untuk tampilan kartu di HP.
document.querySelectorAll('tbody').forEach(body => {
  const heads = [...body.closest('table').querySelectorAll('th')].map(th => th.textContent);
  new MutationObserver(() => body.querySelectorAll('tr').forEach(tr => [...tr.children].forEach((td, i) => {
    if (!td.colSpan || td.colSpan === 1) td.dataset.label = heads[i];
  }))).observe(body, { childList: true });
});
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('service-worker.js').catch(() => {}));

async function checkIdle() {
  if (!idle()) return touch();
  const { data } = await sb.auth.getSession();
  if (!data.session) return touch();
  await sb.auth.signOut({ scope: 'local' });
  location.replace('admin.html');
}
// Periksa dulu sebelum mencatat aktivitas, agar jeda panjang tetap terdeteksi.
['pointerdown', 'keydown'].forEach(e => addEventListener(e, checkIdle, true));
document.addEventListener('visibilitychange', () => { if (!document.hidden && idle()) checkIdle(); });
setInterval(() => { if (idle()) checkIdle(); }, 60000);
