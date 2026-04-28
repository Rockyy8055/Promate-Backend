import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { getUserFromRequest, getSupabaseClient, isAdmin } from '../_shared/supabase.ts'
import { createNotification } from '../_shared/notifications.ts'

interface BlockUserRequest {
  user_id: string
  block: boolean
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

    const body: BlockUserRequest = await req.json()
    const { user_id, block, reason } = body

    if (!user_id) {
      return new Response(
        JSON.stringify({ error: 'User ID is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Prevent blocking other admins
    const { data: targetUser } = await supabase
      .from('users')
      .select('role')
      .eq('id', user_id)
      .single()

    if (targetUser?.role === 'admin') {
      return new Response(
        JSON.stringify({ error: 'Cannot block admin users' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Update user block status
    const { data: updatedUser, error: updateError } = await supabase
      .from('users')
      .update({ is_blocked: block })
      .eq('id', user_id)
      .select()
      .single()

    if (updateError) {
      return new Response(
        JSON.stringify({ error: 'Failed to update user', message: updateError.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // If blocking, cancel all active tasks
    if (block) {
      await supabase
        .from('tasks')
        .update({
          status: 'cancelled',
          cancelled_at: new Date().toISOString(),
          cancellation_reason: 'User blocked by admin',
        })
        .or(`user_id.eq.${user_id},runner_id.eq.${user_id}`)
        .in('status', ['posted', 'accepted', 'in_progress'])
    }

    // Notify user
    await createNotification(supabase, {
      user_id,
      title: block ? 'Account Blocked' : 'Account Unblocked',
      message: block
        ? `Your account has been blocked. Reason: ${reason || 'Policy violation'}. Contact support for assistance.`
        : 'Your account has been unblocked. You can now use the app normally.',
      type: 'system',
      data: { blocked: block, reason },
    })

    // Log admin action
    await supabase.from('admin_logs').insert({
      admin_id: user.id,
      action: block ? 'block_user' : 'unblock_user',
      target_type: 'user',
      target_id: user_id,
      data: { reason },
    })

    return new Response(
      JSON.stringify({
        success: true,
        data: updatedUser,
        message: `User ${block ? 'blocked' : 'unblocked'} successfully`,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error: any) {
    console.error('Admin block user error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error?.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
