// tsx does not load .env files the way `next dev` does, so the workers would
// crash on import (lib/supabase/admin throws without SUPABASE_SERVICE_ROLE_KEY).
// Import this first. Existing process env (e.g. Railway variables) always wins.
import fs from 'node:fs'
import path from 'node:path'

for (const file of ['.env.local', '.env']) {
  const full = path.resolve(process.cwd(), file)
  if (fs.existsSync(full)) {
    process.loadEnvFile(full)
  }
}
