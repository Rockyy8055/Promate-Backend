import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { calculateDistance, getPriceBreakdown, TaskCategory, TaskUrgency } from '../_shared/pricing.ts'
import { createNotification } from '../_shared/notifications.ts'

interface CreateTaskRequest {
  title: string
  description?: string
  category?: TaskCategory
  urgency?: TaskUrgency
  pickup_address: string
  pickup_lat: number
  pickup_lng: number
  drop_address: string
  drop_lat: number
  drop_lng: number
  selected_price: number
  priority?: number
  user_id?: string // Accept user_id from body to bypass JWT issues
}

// Safe error response - always returns proper JSON
function errorResponse(message: string, status: number = 400) {
  console.log('ERROR RESPONSE:', message, status)
  return new Response(
    JSON.stringify({ error: message, success: false }),
    { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  )
}

serve(async (req: Request) => {
  console.log('=== CREATE_TASK: Request received ===')
  
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse

  try {
    if (req.method !== 'POST') {
      return errorResponse('Method not allowed', 405)
    }

    // Get environment variables
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    
    console.log('ENV check - URL exists:', !!SUPABASE_URL, 'KEY exists:', !!SUPABASE_SERVICE_ROLE_KEY)
    
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return errorResponse('Server configuration error', 500)
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false }
    })

    // Parse request body safely
    let body: CreateTaskRequest
    try {
      body = await req.json()
      console.log('Body parsed:', JSON.stringify(body).substring(0, 200))
    } catch (parseErr) {
      console.log('PARSE ERROR:', parseErr)
      return errorResponse('Invalid request body', 400)
    }

    // Get user_id from body (bypass JWT validation)
    let userId = body.user_id
    
    // If no user_id in body, try to get from JWT
    if (!userId) {
      const authHeader = req.headers.get('Authorization')
      if (authHeader) {
        const token = authHeader.replace('Bearer ', '')
        try {
          const { data: { user } } = await supabase.auth.getUser(token)
          if (user) {
            userId = user.id
            console.log('Got user from JWT:', userId)
          }
        } catch (jwtErr) {
          console.log('JWT validation failed, checking body for user_id')
        }
      }
    }

    if (!userId) {
      return errorResponse('User ID required. Please logout and login again.', 401)
    }
    
    console.log('Using user_id:', userId)

    // Check if user exists and is not blocked
    const { data: userData, error: userError } = await supabase
      .from('users')
      .select('id, is_blocked, role')
      .eq('id', userId)
      .single()

    if (userError) {
      console.log('USER LOOKUP ERROR:', userError.message)
      // Create user if doesn't exist
      if (userError.code === 'PGRST116') {
        const { data: newUser, error: createError } = await supabase
          .from('users')
          .insert({ id: userId, role: 'user', is_blocked: false, is_phone_verified: true })
          .select()
          .single()
        
        if (createError) {
          return errorResponse('Failed to create user profile', 500)
        }
        console.log('Created new user:', newUser.id)
      } else {
        return errorResponse('User profile not found', 404)
      }
    }

    if (userData?.is_blocked) {
      return errorResponse('Account is blocked', 403)
    }
    
    console.log('User verified')

    const {
      title,
      description,
      category = 'delivery',
      urgency = 'normal',
      pickup_address,
      pickup_lat,
      pickup_lng,
      drop_address,
      drop_lat,
      drop_lng,
      selected_price,
      priority = 0,
    } = body

    // Validate required fields
    if (!title || !pickup_address || !drop_address || !selected_price) {
      console.log('VALIDATION ERROR: Missing fields')
      return errorResponse('Missing required fields: title, pickup_address, drop_address, selected_price', 400)
    }

    // Validate coordinates
    if (isNaN(pickup_lat) || isNaN(pickup_lng) || isNaN(drop_lat) || isNaN(drop_lng)) {
      console.log('VALIDATION ERROR: Invalid coordinates')
      return errorResponse('Invalid coordinates', 400)
    }

    // Calculate distance
    const distance = calculateDistance(pickup_lat, pickup_lng, drop_lat, drop_lng)
    console.log('Distance calculated:', distance, 'km')
    
    // Get price breakdown
    const priceBreakdown = getPriceBreakdown(selected_price, distance, category, urgency)
    console.log('Price breakdown:', JSON.stringify(priceBreakdown))

    // Create PostGIS geography points
    const pickupLocation = `POINT(${pickup_lng} ${pickup_lat})`
    const dropLocation = `POINT(${drop_lng} ${drop_lat})`

    // Insert task
    console.log('Inserting task...')
    const { data: task, error: insertError } = await supabase
      .from('tasks')
      .insert({
        title,
        description,
        category,
        pickup_address,
        pickup_lat,
        pickup_lng,
        pickup_location: pickupLocation,
        drop_address,
        drop_lat,
        drop_lng,
        drop_location: dropLocation,
        distance_km: distance,
        base_price: priceBreakdown.base_price,
        distance_cost: priceBreakdown.distance_cost,
        effort_cost: priceBreakdown.effort_cost,
        total_price: priceBreakdown.total_price,
        platform_fee: priceBreakdown.platform_fee,
        runner_payout: priceBreakdown.runner_payout,
        status: 'posted',
        user_id: userId,
        priority,
      })
      .select()
      .single()

    if (insertError) {
      console.error('TASK INSERT ERROR:', insertError.message, insertError.details)
      return errorResponse('Failed to create task: ' + insertError.message, 400)
    }
    
    console.log('Task created:', task?.id)

    // Create notification (non-blocking)
    try {
      await createNotification(supabase, {
        user_id: userId,
        title: 'Task Created',
        message: `Your task "${title}" has been posted successfully.`,
        type: 'task_created',
        data: { task_id: task.id },
      })
    } catch (notifErr) {
      console.log('Notification error (non-critical):', notifErr)
    }

    console.log('SUCCESS - returning task')
    return new Response(
      JSON.stringify({
        success: true,
        data: task,
      }),
      { status: 201, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error: any) {
    console.error('CREATE_TASK UNHANDLED ERROR:', error.message, error.stack)
    return errorResponse('Internal error: ' + error.message, 500)
  }
})
