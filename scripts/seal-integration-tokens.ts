// One-off / repeatable maintenance: encrypt any channel access token still stored as plain text.
// Usage: npx tsx scripts/seal-integration-tokens.ts
import '../workers/load-env'
import { supabaseAdmin } from '../lib/supabase/admin'
import { isSealed, sealSecret } from '../lib/secrets'

async function main() {
  const { data, error } = await supabaseAdmin.from('integrations').select('id, access_token').not('access_token', 'is', null)
  if (error) throw new Error(error.message)
  let sealed = 0
  for (const row of data || []) {
    if (isSealed(row.access_token)) continue
    const { error: e } = await supabaseAdmin.from('integrations').update({ access_token: sealSecret(row.access_token) }).eq('id', row.id).eq('access_token', row.access_token)
    if (e) console.error(`Failed for ${row.id}: ${e.message}`)
    else sealed++
  }
  console.log(`Sealed ${sealed} of ${data?.length || 0} token(s).`)
}

main().catch((e) => { console.error(e.message); process.exit(1) })
