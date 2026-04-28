import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { getUserFromRequest, getSupabaseClient } from '../_shared/supabase.ts'
import { verifyPaymentSignature, fetchPaymentDetails } from '../_shared/razorpay.ts'
import { createNotification } from '../_shared/notifications.ts'

interface VerifyPaymentRequest {
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
  transaction_id?: string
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

    const body: VerifyPaymentRequest = await req.json()
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, transaction_id } = body

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return new Response(
        JSON.stringify({ error: 'Missing required payment details' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Verify signature
    const isValid = await verifyPaymentSignature(
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      RAZORPAY_KEY_SECRET
    )

    if (!isValid) {
      // Log potential fraud
      await supabase.from('fraud_flags').insert({
        user_id: user.id,
        flag_type: 'invalid_payment_signature',
        severity: 'high',
        description: `Invalid payment signature for order ${razorpay_order_id}`,
      })

      return new Response(
        JSON.stringify({ error: 'Invalid payment signature' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Fetch payment details from Razorpay
    const paymentDetails = await fetchPaymentDetails(
      razorpay_payment_id,
      RAZORPAY_KEY_ID,
      RAZORPAY_KEY_SECRET
    )

    // Find transaction
    const { data: transaction, error: txnError } = await supabase
      .from('transactions')
      .select('*')
      .eq('razorpay_order_id', razorpay_order_id)
      .eq('user_id', user.id)
      .single()

    if (txnError || !transaction) {
      return new Response(
        JSON.stringify({ error: 'Transaction not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check if already verified
    if (transaction.razorpay_payment_id) {
      return new Response(
        JSON.stringify({ error: 'Payment already verified' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const amount = transaction.amount

    // Get user wallet
    const { data: wallet, error: walletError } = await supabase
      .from('wallets')
      .select('*')
      .eq('user_id', user.id)
      .single()

    if (walletError || !wallet) {
      return new Response(
        JSON.stringify({ error: 'Wallet not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const balanceBefore = wallet.balance
    const balanceAfter = balanceBefore + amount

    // Update wallet balance
    await supabase
      .from('wallets')
      .update({ balance: balanceAfter })
      .eq('user_id', user.id)

    // Update transaction
    const { data: updatedTransaction } = await supabase
      .from('transactions')
      .update({
        razorpay_payment_id: razorpay_payment_id,
        razorpay_signature: razorpay_signature,
        balance_before: balanceBefore,
        balance_after: balanceAfter,
        metadata: {
          ...transaction.metadata,
          payment_details: paymentDetails,
          verified_at: new Date().toISOString(),
        },
      })
      .eq('id', transaction.id)
      .select()
      .single()

    // Notify user
    await createNotification(supabase, {
      user_id: user.id,
      title: 'Payment Successful',
      message: `₹${amount} has been added to your wallet. New balance: ₹${balanceAfter}`,
      type: 'payment_received',
      data: { amount, new_balance: balanceAfter },
    })

    // Log action
    await supabase.from('admin_logs').insert({
      admin_id: user.id,
      action: 'payment_verified',
      target_type: 'transaction',
      target_id: transaction.id,
      data: { 
        amount, 
        payment_id: razorpay_payment_id,
        balance_before: balanceBefore,
        balance_after: balanceAfter,
      },
    })

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          transaction: updatedTransaction,
          wallet_balance: balanceAfter,
          amount_added: amount,
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error: any) {
    console.error('Verify payment error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error?.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
