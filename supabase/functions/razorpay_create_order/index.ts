import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { getUserFromRequest, getSupabaseClient } from '../_shared/supabase.ts'
import { createRazorpayOrder } from '../_shared/razorpay.ts'
import { createNotification } from '../_shared/notifications.ts'

interface CreateOrderRequest {
  amount: number
  purpose: 'wallet_recharge' | 'task_payment'
  task_id?: string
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

    const body: CreateOrderRequest = await req.json()
    const { amount, purpose, task_id } = body

    // Validate amount
    if (!amount || amount < 10) {
      return new Response(
        JSON.stringify({ error: 'Minimum amount is ₹10' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (amount > 50000) {
      return new Response(
        JSON.stringify({ error: 'Maximum amount is ₹50,000' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Generate receipt ID
    const receiptId = `rcpt_${Date.now()}_${user.id.substring(0, 8)}`

    // Create Razorpay order
    const order = await createRazorpayOrder(
      amount,
      'INR',
      receiptId,
      RAZORPAY_KEY_ID,
      RAZORPAY_KEY_SECRET,
      {
        user_id: user.id,
        purpose: purpose,
        task_id: task_id || '',
      }
    )

    // Store transaction record (pending)
    const { data: transaction, error: txnError } = await supabase
      .from('transactions')
      .insert({
        user_id: user.id,
        task_id: task_id || null,
        amount: amount,
        type: 'credit',
        source: 'payment',
        razorpay_order_id: order.id,
        description: purpose === 'wallet_recharge' ? 'Wallet recharge' : 'Task payment',
        metadata: {
          purpose,
          razorpay_order: order,
        },
      })
      .select()
      .single()

    if (txnError) {
      console.error('Transaction insert error:', txnError)
    }

    // Log action
    await supabase.from('admin_logs').insert({
      admin_id: user.id,
      action: 'payment_order_created',
      target_type: 'transaction',
      target_id: transaction?.id,
      data: { amount, purpose, order_id: order.id },
    })

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          order_id: order.id,
          amount: order.amount,
          currency: order.currency,
          receipt: order.receipt,
          key_id: RAZORPAY_KEY_ID,
          transaction_id: transaction?.id,
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error: any) {
    console.error('Create order error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error?.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
