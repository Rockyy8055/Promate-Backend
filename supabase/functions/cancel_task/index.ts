import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { getUserFromRequest, getSupabaseClient } from '../_shared/supabase.ts'
import { createNotification, notifyTaskStatus } from '../_shared/notifications.ts'

interface CancelTaskRequest {
  task_id: string
  reason?: string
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

    const body: CancelTaskRequest = await req.json()
    const { task_id, reason } = body

    if (!task_id) {
      return new Response(
        JSON.stringify({ error: 'Task ID is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get task
    const { data: task, error: taskError } = await supabase
      .from('tasks')
      .select('*')
      .eq('id', task_id)
      .single()

    if (taskError || !task) {
      return new Response(
        JSON.stringify({ error: 'Task not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check authorization (task owner or runner can cancel)
    const isOwner = task.user_id === user.id
    const isRunner = task.runner_id === user.id

    if (!isOwner && !isRunner) {
      return new Response(
        JSON.stringify({ error: 'Only task owner or assigned runner can cancel' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check if task can be cancelled
    if (task.status === 'completed' || task.status === 'cancelled') {
      return new Response(
        JSON.stringify({ error: 'Task cannot be cancelled in current status' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Calculate penalty for runner cancelling in progress
    let penalty = 0
    if (isRunner && task.status === 'in_progress') {
      penalty = 50 // ₹50 penalty for cancelling mid-task
    }

    // Update task
    const { data: updatedTask, error: updateError } = await supabase
      .from('tasks')
      .update({
        status: 'cancelled',
        cancelled_at: new Date().toISOString(),
        cancelled_by: user.id,
        cancellation_reason: reason || 'No reason provided',
      })
      .eq('id', task_id)
      .select()
      .single()

    if (updateError) {
      return new Response(
        JSON.stringify({ error: 'Failed to cancel task', message: updateError.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Handle wallet adjustments
    if (task.runner_id) {
      const { data: runnerWallet } = await supabase
        .from('wallets')
        .select('*')
        .eq('user_id', task.runner_id)
        .single()

      if (runnerWallet) {
        // Release locked balance
        const newBalance = runnerWallet.balance + runnerWallet.locked_balance - penalty
        const newLocked = 0

        await supabase
          .from('wallets')
          .update({
            balance: Math.max(0, newBalance),
            locked_balance: newLocked,
          })
          .eq('user_id', task.runner_id)

        // Create penalty transaction if applicable
        if (penalty > 0) {
          await supabase.from('transactions').insert({
            user_id: task.runner_id,
            task_id: task_id,
            amount: penalty,
            type: 'debit',
            source: 'penalty',
            description: 'Penalty for cancelling task in progress',
            balance_before: runnerWallet.balance + runnerWallet.locked_balance,
            balance_after: Math.max(0, newBalance),
          })

          // Flag for potential fraud pattern
          await supabase.from('fraud_flags').insert({
            user_id: task.runner_id,
            task_id: task_id,
            flag_type: 'task_cancellation',
            severity: 'low',
            description: `Runner cancelled task during progress. Penalty: ₹${penalty}`,
          })
        }
      }
    }

    // Notify relevant parties
    if (isOwner && task.runner_id) {
      await notifyTaskStatus(supabase, task.runner_id, task_id, 'cancelled', { cancelled_by: 'owner' })
    } else if (isRunner) {
      await notifyTaskStatus(supabase, task.user_id, task_id, 'cancelled', { cancelled_by: 'runner' })
    }

    // Log action
    await supabase.from('admin_logs').insert({
      admin_id: user.id,
      action: 'task_cancelled',
      target_type: 'task',
      target_id: task_id,
      data: { reason, penalty, cancelled_by: isOwner ? 'owner' : 'runner' },
    })

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          task: updatedTask,
          penalty_applied: penalty,
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error: any) {
    console.error('Cancel task error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error?.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
