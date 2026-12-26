const sb = createNbsClient(), $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const say = (id, s) => $(id).textContent = s;
async function boot(){
  const {data:{session}} = await sb.auth.getSession();
  if(!session){ $('login').hidden=false; $('dashboard').hidden=true; $('logout').hidden=true; return; }
  const {data:allowed,error} = await sb.rpc('nbs_is_platform_admin');
  if(error || allowed !== true){ await sb.auth.signOut(); $('login').hidden=false; say('loginMessage','Akses ditolak. Akun ini bukan Admin Utama.'); return; }
  $('login').hidden=true; $('dashboard').hidden=false; $('logout').hidden=false; await load();
}
async function load(){
  say('message','Memuat data platform…');
  const {data,error}=await sb.rpc('nbs_platform_overview');
  if(error){say('message','Backend belum siap: '+error.message+'. Jalankan sql/multi-penjual-admin-utama.sql setelah meninjau migrasi.');return;}
  $('storeCount').textContent=data.store_count; $('activeCount').textContent=data.active_count; $('suspendedCount').textContent=data.suspended_count; $('sellerCount').textContent=data.seller_count;
  $('stores').innerHTML=(data.stores||[]).map(s=>`<tr><td><b>${esc(s.name)}</b><br><small>${esc(s.slug)}</small></td><td>${esc(s.owner_email||'-')}</td><td>${esc(s.status)}</td><td>${new Date(s.created_at).toLocaleDateString('id-ID')}</td><td><button class="btn ${s.status==='active'?'danger':'primary'}" data-id="${esc(s.id)}" data-status="${s.status==='active'?'suspended':'active'}">${s.status==='active'?'Nonaktifkan':'Aktifkan'}</button></td></tr>`).join('')||'<tr><td colspan="5">Belum ada toko.</td></tr>';
  say('message','Data berhasil diperbarui.');
}
$('loginForm').onsubmit=async e=>{e.preventDefault();const {error}=await sb.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});if(error){say('loginMessage',error.message);return;}await boot();};
$('stores').onclick=async e=>{const b=e.target.closest('button[data-id]');if(!b)return;if(!confirm(`Ubah status toko ini menjadi ${b.dataset.status}?`))return;b.disabled=true;const {error}=await sb.rpc('nbs_set_store_status',{p_store_id:b.dataset.id,p_status:b.dataset.status});if(error)say('message',error.message);else await load();b.disabled=false;};
$('refresh').onclick=load;$('logout').onclick=async()=>{await sb.auth.signOut();location.reload();};boot();
