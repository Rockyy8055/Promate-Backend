import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { getUserFromRequest, getSupabaseClient } from '../_shared/supabase.ts'
import { createNotification } from '../_shared/notifications.ts'

interface WithdrawRequest {
  amount: number
  bank_account?: string
  upi_id?: string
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

    const { user, error: authError } = await getUserFromRequest(req, {
      SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY,
      SUPABASE_ANON_KEY: '',
      RAZORPAY_KEY_ID: '',
      RAZORPAY_KEY_SECRET: '',
    })

    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized', message: authError }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabase = getSupabaseClient(
      { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY: '', RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '' },
      true
    )

    const body: WithdrawRequest = await req.json()
    const { amount, bank_account, upi_id } = body

    // Validate amount
    if (!amount || amount < 100) {
      return new Response(
        JSON.stringify({ error: 'Minimum withdrawal amount is ₹100' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (amount > 10000) {
      return new Response(
        JSON.stringify({ error: 'Maximum withdrawal amount is ₹10,000 per transaction' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Verify user is runner
    const { data: userData } = await supabase
      .from('users')
      .select('role, is_blocked')
      .eq('id', user.id)
      .single()

    if (!userData || userData.role !== 'runner') {
      return new Response(
        JSON.stringify({ error: 'Only runners can withdraw from wallet' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (userData.is_blocked) {
      return new Response(
        JSON.stringify({ error: 'Account is blocked' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get wallet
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

    // Check minimum balance requirement
    const minBalanceRequired = 300
    const availableBalance = wallet.balance - wallet.locked_balance

    if (availableBalance < amount + minBalanceRequired) {
      return new Response(
        JSON.stringify({ 
          error: 'Insufficient balance', 
          message: `You need to maintain minimum ₹${minBalanceRequired} in your wallet. Available for withdrawal: ₹${Math.max(0, availableBalance - minBalanceRequired)}` 
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Validate withdrawal method
    if (!bank_account && !upi_id) {
      return new Response(
        JSON.stringify({ error: 'Bank account or UPI ID is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const balanceBefore = wallet.balance
    const balanceAfter = balanceBefore - amount

    // Update wallet
    await supabase
      .from('wallets')
      .update({
        balance: balanceAfter,
        total_withdrawn: wallet.total_withdrawn + amount,
      })
      .eq('user_id', user.id)

    // Create transaction
    const { data: transaction } = await supabase
      .from('transactions')
      .insert({
        user_id: user.id,
        amount,
        type: 'debit',
        source: 'withdrawal',
        description: 'Wallet withdrawal',
        balance_before: balanceBefore,
        balance_after: balanceAfter,
        metadata: {
          bank_account: bank_account ? `****${bank_account.slice(-4)}` : null,
          upi_id: upi_id || null,
          status: 'pending', // Will be processed by admin/payout system
        },
      })
      .select()
      .single()

    // Notify user
    await createNotification(supabase, {
      user_id: user.id,
      title: 'Withdrawal Request Submitted',
      message: `Your withdrawal request for ₹${amount} has been submitted and will be processed within 24-48 hours.`,
      type: 'wallet_updated',
      data: { amount, transaction_id: transaction?.id },
    })

    // Log action
    await supabase.from('admin_logs').insert({
      admin_id: user.id,
      action: 'withdrawal_requested',
      target_type: 'transaction',
      target_id: transaction?.id,
      data: { amount, method: upi_id ? 'upi' : 'bank', balance_after },
    })

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          transaction,
          new_balance: balanceAfter,
          message: 'Withdrawal request submitted successfully. It will be processed within 24-48 hours.',
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error: any) {
    console.error('Wallet withdraw error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error?.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
