import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { getUserFromRequest, getSupabaseClient } from '../_shared/supabase.ts'

interface GetRunnerRequest {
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

    // Parse request
    const body: GetRunnerRequest = await req.json()
    const { task_id } = body

    if (!task_id) {
      return new Response(
        JSON.stringify({ error: 'Task ID is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get task with runner details
    const { data: task, error: taskError } = await supabase
      .from('tasks')
      .select(`
        id,
        title,
        status,
        runner_id,
        accepted_at,
        pickup_address,
        drop_address,
        user_id
      `)
      .eq('id', task_id)
      .single()

    if (taskError || !task) {
      return new Response(
        JSON.stringify({ error: 'Task not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Verify user is either the task owner or the runner
    if (task.user_id !== user.id && task.runner_id !== user.id) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized access to task' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // If no runner assigned yet
    if (!task.runner_id) {
      return new Response(
        JSON.stringify({ 
          success: true, 
          data: { 
            task,
            runner: null,
            message: 'No runner assigned yet' 
          } 
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get runner profile with details
    const { data: runnerProfile, error: runnerError } = await supabase
      .from('profiles')
      .select(`
        user_id,
        name,
        avatar_url,
        rating,
        total_tasks,
        completed_tasks,
        is_verified
      `)
      .eq('user_id', task.runner_id)
      .single()

    if (runnerError || !runnerProfile) {
      return new Response(
        JSON.stringify({ error: 'Runner profile not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get runner's current location for ETA calculation
    const { data: runnerLocation } = await supabase
      .from('user_locations')
      .select('lat, lng, last_updated')
      .eq('user_id', task.runner_id)
      .single()

    // Get runner's vehicle info from profile metadata (if stored)
    // For now, default to 'Bike' - this could be extended
    const vehicle = 'Bike'

    // Calculate ETA based on runner location and pickup location
    // For simplicity, returning a default ETA - this could use distance calculation
    let eta = '8 min'
    if (runnerLocation) {
      // TODO: Calculate actual ETA using distance matrix API
      eta = '8 min'
    }

    // Get masked phone number for privacy
    // In production, this would integrate with a masking service
    const maskedPhone = '+91XXXXXX1234'

    // Build runner response
    const runner = {
      id: runnerProfile.user_id,
      name: runnerProfile.name || 'Runner',
      avatar: runnerProfile.avatar_url,
      rating: runnerProfile.rating || 0,
      total_tasks: runnerProfile.total_tasks || 0,
      completed_tasks: runnerProfile.completed_tasks || 0,
      is_verified: runnerProfile.is_verified || false,
      vehicle,
      eta,
      phone: maskedPhone,
    }

    // Get task status info
    const taskInfo = {
      pickup_eta: '5 min',
      status: task.status,
      accepted_at: task.accepted_at,
    }

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          task,
          runner,
          task_info: taskInfo,
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error) {
    console.error('Get runner details error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
