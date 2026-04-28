import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'

interface MyActivitiesRequest {
  user_id: string  // Required: passed from frontend
  include_expired?: boolean
  limit?: number
}

// Error response helper
function errorResponse(message: string, status: number = 400) {
  console.log('ERROR:', message, status)
  return new Response(
    JSON.stringify({ success: false, error: message }),
    { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

serve(async (req: Request) => {
  console.log('=== GET_MY_ACTIVITIES: Request received ===')
  
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse

  try {
    if (req.method !== 'POST' && req.method !== 'GET') {
      return errorResponse('Method not allowed', 405)
    }

    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')
    
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return errorResponse('Server configuration error', 500)
    }

    // Create service role client for all operations
    const serviceClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false }
    })

    // ============================================
    // PARSE REQUEST BODY
    // ============================================
    
    let body: MyActivitiesRequest
    if (req.method === 'POST') {
      try {
        body = await req.json()
      } catch {
        return errorResponse('Invalid JSON in request body', 400)
      }
    } else {
      const url = new URL(req.url)
      body = {
        user_id: url.searchParams.get('user_id') || '',
        include_expired: url.searchParams.get('include_expired') === 'true',
        limit: parseInt(url.searchParams.get('limit') || '50'),
      }
    }

    // ============================================
    // AUTHENTICATION: user_id from payload
    // ============================================
    
    const { user_id, include_expired = false, limit = 50 } = body
    
    if (!user_id) {
      return errorResponse('user_id is required. Please login.', 401)
    }
    
    // Validate user_id format (UUID)
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (!uuidRegex.test(user_id)) {
      return errorResponse('Invalid user_id format', 400)
    }
    
    console.log(`Fetching activities for user: ${user_id}, include_expired: ${include_expired}`)

    // ============================================
    // QUERY USER'S ACTIVITIES
    // ============================================

    let query = serviceClient
      .from('activity_posts')
      .select(`
        id,
        text,
        category,
        latitude,
        longitude,
        location_name,
        expiry_time,
        created_at
      `)
      .eq('user_id', user_id)
      .order('created_at', { ascending: false })
      .limit(limit)

    // Only filter by expiry if not including expired
    if (!include_expired) {
      query = query.gt('expiry_time', new Date().toISOString())
    }

    const { data: activities, error: queryError } = await query

    if (queryError) {
      console.error('Query error:', queryError.message)
      return errorResponse('Failed to fetch activities: ' + queryError.message, 500)
    }

    console.log(`Found ${activities?.length || 0} activities`)

    // ============================================
    // RETURN SUCCESS
    // ============================================

    return new Response(
      JSON.stringify({
        success: true,
        data: activities || [],
        count: activities?.length || 0,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error: any) {
    console.error('GET_MY_ACTIVITIES UNHANDLED ERROR:', error.message, error.stack)
    return errorResponse('Internal error: ' + error.message, 500)
  }
})
