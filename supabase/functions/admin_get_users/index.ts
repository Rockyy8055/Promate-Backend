import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { getUserFromRequest, getSupabaseClient, isAdmin } from '../_shared/supabase.ts'

interface GetUsersRequest {
  page?: number
  limit?: number
  role?: 'user' | 'runner' | 'admin'
  is_blocked?: boolean
  search?: string
}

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

    // Verify admin role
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

    // Parse query parameters
    const url = new URL(req.url)
    const page = parseInt(url.searchParams.get('page') || '1')
    const limit = parseInt(url.searchParams.get('limit') || '20')
    const role = url.searchParams.get('role') as 'user' | 'runner' | 'admin' | null
    const is_blocked = url.searchParams.get('is_blocked')
    const search = url.searchParams.get('search')

    const offset = (page - 1) * limit

    // Build query
    let query = supabase
      .from('users')
      .select(`
        id,
        phone,
        role,
        is_blocked,
        is_phone_verified,
        last_active_at,
        created_at,
        profiles (
          name,
          avatar_url,
          rating,
          total_tasks,
          completed_tasks,
          cancelled_tasks,
          is_verified
        ),
        wallets (
          balance,
          locked_balance,
          total_earned,
          total_withdrawn
        )
      `, { count: 'exact' })

    // Apply filters
    if (role) {
      query = query.eq('role', role)
    }
    if (is_blocked !== null) {
      query = query.eq('is_blocked', is_blocked === 'true')
    }
    if (search) {
      query = query.or(`phone.ilike.%${search}%,profiles.name.ilike.%${search}%`)
    }

    // Apply pagination
    query = query.range(offset, offset + limit - 1).order('created_at', { ascending: false })

    const { data: users, error: usersError, count } = await query

    if (usersError) {
      return new Response(
        JSON.stringify({ error: 'Failed to fetch users', message: usersError.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Log admin action
    await supabase.from('admin_logs').insert({
      admin_id: user.id,
      action: 'get_users',
      data: { page, limit, filters: { role, is_blocked, search } },
    })

    return new Response(
      JSON.stringify({
        success: true,
        data: users,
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
    console.error('Admin get users error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error?.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
