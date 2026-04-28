import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { getUserFromRequest, getSupabaseClient, isAdmin } from '../_shared/supabase.ts'
import { createNotification } from '../_shared/notifications.ts'

interface WalletAdjustRequest {
  user_id: string
  amount: number
  type: 'credit' | 'debit'
  reason: string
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
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const adminCheck = await isAdmin(user.id, { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY: '', RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '' })
    if (!adminCheck) {
      return new Response(
        JSON.stringify({ error: 'Admin access required' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabase = getSupabaseClient(
      { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY: '', RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '' },
      true
    )

    const body: WalletAdjustRequest = await req.json()
    const { user_id, amount, type, reason } = body

    // Validate
    if (!user_id || !amount || !type || !reason) {
      return new Response(
        JSON.stringify({ error: 'All fields are required: user_id, amount, type, reason' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (amount <= 0) {
      return new Response(
        JSON.stringify({ error: 'Amount must be positive' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (amount > 50000) {
      return new Response(
        JSON.stringify({ error: 'Maximum adjustment amount is ₹50,000' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get wallet
    const { data: wallet, error: walletError } = await supabase
      .from('wallets')
      .select('*')
      .eq('user_id', user_id)
      .single()

    if (walletError || !wallet) {
      return new Response(
        JSON.stringify({ error: 'Wallet not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const balanceBefore = wallet.balance
    let balanceAfter: number

    if (type === 'credit') {
      balanceAfter = balanceBefore + amount
    } else {
      if (balanceBefore < amount) {
        return new Response(
          JSON.stringify({ error: 'Insufficient balance for debit', message: `Current balance: ₹${balanceBefore}` }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
      balanceAfter = balanceBefore - amount
    }

    // Update wallet
    await supabase
      .from('wallets')
      .update({ balance: balanceAfter })
      .eq('user_id', user_id)

    // Create transaction
    const { data: transaction } = await supabase
      .from('transactions')
      .insert({
        user_id,
        amount,
        type,
        source: 'adjustment',
        description: `Admin adjustment: ${reason}`,
        balance_before: balanceBefore,
        balance_after: balanceAfter,
        metadata: {
          admin_id: user.id,
          reason,
        },
      })
      .select()
      .single()

    // Notify user
    await createNotification(supabase, {
      user_id,
      title: 'Wallet Adjusted',
      message: `Your wallet has been ${type === 'credit' ? 'credited' : 'debited'} with ₹${amount}. Reason: ${reason}`,
      type: 'wallet_updated',
      data: { amount, type, new_balance: balanceAfter },
    })

    // Log admin action
    await supabase.from('admin_logs').insert({
      admin_id: user.id,
      action: 'wallet_adjustment',
      target_type: 'user',
      target_id: user_id,
      data: { amount, type, reason, balance_before: balanceBefore, balance_after: balanceAfter },
    })

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          transaction,
          wallet_balance: balanceAfter,
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error: any) {
    console.error('Admin wallet adjust error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error?.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
