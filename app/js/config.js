/* =====================================================================
   config.js — where the live app finds your Supabase project.

   Ali decided (2026-12-15) to publish these two values with the site, so
   anyone (you on a new phone, or a friend) can just open the site and
   sign in, with no setup step. That's safe for THESE two values:
     - the Project URL is just an address
     - the PUBLISHABLE key is made to be public: on its own it can't read
       anything. The privacy rules (Row Level Security, see
       context\supabase-setup.sql) only let a signed-in person see their
       OWN planner.

   TO FILL IN (Ali does this; Claude never writes the key anywhere):
     Supabase › Project Settings › API Keys, then paste between the quotes:
       SUPABASE_URL = the Project URL, like "https://rhkohgjjltfkvanajuni.supabase.co"
       SUPABASE_KEY = the PUBLISHABLE key, starting "sb_publishable_Of3wNhx1ZRQyiQUb-k91BA_iXdXwWAM"

   NEVER the secret key (starts "sb_secret_") or the old "service_role"
   key: those skip every privacy rule. The app refuses to use one.

   Left empty, the login screen asks for the two values instead (and
   keeps them in that browser only).
   ===================================================================== */
export const SUPABASE_URL = "https://rhkohgjjltfkvanajuni.supabase.co";
export const SUPABASE_KEY = "sb_publishable_Of3wNhx1ZRQyiQUb-k91BA_iXdXwWAM";
