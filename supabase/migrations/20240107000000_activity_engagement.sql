-- Activity Posts Engagement & Live Presence Extension
-- Adds: last_active_at, join_count, view_count
-- NO CHANGES to existing core systems (tasks, wallets, auth, payments)

-- ============================================
-- ADD NEW COLUMNS TO activity_posts
-- ============================================

ALTER TABLE public.activity_posts
ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ DEFAULT NOW(),
ADD COLUMN IF NOT EXISTS join_count INTEGER DEFAULT 0,
ADD COLUMN IF NOT EXISTS view_count INTEGER DEFAULT 0;

-- ============================================
-- INDEXES FOR ENGAGEMENT QUERIES
-- ============================================

CREATE INDEX IF NOT EXISTS idx_activity_last_active ON public.activity_posts(last_active_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_join_count ON public.activity_posts(join_count DESC);

-- ============================================
-- UPDATE EXISTING ROWS WITH DEFAULTS
-- ============================================

UPDATE public.activity_posts
SET 
  last_active_at = COALESCE(last_active_at, created_at),
  join_count = COALESCE(join_count, 0),
  view_count = COALESCE(view_count, 0)
WHERE last_active_at IS NULL OR join_count IS NULL OR view_count IS NULL;

-- ============================================
-- UPDATE HELPER FUNCTION: GET NEARBY ACTIVITIES
-- ============================================

-- Drop old function first (return type changed)
DROP FUNCTION IF EXISTS public.get_nearby_activities(DOUBLE PRECISION, DOUBLE PRECISION, INTEGER);

CREATE OR REPLACE FUNCTION get_nearby_activities(
    p_lat DOUBLE PRECISION,
    p_lng DOUBLE PRECISION,
    p_radius_km INTEGER DEFAULT 2
)
RETURNS TABLE (
    id UUID,
    user_id UUID,
    text TEXT,
    category TEXT,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    location_name TEXT,
    expiry_time TIMESTAMPTZ,
    created_at TIMESTAMPTZ,
    last_active_at TIMESTAMPTZ,
    join_count INTEGER,
    view_count INTEGER,
    user_name TEXT,
    user_avatar_url TEXT,
    distance_meters DOUBLE PRECISION
) AS $$
DECLARE
    search_point GEOGRAPHY;
BEGIN
    search_point := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326);
    
    RETURN QUERY
    SELECT 
        ap.id,
        ap.user_id,
        ap.text,
        ap.category,
        ap.latitude,
        ap.longitude,
        ap.location_name,
        ap.expiry_time,
        ap.created_at,
        ap.last_active_at,
        ap.join_count,
        ap.view_count,
        p.name AS user_name,
        p.avatar_url AS user_avatar_url,
        ST_Distance(ap.location, search_point) AS distance_meters
    FROM public.activity_posts ap
    LEFT JOIN public.profiles p ON ap.user_id = p.user_id
    WHERE ap.expiry_time > NOW()
    AND ST_DWithin(ap.location, search_point, p_radius_km * 1000)
    ORDER BY ap.last_active_at DESC
    LIMIT 100;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================
-- GRANT PERMISSIONS
-- ============================================

GRANT EXECUTE ON FUNCTION get_nearby_activities TO authenticated;
GRANT EXECUTE ON FUNCTION get_nearby_activities TO anon;
