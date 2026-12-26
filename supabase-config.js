// Konfigurasi client publik NBS KIOS. Jangan pernah memasukkan service_role key di sini.
window.NBS_SUPABASE_URL = 'https://GANTI-PROJECT.supabase.co';
window.NBS_SUPABASE_KEY = 'GANTI_PUBLISHABLE_KEY';
window.createNbsClient = () => {
  if (!window.supabase?.createClient) throw new Error('Library Supabase belum dimuat.');
  return window.supabase.createClient(window.NBS_SUPABASE_URL, window.NBS_SUPABASE_KEY);
};
