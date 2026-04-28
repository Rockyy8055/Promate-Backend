import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { getUserFromRequest, getSupabaseClient } from '../_shared/supabase.ts'
import { createRazorpayOrder } from '../_shared/razorpay.ts'

interface RechargeRequest {
  amount: number
}

serve(async (req: Request) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse

  try {
    if (req.method !== 'POST') {
      return new Response(
        JSON.stringify({ error: 'Method not allowed' }),
        { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const RAZORPAY_KEY_ID = Deno.env.get('RAZORPAY_KEY_ID')!
    const RAZORPAY_KEY_SECRET = Deno.env.get('RAZORPAY_KEY_SECRET')!

    const { user, error: authError } = await getUserFromRequest(req, {
      SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY,
      SUPABASE_ANON_KEY: '',
      RAZORPAY_KEY_ID,
      RAZORPAY_KEY_SECRET,
    })

    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized', message: authError }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabase = getSupabaseClient(
      { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY: '', RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET },
      true
    )

    const body: RechargeRequest = await req.json()
    const { amount } = body

    // Validate amount
    if (!amount || amount < 100) {
      return new Response(
        JSON.stringify({ error: 'Minimum recharge amount is ₹100' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (amount > 10000) {
      return new Response(
        JSON.stringify({ error: 'Maximum recharge amount is ₹10,000' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check user is not blocked
    const { data: userData } = await supabase
      .from('users')
      .select('is_blocked')
      .eq('id', user.id)
      .single()

    if (userData?.is_blocked) {
      return new Response(
        JSON.stringify({ error: 'Account is blocked' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get current wallet balance
    const { data: wallet } = await supabase
      .from('wallets')
      .select('balance')
      .eq('user_id', user.id)
      .single()

    // Create Razorpay order
    const receiptId = `recharge_${Date.now()}_${user.id.substring(0, 8)}`
    const order = await createRazorpayOrder(
      amount,
      'INR',
      receiptId,
      RAZORPAY_KEY_ID,
      RAZORPAY_KEY_SECRET,
      { user_id: user.id, purpose: 'wallet_recharge' }
    )

    // Create pending transaction
    const { data: transaction } = await supabase
      .from('transactions')
      .insert({
        user_id: user.id,
        amount,
        type: 'credit',
        source: 'payment',
        razorpay_order_id: order.id,
        description: 'Wallet recharge',
        metadata: {
          purpose: 'wallet_recharge',
          current_balance: wallet?.balance || 0,
        },
      })
      .select()
      .single()

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          order_id: order.id,
          amount: order.amount,
          currency: order.currency,
          key_id: RAZORPAY_KEY_ID,
          transaction_id: transaction?.id,
          current_balance: wallet?.balance || 0,
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error: any) {
    console.error('Wallet recharge error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error?.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
