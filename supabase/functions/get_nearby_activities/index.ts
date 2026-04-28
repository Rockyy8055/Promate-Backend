import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from '@supabase/supabase-js'
import { corsHeaders, handleCors } from '../_shared/cors.ts'

interface NearbyActivitiesRequest {
  lat: number
  lng: number
  radius_km?: number
  category?: string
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
  console.log('=== GET_NEARBY_ACTIVITIES: Request received ===')
  
  const corsResponse = handleCors(req)
  if (corsResponse) return corsResponse

  try {
    if (req.method !== 'POST' && req.method !== 'GET') {
      return errorResponse('Method not allowed', 405)
    }

    // Get environment variables
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return errorResponse('Server configuration error', 500)
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false }
    })

    // Parse request
    let body: NearbyActivitiesRequest
    if (req.method === 'POST') {
      try {
        body = await req.json()
      } catch {
        return errorResponse('Invalid JSON in request body', 400)
      }
    } else {
      const url = new URL(req.url)
      body = {
        lat: parseFloat(url.searchParams.get('lat') || '0'),
        lng: parseFloat(url.searchParams.get('lng') || '0'),
        radius_km: parseInt(url.searchParams.get('radius_km') || '2'),
        category: url.searchParams.get('category') || undefined,
        limit: parseInt(url.searchParams.get('limit') || '100'),
      }
    }

    const { lat, lng, radius_km = 2, category, limit = 100 } = body

    // ============================================
    // VALIDATION
    // ============================================

    if (typeof lat !== 'number' || isNaN(lat)) {
      return errorResponse('lat must be a valid number', 400)
    }
    if (lat < -90 || lat > 90) {
      return errorResponse('lat must be between -90 and 90', 400)
    }

    if (typeof lng !== 'number' || isNaN(lng)) {
      return errorResponse('lng must be a valid number', 400)
    }
    if (lng < -180 || lng > 180) {
      return errorResponse('lng must be between -180 and 180', 400)
    }

    if (radius_km <= 0 || radius_km > 50) {
      return errorResponse('radius_km must be between 1 and 50', 400)
    }

    if (limit <= 0 || limit > 500) {
      return errorResponse('limit must be between 1 and 500', 400)
    }

    console.log(`Searching: lat=${lat}, lng=${lng}, radius=${radius_km}km, limit=${limit}`)

    // ============================================
    // STEP 1: Query activity_posts using PostGIS
    // ============================================

    // Use RPC to call the spatial query function
    const { data: activities, error: activitiesError } = await supabase
      .rpc('get_nearby_activities', {
        p_lat: lat,
        p_lng: lng,
        p_radius_km: radius_km,
      })

    // If RPC fails, fallback to simple query without spatial filtering
    let rawActivities = activities
    if (activitiesError) {
      console.log('RPC failed, using fallback query:', activitiesError.message)
      
      const { data: fallbackData, error: fallbackError } = await supabase
        .from('activity_posts')
        .select('id, user_id, text, category, latitude, longitude, location_name, expiry_time, created_at, last_active_at, join_count, view_count')
        .gt('expiry_time', new Date().toISOString())
        .limit(limit)

      if (fallbackError) {
        return errorResponse('Failed to fetch activities: ' + fallbackError.message, 500)
      }
      
      rawActivities = fallbackData
    }

    if (!rawActivities || rawActivities.length === 0) {
      return new Response(
        JSON.stringify({ success: true, data: [], count: 0 }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // ============================================
    // STEP 2: Collect unique user_ids
    // ============================================

    const userIds = [...new Set(rawActivities.map((a: any) => a.user_id))]
    console.log(`Found ${rawActivities.length} activities from ${userIds.length} users`)

    // ============================================
    // STEP 3: Query profiles table separately
    // ============================================

    const { data: profiles, error: profilesError } = await supabase
      .from('profiles')
      .select('user_id, name, avatar_url')
      .in('user_id', userIds)

    if (profilesError) {
      console.log('Profiles query error:', profilesError.message)
      // Continue without profiles - use defaults
    }

    // ============================================
    // STEP 4: Create profiles map
    // ============================================

    const profilesMap = new Map<string, { name: string; avatar_url: string | null }>()
    
    if (profiles) {
      for (const p of profiles) {
        profilesMap.set(p.user_id, {
          name: p.name || 'Anonymous',
          avatar_url: p.avatar_url || null,
        })
      }
    }

    // ============================================
    // STEP 5: Combine activities with profile data
    // ============================================

    // Use distance_meters from PostGIS RPC result, or calculate fallback
    let results = rawActivities.map((a: any) => {
      const profile = profilesMap.get(a.user_id)
      
      // Use PostGIS distance if available (from RPC), otherwise calculate
      let distance_km: number
      if (a.distance_meters !== null && a.distance_meters !== undefined) {
        distance_km = Math.round((a.distance_meters / 1000) * 100) / 100
      } else {
        // Fallback: Haversine calculation
        const toRad = (deg: number) => deg * Math.PI / 180
        const R = 6371
        const dLat = toRad(a.latitude - lat)
        const dLng = toRad(a.longitude - lng)
        const lat1 = toRad(lat)
        const lat2 = toRad(a.latitude)
        const haversine = Math.sin(dLat/2) * Math.sin(dLat/2) +
                          Math.sin(dLng/2) * Math.sin(dLng/2) * Math.cos(lat1) * Math.cos(lat2)
        const c = 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1-haversine))
        distance_km = Math.round(R * c * 100) / 100
      }
      
      return {
        id: a.id,
        text: a.text,
        category: a.category || null,
        latitude: a.latitude,
        longitude: a.longitude,
        location_name: a.location_name || null,
        expiry_time: a.expiry_time,
        created_at: a.created_at,
        last_active_at: a.last_active_at || a.created_at,
        join_count: a.join_count || 0,
        view_count: a.view_count || 0,
        user_name: profile?.name || 'Anonymous',
        user_avatar: profile?.avatar_url || null,
        distance_km: distance_km,
      }
    })

    // Filter by category if specified
    if (category) {
      results = results.filter((a: any) => a.category === category)
    }

    // Sort by last_active_at DESC (most recent first)
    results.sort((a: any, b: any) => {
      const aTime = new Date(a.last_active_at || a.created_at).getTime()
      const bTime = new Date(b.last_active_at || b.created_at).getTime()
      return bTime - aTime
    })

    // Apply limit
    results = results.slice(0, limit)

    console.log(`Returning ${results.length} activities`)

    // ============================================
    // RETURN SUCCESS
    // ============================================

    return new Response(
      JSON.stringify({
        success: true,
        data: results,
        count: results.length,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error: any) {
    console.error('GET_NEARBY_ACTIVITIES UNHANDLED ERROR:', error.message, error.stack)
    return errorResponse('Internal error: ' + error.message, 500)
  }
})
