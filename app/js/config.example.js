/* =====================================================================
   config.example.js — OPTIONAL. You don't need this file at all if you
   connect from Settings › Sync (that's the easiest way, and keeps the
   details out of the code entirely).

   If you'd rather have your computer connect automatically:
     1. Copy this file to config.js (same folder).
     2. Fill in the two values from Supabase › Project Settings › API Keys.
   config.js is listed in .gitignore, so it won't be uploaded to GitHub.

   ONLY the publishable key (starts "sb_publishable_", or the older
   "anon public" key). NEVER the secret / service_role key: it ignores
   all the privacy rules. The app refuses a secret key if you paste one.
   ===================================================================== */
export const SUPABASE_URL = "";   // e.g. "https://abcd1234.supabase.co"
export const SUPABASE_KEY = "";   // e.g. "sb_publishable_..."
