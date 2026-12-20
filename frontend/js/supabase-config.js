/* Public browser configuration. Populate from Supabase Project Settings > API. */
window.EDUFORGE_SUPABASE_URL = window.EDUFORGE_SUPABASE_URL || '';
window.EDUFORGE_SUPABASE_PUBLISHABLE_KEY = window.EDUFORGE_SUPABASE_PUBLISHABLE_KEY || '';
/* Production deployments should replace this exact allowlist with the FastAPI origin. */
window.EDUFORGE_TRUSTED_API_ORIGINS = window.EDUFORGE_TRUSTED_API_ORIGINS || [
  'http://127.0.0.1:8000',
];
