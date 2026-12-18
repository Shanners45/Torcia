import { NextResponse } from 'next/server'
import { getMerchantSession, isAdminRole } from '@/lib/supabase/require-merchant'
import { encrypt } from '@/lib/crypto'
import { supabaseAdmin } from '@/lib/supabase/admin'

export async function POST(request: Request) {
  try {
    const { productId, codes } = await request.json()
    
    if (!productId || !codes || !Array.isArray(codes) || codes.length === 0) {
      return NextResponse.json({ success: false, message: 'Invalid payload' }, { status: 400 })
    }

    const session = await getMerchantSession()
    if (!session) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 })
    if (!isAdminRole(session.role)) return NextResponse.json({ success: false, message: 'Only store admins can add codes' }, { status: 403 })

    // The store picked in the store switcher
    const { data: merchant } = await supabaseAdmin.from('merchants').select('id, store_category, business_types').eq('id', session.merchantId).maybeSingle()

    if (!merchant || (merchant.store_category !== 'digital' && !(merchant.business_types || []).includes('digital'))) {
      return NextResponse.json({ success: false, message: 'Only digital stores can add gift codes' }, { status: 403 })
    }
    if (codes.length > 500) {
      return NextResponse.json({ success: false, message: 'Add at most 500 codes at a time' }, { status: 400 })
    }
    const clean = codes.map((c: unknown) => String(c ?? '').trim()).filter((c: string) => c.length > 0 && c.length <= 200)
    if (clean.length === 0) return NextResponse.json({ success: false, message: 'No valid codes' }, { status: 400 })

    // The product must belong to this store (otherwise codes could be attached to another store's product).
    const { data: product } = await supabaseAdmin.from('products').select('id').eq('id', productId).eq('merchant_id', merchant.id).maybeSingle()
    if (!product) return NextResponse.json({ success: false, message: 'Product not found' }, { status: 404 })

    // Encrypt all codes
    const inserts = clean.map((code: string) => {
      // encrypt() returns "iv:tag:ciphertext", which decrypt() reads back
      return {
        merchant_id: merchant.id,
        product_id: productId,
        encrypted_code: encrypt(code),
        status: 'available'
      }
    });

    // Insert into DB using admin client to bypass RLS if necessary, but actually we can just insert with admin
    const { error } = await supabaseAdmin.from('gift_codes').insert(inserts);

    if (error) throw error;

    return NextResponse.json({ success: true, count: clean.length })
  } catch (err: any) {
    console.error('Add gift codes error:', err)
    return NextResponse.json({ success: false, message: 'Could not add gift codes' }, { status: 500 })
  }
}
