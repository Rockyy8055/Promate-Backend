import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'

interface IncrementViewRequest {
  activity_id: string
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
    
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return errorResponse('Server error', 500)

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false }
    })

    let body: IncrementViewRequest
    try { body = await req.json() } catch { return errorResponse('Invalid JSON', 400) }

    const { activity_id } = body
    if (!activity_id) return errorResponse('activity_id is required', 400)

    // Increment view_count using raw SQL to avoid race conditions
    const { error: updateError } = await supabase.rpc('increment_activity_view', { p_activity_id: activity_id })

    if (updateError) {
      // If RPC doesn't exist, use direct update
      const { data: activity } = await supabase
        .from('activity_posts')
        .select('view_count')
        .eq('id', activity_id)
        .single()

      if (!activity) return errorResponse('Activity not found', 404)

      await supabase
        .from('activity_posts')
        .update({ view_count: (activity.view_count || 0) + 1 })
        .eq('id', activity_id)
    }

    return new Response(
      JSON.stringify({ success: true, message: 'View counted' }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error: any) {
    return errorResponse('Internal error: ' + error.message, 500)
  }
})
