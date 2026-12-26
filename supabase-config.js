// Konfigurasi client publik NBS KIOS. Jangan pernah memasukkan service_role key di sini.
window.NBS_SUPABASE_URL = 'https://bopjwildqosplraxzpqz.supabase.co';
window.NBS_SUPABASE_KEY = 'sb_publishable_DXnkosMz9WhV5D4KDLvPbA_Nkpeg_ZX';
window.createNbsClient = () => {
  if (!window.supabase?.createClient) throw new Error('Library Supabase belum dimuat.');
  return window.supabase.createClient(window.NBS_SUPABASE_URL, window.NBS_SUPABASE_KEY);
};
