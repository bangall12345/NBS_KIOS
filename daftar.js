const sb = createNbsClient();
const $ = id => document.getElementById(id);
const emailKey = 'nbs_signup_email';
const show = step => { ['stepEmail','stepOtp','stepProfile'].forEach(id => $(id).hidden = id !== step); };
const say = (message, bad = false) => { $('message').textContent = message; $('message').style.color = bad ? '#b42318' : 'inherit'; };

const done = message => { show(null); say(message); };

$('emailForm').onsubmit = async e => {
  e.preventDefault(); const email = $('email').value.trim().toLowerCase();
  const button = e.submitter; button.disabled = true; say('Mengirim OTP…');
  try {
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname.replace(/[^/]*$/, 'admin.html') } });
    if (error) throw error;
    sessionStorage.setItem(emailKey, email); show('stepOtp'); say('Kode verifikasi dikirim. Periksa kotak masuk atau folder spam.'); $('otp').focus();
  } catch (err) { say(err.message || 'OTP gagal dikirim.', true); }
  finally { button.disabled = false; }
};

$('otpForm').onsubmit = async e => {
  e.preventDefault(); const email = sessionStorage.getItem(emailKey); if (!email) return say('Email pendaftaran tidak ditemukan. Ulangi dari awal.', true);
  const button = e.submitter; button.disabled = true; say('Memverifikasi kode…');
  try {
    const { error } = await sb.auth.verifyOtp({ email, token: $('otp').value.trim(), type: 'email' });
    if (error) throw error;
    show('stepProfile'); say('Email berhasil diverifikasi. Lengkapi profil dan nama toko.'); $('nickname').focus();
  } catch (err) { say(err.message || 'Kode OTP tidak valid atau sudah kedaluwarsa.', true); }
  finally { button.disabled = false; }
};

$('profileForm').onsubmit = async e => {
  e.preventDefault(); const button = e.submitter; button.disabled = true; say('Membuat ruang toko…');
  try {
    const { data: sessionData, error: sessionError } = await sb.auth.getSession();
    if (sessionError || !sessionData.session) throw sessionError || new Error('Sesi verifikasi tidak ditemukan. Silakan daftar ulang.');
    const { error: passError } = await sb.auth.updateUser({ password: $('newPassword').value });
    if (passError && passError.code !== 'same_password') throw passError;
    const nickname = $('nickname').value.trim(), storeName = $('storeName').value.trim();
    const { error } = await sb.rpc('pos_create_store_for_current_user', { p_nickname: nickname, p_store_name: storeName });
    if (error) throw new Error(error.message + ' — pastikan migrasi multi-penjual NBS KIOS sudah dipasang di Supabase.');
    sessionStorage.removeItem(emailKey);
    done('Akun dan toko berhasil dibuat. Dashboard penjual sedang disiapkan.');
  } catch (err) { say(err.message || 'Pembuatan toko gagal.', true); }
  finally { button.disabled = false; }
};

(async () => {
  const { data } = await sb.auth.getSession();
  if (data.session) {
    const { data: membership } = await sb.from('nbs_store_members').select('store_id').eq('user_id', data.session.user.id).limit(1).maybeSingle();
    if (membership?.store_id) done('Toko Anda sudah terdaftar. Dashboard penjual sedang disiapkan.');
  }
})();
