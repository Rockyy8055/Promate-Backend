import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'

interface DeleteActivityRequest {
  user_id: string
  activity_id: string
}

function errorResponse(message: string, status: number = 400) {
  console.log('ERROR:', message, status)
  return new Response(
    JSON.stringify({ success: false, error: message }),
    { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

serve(async (req: Request) => {
  console.log('=== DELETE_ACTIVITY: Request received ===')
  
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse

  try {
    if (req.method !== 'POST') {
      return errorResponse('Method not allowed. Use POST.', 405)
    }

    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return errorResponse('Server configuration error', 500)
    }

    const serviceClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false }
    })

    // Parse request body
    let body: DeleteActivityRequest
    try {
      body = await req.json()
    } catch {
      return errorResponse('Invalid JSON in request body', 400)
    }

    const { user_id, activity_id } = body

    if (!user_id || !activity_id) {
      return errorResponse('user_id and activity_id are required', 400)
    }

    console.log(`Deleting activity ${activity_id} for user ${user_id}`)

    // Verify the activity belongs to the user
    const { data: activity, error: fetchError } = await serviceClient
      .from('activity_posts')
      .select('user_id')
      .eq('id', activity_id)
      .single()

    if (fetchError || !activity) {
      return errorResponse('Activity not found', 404)
    }

    if (activity.user_id !== user_id) {
      return errorResponse('You can only delete your own activities', 403)
    }

    // Delete the activity
    const { error: deleteError } = await serviceClient
      .from('activity_posts')
      .delete()
      .eq('id', activity_id)

    if (deleteError) {
      console.error('Delete error:', deleteError.message)
      return errorResponse('Failed to delete activity: ' + deleteError.message, 500)
    }

    console.log('Activity deleted successfully')

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Activity deleted successfully',
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error: any) {
    console.error('DELETE_ACTIVITY UNHANDLED ERROR:', error.message, error.stack)
    return errorResponse('Internal error: ' + error.message, 500)
  }
})
