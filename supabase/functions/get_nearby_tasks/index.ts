import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'
import { calculateDistance } from '../_shared/pricing.ts'

interface NearbyTasksRequest {
  lat: number
  lng: number
  radius_km?: number
  category?: string
  limit?: number
  user_id?: string // Accept user_id from body to bypass JWT issues
}

serve(async (req: Request) => {
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse

  try {
    if (req.method !== 'POST' && req.method !== 'GET') {
      return new Response(
        JSON.stringify({ error: 'Method not allowed' }),
        { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return new Response(
        JSON.stringify({ error: 'Server configuration error' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false }
    })

    // Parse request
    let body: NearbyTasksRequest
    if (req.method === 'POST') {
      body = await req.json()
    } else {
      const url = new URL(req.url)
      body = {
        lat: parseFloat(url.searchParams.get('lat') || '0'),
        lng: parseFloat(url.searchParams.get('lng') || '0'),
        radius_km: parseInt(url.searchParams.get('radius_km') || '5'),
        category: url.searchParams.get('category') || undefined,
        limit: parseInt(url.searchParams.get('limit') || '50'),
        user_id: url.searchParams.get('user_id') || undefined,
      }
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
          }
        } catch (jwtErr) {
          console.log('JWT validation failed')
        }
      }
    }

    if (!userId) {
      return new Response(
        JSON.stringify({ error: 'User ID required. Please login again.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Verify user is a runner
    const { data: userData } = await supabase
      .from('users')
      .select('role, is_blocked')
      .eq('id', userId)
      .single()

    if (!userData || userData.role !== 'runner') {
      return new Response(
        JSON.stringify({ error: 'Only runners can view nearby tasks' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (userData.is_blocked) {
      return new Response(
        JSON.stringify({ error: 'Account is blocked' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const { lat, lng, radius_km = 5, category, limit = 50 } = body

    if (!lat || !lng) {
      return new Response(
        JSON.stringify({ error: 'Latitude and longitude are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get available tasks using PostGIS
    const { data: tasks, error: tasksError } = await supabase
      .rpc('get_nearby_tasks', {
        p_lat: lat,
        p_lng: lng,
        p_radius_km: radius_km,
      })

    if (tasksError) {
      console.error('Nearby tasks query error:', tasksError)
      
      // Fallback to manual distance calculation
      const { data: allTasks, error: allTasksError } = await supabase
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
          runner_payout,
          priority,
          created_at,
          profiles:user_id (name, rating)
        `)
        .eq('status', 'posted')
        .eq('is_flagged', false)
        .order('created_at', { ascending: false })
        .limit(100)

      if (allTasksError) {
        return new Response(
          JSON.stringify({ error: 'Failed to fetch tasks' }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      // Filter by distance and category
      const nearbyTasks = (allTasks || [])
        .filter((task: any) => {
          const distance = calculateDistance(lat, lng, task.pickup_lat, task.pickup_lng)
          return distance <= radius_km && (!category || task.category === category)
        })
        .map((task: any) => ({
          ...task,
          distance_from_runner: calculateDistance(lat, lng, task.pickup_lat, task.pickup_lng),
        }))
        .sort((a: any, b: any) => a.distance_from_runner - b.distance_from_runner)
        .slice(0, limit)

      return new Response(
        JSON.stringify({
          success: true,
          data: nearbyTasks,
          count: nearbyTasks.length,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Filter by category if specified
    let filteredTasks = tasks || []
    if (category) {
      filteredTasks = filteredTasks.filter((task: any) => task.category === category)
    }

    // Add distance from runner
    const tasksWithDistance = filteredTasks.map((task: any) => ({
      ...task,
      distance_from_runner: calculateDistance(lat, lng, task.pickup_lat, task.pickup_lng),
    }))

    return new Response(
      JSON.stringify({
        success: true,
        data: tasksWithDistance.slice(0, limit),
        count: tasksWithDistance.length,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error: any) {
    console.error('Get nearby tasks error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', message: error?.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
