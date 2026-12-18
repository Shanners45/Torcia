import { cookies } from 'next/headers'
import { createServerSupabaseClient } from './server'
import { supabaseAdmin } from './admin'
import { ACTIVE_STORE_COOKIE, UUID_RE } from '@/lib/stores'

export type MerchantRole = 'owner' | 'admin' | 'sub_admin' | 'order_manager'

export type MerchantSession = {
  user: { id: string; email?: string | null }
  merchantId: string
  role: MerchantRole
}

export type StoreAccess = { merchantId: string; role: MerchantRole }

/** Every store this login can open: the ones it owns first (oldest first), then team memberships. */
export async function listStoreAccess(user: { id: string; email?: string | null }): Promise<StoreAccess[]> {
  const memberFilter = user.email ? `user_id.eq.${user.id},email.eq.${user.email}` : `user_id.eq.${user.id}`
  const [{ data: owned }, { data: member }] = await Promise.all([
    supabaseAdmin.from('merchants').select('id').eq('user_id', user.id).order('created_at', { ascending: true }),
    supabaseAdmin.from('team_members').select('merchant_id, role').eq('status', 'active').or(memberFilter),
  ])
  const list: StoreAccess[] = (owned || []).map((m) => ({ merchantId: m.id, role: 'owner' as MerchantRole }))
  for (const t of member || []) {
    if (!list.some((s) => s.merchantId === t.merchant_id)) list.push({ merchantId: t.merchant_id, role: t.role as MerchantRole })
  }
  return list
}

/**
 * Resolves the logged-in user's store and role (owner, or an active team member).
 * Pass merchantId to require membership of that specific store. Without it, the store picked in the
 * store switcher (cookie) is used when this login still has access to it, otherwise the first one.
 */
export async function getMerchantSession(merchantId?: string): Promise<MerchantSession | null> {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  // Accounts with two-factor on must have finished the code step before touching store data.
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') return null

  const stores = await listStoreAccess(user)
  if (stores.length === 0) return null

  if (merchantId) {
    const hit = stores.find((s) => s.merchantId === merchantId)
    return hit ? { user, merchantId: hit.merchantId, role: hit.role } : null
  }

  let preferred: string | undefined
  try {
    const v = (await cookies()).get(ACTIVE_STORE_COOKIE)?.value
    if (v && UUID_RE.test(v)) preferred = v
  } catch { /* outside a request (cron, jobs): no cookie */ }
  const pick = stores.find((s) => s.merchantId === preferred) || stores[0]
  return { user, merchantId: pick.merchantId, role: pick.role }
}

/** Back-compat: returns the user if they belong to the merchant, else null. */
export async function requireMerchantMember(merchantId: string) {
  if (!merchantId) return null
  const session = await getMerchantSession(merchantId)
  return session?.user ?? null
}

export const isAdminRole = (role: MerchantRole) => role === 'owner' || role === 'admin' || role === 'sub_admin'
