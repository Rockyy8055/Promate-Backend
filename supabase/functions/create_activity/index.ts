import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'

interface CreateActivityRequest {
  user_id: string  // Required: passed from frontend
  text: string
  category?: string
  latitude: number
  longitude: number
  location_name?: string
  expiry_minutes: number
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
  console.log('=== CREATE_ACTIVITY: Request received ===')
  
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse

  try {
    if (req.method !== 'POST') {
      return errorResponse('Method not allowed. Use POST.', 405)
    }

    // Get environment variables
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    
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
    
    let body: CreateActivityRequest
    try {
      body = await req.json()
      console.log('Incoming body:', JSON.stringify(body))
    } catch (parseErr) {
      console.error('JSON parse error:', parseErr)
      return errorResponse('Invalid JSON in request body', 400)
    }

    // ============================================
    // AUTHENTICATION: user_id from payload
    // ============================================
    
    const { user_id, text, category, latitude, longitude, location_name, expiry_minutes } = body
    
    if (!user_id) {
      return errorResponse('user_id is required. Please login.', 401)
    }
    
    // Validate user_id format (UUID)
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (!uuidRegex.test(user_id)) {
      return errorResponse('Invalid user_id format', 400)
    }
    
    console.log('User ID from payload:', user_id)

    // ============================================
    // VALIDATION
    // ============================================

    // Validate required fields
    if (!text || !latitude || !longitude) {
      console.error('Missing required fields:', { text: !!text, latitude: !!latitude, longitude: !!longitude })
      return errorResponse('Missing required fields: text, latitude, longitude are required', 400)
    }

    // Validate text
    if (!text || typeof text !== 'string') {
      return errorResponse('text is required', 400)
    }
    if (text.length > 100) {
      return errorResponse('text must be 100 characters or less', 400)
    }
    if (text.trim().length === 0) {
      return errorResponse('text cannot be empty', 400)
    }

    // Validate latitude
    if (typeof latitude !== 'number' || isNaN(latitude)) {
      return errorResponse('latitude must be a valid number', 400)
    }
    if (latitude < -90 || latitude > 90) {
      return errorResponse('latitude must be between -90 and 90', 400)
    }

    // Validate longitude
    if (typeof longitude !== 'number' || isNaN(longitude)) {
      return errorResponse('longitude must be a valid number', 400)
    }
    if (longitude < -180 || longitude > 180) {
      return errorResponse('longitude must be between -180 and 180', 400)
    }

    // Validate expiry_minutes
    if (typeof expiry_minutes !== 'number' || isNaN(expiry_minutes)) {
      return errorResponse('expiry_minutes must be a valid number', 400)
    }
    if (expiry_minutes <= 0) {
      return errorResponse('expiry_minutes must be greater than 0', 400)
    }
    if (expiry_minutes > 1440) {
      return errorResponse('expiry_minutes cannot exceed 1440 (24 hours)', 400)
    }

    // ============================================
    // CHECK USER EXISTS
    // ============================================

    const { data: userCheck, error: userError } = await serviceClient
      .from('users')
      .select('id, is_blocked')
      .eq('id', user_id)
      .single()

    if (userError) {
      console.log('User lookup error:', userError.message)
      if (userError.code === 'PGRST116') {
        return errorResponse('User not found. Please login again.', 404)
      }
      return errorResponse('Failed to verify user', 500)
    }

    if (userCheck?.is_blocked) {
      return errorResponse('Account is blocked', 403)
    }

    // ============================================
    // RATE LIMITING: Max 5 posts per hour
    // ============================================

    const oneHourAgo = new Date()
    oneHourAgo.setHours(oneHourAgo.getHours() - 1)

    const { count: recentPostsCount, error: countError } = await serviceClient
      .from('activity_posts')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user_id)
      .gte('created_at', oneHourAgo.toISOString())

    if (countError) {
      console.log('Rate limit check error:', countError.message)
      // Continue anyway - don't block on rate limit check failure
    } else if (recentPostsCount && recentPostsCount >= 5) {
      return errorResponse('Rate limit exceeded. Maximum 5 activity posts per hour.', 429)
    }

    // ============================================
    // COMPUTE EXPIRY TIME
    // ============================================

    const expiryTime = new Date()
    expiryTime.setMinutes(expiryTime.getMinutes() + expiry_minutes)
    
    console.log('Expiry time calculated:', expiryTime.toISOString())

    // ============================================
    // INSERT ACTIVITY POST
    // ============================================

    const finalCategory = category?.trim() || 'general'
    
    const { data: activity, error: insertError } = await serviceClient
      .from('activity_posts')
      .insert({
        user_id,
        text: text.trim(),
        category: finalCategory,
        latitude,
        longitude,
        location_name: location_name?.trim() || null,
        expiry_time: expiryTime.toISOString(),
      })
      .select('id, expiry_time, created_at, category')
      .single()

    if (insertError) {
      console.error('Insert error:', insertError.message, insertError.details)
      return errorResponse('Failed to create activity: ' + insertError.message, 500)
    }

    console.log('Activity created successfully:', activity?.id)

    // ============================================
    // RETURN SUCCESS
    // ============================================

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          id: activity.id,
          text: text.trim(),
          category: activity.category || finalCategory,
          latitude,
          longitude,
          location_name: location_name?.trim() || null,
          expiry_time: activity.expiry_time,
          created_at: activity.created_at,
        },
        message: 'Activity created successfully',
      }),
      { 
        status: 201, 
        headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
      }
    )

  } catch (error: any) {
    console.error('CREATE_ACTIVITY UNHANDLED ERROR:', error.message, error.stack)
    return errorResponse('Internal error: ' + error.message, 500)
  }
})
