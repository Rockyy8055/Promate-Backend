import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { corsHeaders, handleCors } from '../_shared/cors.ts'

// Global fallback - ALWAYS returns 200
function safeFallback(reason: string) {
  console.log('SAFE FALLBACK:', reason)
  return new Response(JSON.stringify({
    distance_km: 2,
    budget: 60,
    recommended: 100,
    priority: 140,
    platform_fee: 20,
    category: 'delivery',
    urgency: 'normal',
    fallback: true
  }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

// Haversine distance calculation
function calcDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371
  const dLat = (lat2 - lat1) * Math.PI / 180
  const dLng = (lng2 - lng1) * Math.PI / 180
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI/180) * Math.cos(lat2 * Math.PI/180) *
            Math.sin(dLng/2) * Math.sin(dLng/2)
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)) * 100) / 100
}

serve(async (req) => {
  console.log('=== STEP 1: Request received ===')
  
  const corsRes = handleCors(req)
  if (corsRes) return corsRes

  let body: any = {}
  
  try {
    const text = await req.text()
    console.log('STEP 2: Raw body:', text?.substring(0, 100))
    body = text ? JSON.parse(text) : {}
    console.log('STEP 2: Parsed body:', JSON.stringify(body))
  } catch (e) {
    console.log('ERROR: Parse failed')
    return safeFallback('parse_error')
  }

  const pickup_lat = Number(body.pickup_lat)
  const pickup_lng = Number(body.pickup_lng)
  const drop_lat = Number(body.drop_lat)
  const drop_lng = Number(body.drop_lng)
  const category = body.category || 'delivery'
  const urgency = body.urgency || 'normal'

  console.log('STEP 3: Coords:', pickup_lat, pickup_lng, drop_lat, drop_lng)

  if (isNaN(pickup_lat) || isNaN(pickup_lng) || isNaN(drop_lat) || isNaN(drop_lng)) {
    console.log('ERROR: Invalid coords')
    return safeFallback('invalid_coords')
  }

  let distanceKm = 2
  const API_KEY = Deno.env.get('GOOGLE_MAPS_API_KEY')
  console.log('STEP 4: API key exists:', !!API_KEY)

  if (body.use_google_maps && API_KEY) {
    try {
      console.log('STEP 5: Calling Google API')
      const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${pickup_lat},${pickup_lng}&destinations=${drop_lat},${drop_lng}&units=metric&key=${API_KEY}`
      const res = await fetch(url)
      console.log('STEP 6: Status:', res.status)
      
      if (res.ok) {
        const data = await res.json()
        console.log('STEP 7: Data status:', data?.status)
        const el = data?.rows?.[0]?.elements?.[0]
        if (data?.status === 'OK' && el?.status === 'OK' && el?.distance?.value) {
          distanceKm = el.distance.value / 1000
          console.log('STEP 8: Distance:', distanceKm)
        } else {
          distanceKm = calcDistance(pickup_lat, pickup_lng, drop_lat, drop_lng)
        }
      } else {
        distanceKm = calcDistance(pickup_lat, pickup_lng, drop_lat, drop_lng)
      }
    } catch (err) {
      console.log('ERROR: Google API failed')
      distanceKm = calcDistance(pickup_lat, pickup_lng, drop_lat, drop_lng)
    }
  } else {
    distanceKm = calcDistance(pickup_lat, pickup_lng, drop_lat, drop_lng)
  }

  console.log('STEP 9: Final distance:', distanceKm)

  const base = 40
  const distCost = Math.round(distanceKm * 10 * 100) / 100
  let effort = category === 'shopping' ? 20 : category === 'errand' ? 30 : 0
  let urgCost = urgency === 'priority' ? 20 : urgency === 'express' ? 40 : 0
  const raw = base + distCost + effort + urgCost
  const rec = Math.round(raw / 10) * 10
  const budget = Math.max(40, rec - 20)
  const priority = rec + 30
  const fee = Math.round(rec * 0.2 * 100) / 100

  const resp = {
    distance_km: Math.round(distanceKm * 100) / 100,
    budget, recommended: rec, priority,
    platform_fee: fee, category, urgency
  }

  console.log('STEP 10: Response:', JSON.stringify(resp))
  return new Response(JSON.stringify(resp), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
})
