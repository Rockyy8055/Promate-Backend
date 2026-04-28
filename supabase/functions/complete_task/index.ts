import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { getUserFromRequest, getSupabaseClient } from '../_shared/supabase.ts'
import { createNotification, notifyTaskStatus } from '../_shared/notifications.ts'

interface CompleteTaskRequest {
  task_id: string
  otp_code: string
  proof_image_url?: string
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

    const body: CompleteTaskRequest = await req.json()
    const { task_id, otp_code, proof_image_url } = body

    if (!task_id || !otp_code) {
      return new Response(
        JSON.stringify({ error: 'Task ID and OTP are required' }),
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

    // Verify runner
    if (task.runner_id !== user.id) {
      return new Response(
        JSON.stringify({ error: 'Only assigned runner can complete this task' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check status
    if (task.status !== 'in_progress') {
      return new Response(
        JSON.stringify({ error: 'Task must be in progress to complete' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Verify OTP
    if (task.otp_code !== otp_code) {
      // Log failed OTP attempt (potential fraud)
      await supabase.from('fraud_flags').insert({
        user_id: user.id,
        task_id: task_id,
        flag_type: 'invalid_otp',
        severity: 'medium',
        description: `Invalid OTP attempt for task ${task_id}`,
      })

      return new Response(
        JSON.stringify({ error: 'Invalid OTP code' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check OTP expiry (15 minutes)
    const otpGeneratedAt = new Date(task.otp_generated_at)
    const now = new Date()
    const otpAgeMinutes = (now.getTime() - otpGeneratedAt.getTime()) / (1000 * 60)

    if (otpAgeMinutes > 15) {
      return new Response(
        JSON.stringify({ error: 'OTP has expired. Please request a new one.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Update task status
    const { data: updatedTask, error: updateError } = await supabase
      .from('tasks')
      .update({
        status: 'completed',
        completed_at: new Date().toISOString(),
        otp_verified_at: new Date().toISOString(),
        proof_image_url: proof_image_url || null,
        proof_submitted_at: proof_image_url ? new Date().toISOString() : null,
      })
      .eq('id', task_id)
      .select()
      .single()

    if (updateError) {
      return new Response(
        JSON.stringify({ error: 'Failed to complete task', message: updateError.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Process payment to runner
    const runnerPayout = task.runner_payout

    // Get runner's wallet
    const { data: wallet } = await supabase
      .from('wallets')
      .select('*')
      .eq('user_id', user.id)
      .single()

    if (wallet) {
      const newBalance = wallet.balance + runnerPayout + 100 // +100 to release locked balance
      const newLockedBalance = wallet.locked_balance - 100

      // Update wallet
      await supabase
        .from('wallets')
        .update({
          balance: newBalance,
          locked_balance: Math.max(0, newLockedBalance),
          total_earned: wallet.total_earned + runnerPayout,
        })
        .eq('user_id', user.id)

      // Create transaction record
      await supabase.from('transactions').insert({
        user_id: user.id,
        task_id: task_id,
        amount: runnerPayout,
        type: 'credit',
        source: 'task',
        description: `Payment for task: ${task.title}`,
        balance_before: wallet.balance,
        balance_after: newBalance,
      })
    }

    // Notify task owner
    await notifyTaskStatus(supabase, task.user_id, task_id, 'completed')

    // Notify runner
    await createNotification(supabase, {
      user_id: user.id,
      title: 'Task Completed',
      message: `You completed "${task.title}". ₹${runnerPayout} credited to your wallet.`,
      type: 'task_completed',
      data: { task_id, payout: runnerPayout },
    })

    // Log action
    await supabase.from('admin_logs').insert({
      admin_id: user.id,
      action: 'task_completed',
      target_type: 'task',
      target_id: task_id,
      data: { runner_payout: runnerPayout },
    })

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          task: updatedTask,
          payout: runnerPayout,
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error: any) {
    console.error('Complete task error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error?.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
