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

    const url = new URL(req.url)
    const page = parseInt(url.searchParams.get('page') || '1')
    const limit = parseInt(url.searchParams.get('limit') || '20')
    const status = url.searchParams.get('status')
    const user_id = url.searchParams.get('user_id')
    const runner_id = url.searchParams.get('runner_id')
    const is_flagged = url.searchParams.get('is_flagged')
    const date_from = url.searchParams.get('date_from')
    const date_to = url.searchParams.get('date_to')

    const offset = (page - 1) * limit

    let query = supabase
      .from('tasks')
      .select(`
        id,
        title,
        description,
        category,
        pickup_address,
        pickup_lat,
        pickup_lng,
        drop_address,
        drop_lat,
        drop_lng,
        distance_km,
        total_price,
        platform_fee,
        runner_payout,
        status,
        priority,
        is_flagged,
        flag_reason,
        otp_code,
        proof_image_url,
        created_at,
        accepted_at,
        started_at,
        completed_at,
        cancelled_at,
        cancellation_reason,
        user:users!tasks_user_id_fkey (id, phone, profiles (name)),
        runner:users!tasks_runner_id_fkey (id, phone, profiles (name))
      `, { count: 'exact' })

    if (status) {
      query = query.eq('status', status)
    }
    if (user_id) {
      query = query.eq('user_id', user_id)
    }
    if (runner_id) {
      query = query.eq('runner_id', runner_id)
    }
    if (is_flagged !== null) {
      query = query.eq('is_flagged', is_flagged === 'true')
    }
    if (date_from) {
      query = query.gte('created_at', date_from)
    }
    if (date_to) {
      query = query.lte('created_at', date_to)
    }

    query = query.range(offset, offset + limit - 1).order('created_at', { ascending: false })

    const { data: tasks, error: tasksError, count } = await query

    if (tasksError) {
      return new Response(
        JSON.stringify({ error: 'Failed to fetch tasks', message: tasksError.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    await supabase.from('admin_logs').insert({
      admin_id: user.id,
      action: 'get_tasks',
      data: { page, limit, filters: { status, user_id, runner_id, is_flagged } },
    })

    return new Response(
      JSON.stringify({
        success: true,
        data: tasks,
        pagination: {
          page,
          limit,
          total: count,
          total_pages: Math.ceil((count || 0) / limit),
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error: any) {
    console.error('Admin get tasks error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error?.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
