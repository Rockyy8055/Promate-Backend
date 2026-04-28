import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { getUserFromRequest, getSupabaseClient } from '../_shared/supabase.ts'
import { generateOTP } from '../_shared/pricing.ts'
import { createNotification, notifyTaskStatus } from '../_shared/notifications.ts'

interface AcceptTaskRequest {
  task_id: string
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

    // Verify user is a runner
    const { data: userData, error: userError } = await supabase
      .from('users')
      .select('is_blocked, role')
      .eq('id', user.id)
      .single()

    if (userError || !userData) {
      return new Response(
        JSON.stringify({ error: 'User not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (userData.is_blocked) {
      return new Response(
        JSON.stringify({ error: 'Account is blocked' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (userData.role !== 'runner') {
      return new Response(
        JSON.stringify({ error: 'Only runners can accept tasks' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Parse request
    const body: AcceptTaskRequest = await req.json()
    const { task_id } = body

    if (!task_id) {
      return new Response(
        JSON.stringify({ error: 'Task ID is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check if runner can accept tasks
    const { data: canAccept } = await supabase.rpc('can_runner_accept_task', {
      p_runner_id: user.id,
    })

    if (!canAccept?.can_accept) {
      return new Response(
        JSON.stringify({ 
          error: 'Cannot accept task', 
          message: canAccept?.reason || 'Unknown error' 
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get task details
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

    // Check task status
    if (task.status !== 'posted') {
      return new Response(
        JSON.stringify({ error: 'Task is not available for acceptance', message: `Task status: ${task.status}` }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check if task is flagged
    if (task.is_flagged) {
      return new Response(
        JSON.stringify({ error: 'Task is flagged and cannot be accepted' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Generate OTP for task completion
    const otp = generateOTP()

    // Update task with runner and OTP
    const { data: updatedTask, error: updateError } = await supabase
      .from('tasks')
      .update({
        runner_id: user.id,
        status: 'accepted',
        otp_code: otp,
        otp_generated_at: new Date().toISOString(),
        accepted_at: new Date().toISOString(),
      })
      .eq('id', task_id)
      .select()
      .single()

    if (updateError) {
      console.error('Task update error:', updateError)
      return new Response(
        JSON.stringify({ error: 'Failed to accept task', message: updateError.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Lock runner's wallet balance (for security deposit)
    const { data: wallet } = await supabase
      .from('wallets')
      .select('balance')
      .eq('user_id', user.id)
      .single()

    if (wallet && wallet.balance >= 100) {
      await supabase
        .from('wallets')
        .update({
          balance: wallet.balance - 100,
          locked_balance: 100,
        })
        .eq('user_id', user.id)
    }

    // Notify task owner
    await notifyTaskStatus(supabase, task.user_id, task_id, 'accepted', {
      runner_id: user.id,
    })

    // Notify runner
    await createNotification(supabase, {
      user_id: user.id,
      title: 'Task Accepted',
      message: `You have accepted the task "${task.title}". OTP for completion: ${otp}`,
      type: 'task_accepted',
      data: { task_id, otp },
    })

    // Log action
    await supabase.from('admin_logs').insert({
      admin_id: user.id,
      action: 'task_accepted',
      target_type: 'task',
      target_id: task_id,
      data: { runner_id: user.id },
    })

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          task: updatedTask,
          otp, // Only share OTP with runner
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error) {
    console.error('Accept task error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
