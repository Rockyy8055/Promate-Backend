import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { getUserFromRequest, getSupabaseClient, isAdmin } from '../_shared/supabase.ts'

serve(async (req: Request) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse

  try {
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

    // Get user counts
    const { count: totalUsers } = await supabase
      .from('users')
      .select('*', { count: 'exact', head: true })

    const { count: totalRunners } = await supabase
      .from('users')
      .select('*', { count: 'exact', head: true })
      .eq('role', 'runner')

    const { count: blockedUsers } = await supabase
      .from('users')
      .select('*', { count: 'exact', head: true })
      .eq('is_blocked', true)

    // Get task counts
    const { count: totalTasks } = await supabase
      .from('tasks')
      .select('*', { count: 'exact', head: true })

    const { count: postedTasks } = await supabase
      .from('tasks')
      .select('*', { count: 'exact', head: true })
      .eq('status', 'posted')

    const { count: inProgressTasks } = await supabase
      .from('tasks')
      .select('*', { count: 'exact', head: true })
      .eq('status', 'in_progress')

    const { count: completedTasks } = await supabase
      .from('tasks')
      .select('*', { count: 'exact', head: true })
      .eq('status', 'completed')

    const { count: cancelledTasks } = await supabase
      .from('tasks')
      .select('*', { count: 'exact', head: true })
      .eq('status', 'cancelled')

    const { count: flaggedTasks } = await supabase
      .from('tasks')
      .select('*', { count: 'exact', head: true })
      .eq('is_flagged', true)

    // Get transaction totals
    const { data: transactionStats } = await supabase
      .from('transactions')
      .select('type, source, amount')
      .gte('created_at', new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()) // Last 30 days

    let totalRevenue = 0
    let totalPayouts = 0
    let totalDeposits = 0

    ;(transactionStats || []).forEach((t: any) => {
      if (t.type === 'credit') {
        if (t.source === 'payment') totalDeposits += t.amount
      } else {
        if (t.source === 'task') totalPayouts += t.amount
      }
    })

    // Get platform fee revenue
    const { data: completedTasksData } = await supabase
      .from('tasks')
      .select('platform_fee')
      .eq('status', 'completed')
      .gte('completed_at', new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString())

    totalRevenue = (completedTasksData || []).reduce((sum: number, t: any) => sum + (t.platform_fee || 0), 0)

    // Get pending fraud flags
    const { count: pendingFlags } = await supabase
      .from('fraud_flags')
      .select('*', { count: 'exact', head: true })
      .eq('is_resolved', false)

    // Get pending withdrawals
    const { count: pendingWithdrawals } = await supabase
      .from('transactions')
      .select('*', { count: 'exact', head: true })
      .eq('source', 'withdrawal')
      .eq('type', 'debit')
      .is('metadata->status', '"pending"')

    // Recent activity (last 10)
    const { data: recentTasks } = await supabase
      .from('tasks')
      .select('id, title, status, created_at')
      .order('created_at', { ascending: false })
      .limit(10)

    const { data: recentTransactions } = await supabase
      .from('transactions')
      .select('id, amount, type, source, created_at, user:users (phone, profiles (name))')
      .order('created_at', { ascending: false })
      .limit(10)

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          users: {
            total: totalUsers,
            runners: totalRunners,
            blocked: blockedUsers,
          },
          tasks: {
            total: totalTasks,
            posted: postedTasks,
            in_progress: inProgressTasks,
            completed: completedTasks,
            cancelled: cancelledTasks,
            flagged: flaggedTasks,
          },
          revenue: {
            platform_fees: totalRevenue,
            total_deposits: totalDeposits,
            total_payouts: totalPayouts,
          },
          flags: {
            pending_fraud: pendingFlags,
            pending_withdrawals: pendingWithdrawals,
          },
          recent_activity: {
            tasks: recentTasks,
            transactions: recentTransactions,
          },
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error: any) {
    console.error('Admin dashboard error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error?.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
