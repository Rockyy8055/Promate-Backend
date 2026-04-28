import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'

interface JoinActivityRequest {
  activity_id: string
  user_id?: string
}

function errorResponse(message: string, status: number = 400) {
  return new Response(
    JSON.stringify({ success: false, error: message }),
    { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

serve(async (req: Request) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse

  try {
    if (req.method !== 'POST') return errorResponse('Method not allowed', 405)

    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')
    
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return errorResponse('Server error', 500)

    // Create client with Authorization header from request
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY || '', {
      global: {
        headers: { Authorization: req.headers.get('Authorization') || '' }
      },
      auth: { autoRefreshToken: false, persistSession: false }
    })
    
    // Create service role client for privileged operations
    const serviceClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false }
    })

    // Get user from JWT
    const { data: { user } } = await supabase.auth.getUser()

    let body: JoinActivityRequest
    try { body = await req.json() } catch { return errorResponse('Invalid JSON', 400) }

    // Auth: JWT first, fallback to user_id
    let userId: string | null = user?.id || null
    if (!userId && body.user_id) userId = body.user_id
    if (!userId) return errorResponse('Authentication required', 401)

    const { activity_id } = body
    if (!activity_id) return errorResponse('activity_id is required', 400)

    // Check activity exists and is active
    const { data: activity, error: fetchError } = await serviceClient
      .from('activity_posts')
      .select('id, user_id, expiry_time, join_count')
      .eq('id', activity_id)
      .single()

    if (fetchError || !activity) return errorResponse('Activity not found', 404)
    if (new Date(activity.expiry_time) < new Date()) return errorResponse('Activity has expired', 410)

    // Prevent joining own activity
    if (activity.user_id === userId) {
      return errorResponse('Cannot join your own activity', 400)
    }

    // Increment join_count
    const { error: updateError } = await serviceClient
      .from('activity_posts')
      .update({ join_count: (activity.join_count || 0) + 1 })
      .eq('id', activity_id)

    if (updateError) return errorResponse('Failed to join activity: ' + updateError.message, 500)

    return new Response(
      JSON.stringify({ 
        success: true, 
        message: 'Joined activity',
        join_count: (activity.join_count || 0) + 1
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error: any) {
    return errorResponse('Internal error: ' + error.message, 500)
  }
})
