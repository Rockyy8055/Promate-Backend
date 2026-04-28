-- Activity Posts System for Real-time Map-based Activities
-- This is a NEW system that runs alongside the existing task system
-- DO NOT modify existing tables or functions

-- ============================================
-- ACTIVITY_POSTS TABLE
-- ============================================

CREATE TABLE public.activity_posts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    text TEXT NOT NULL CHECK (char_length(text) <= 100),
    category TEXT,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    location GEOGRAPHY(Point, 4326),
    location_name TEXT,
    expiry_time TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    
    CONSTRAINT valid_latitude CHECK (latitude >= -90 AND latitude <= 90),
    CONSTRAINT valid_longitude CHECK (longitude >= -180 AND longitude <= 180),
    CONSTRAINT valid_expiry CHECK (expiry_time > created_at)
);

-- ============================================
-- INDEXES (CRITICAL FOR PERFORMANCE)
-- ============================================

-- Spatial index for location-based queries
CREATE INDEX idx_activity_location ON public.activity_posts USING GIST(location);

-- Index for expiry-based filtering
CREATE INDEX idx_activity_expiry ON public.activity_posts(expiry_time);

-- Index for user's posts
CREATE INDEX idx_activity_user ON public.activity_posts(user_id);

-- Index for created_at (for ordering)
CREATE INDEX idx_activity_created ON public.activity_posts(created_at DESC);

-- ============================================
-- TRIGGER: AUTO-SET LOCATION POINT
-- ============================================

CREATE OR REPLACE FUNCTION set_activity_location()
RETURNS TRIGGER AS $$
BEGIN
    NEW.location := ST_SetSRID(ST_MakePoint(NEW.longitude, NEW.latitude), 4326);
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_set_activity_location
    BEFORE INSERT OR UPDATE ON public.activity_posts
    FOR EACH ROW
    EXECUTE FUNCTION set_activity_location();

-- ============================================
-- TRIGGER: UPDATE updated_at
-- ============================================

CREATE TRIGGER update_activity_posts_updated_at
    BEFORE UPDATE ON public.activity_posts
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- ============================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================

ALTER TABLE public.activity_posts ENABLE ROW LEVEL SECURITY;

-- Policy: Users can insert own posts (or via user_id in body for JWT bypass)
CREATE POLICY "Users can insert own activity posts"
    ON public.activity_posts FOR INSERT
    WITH CHECK (auth.uid() = user_id OR auth.uid() IS NOT NULL);

-- Policy: Anyone can view active (non-expired) posts
CREATE POLICY "Active posts are viewable by everyone"
    ON public.activity_posts FOR SELECT
    USING (expiry_time > NOW());

-- Policy: Users can view own posts (including expired)
CREATE POLICY "Users can view own posts including expired"
    ON public.activity_posts FOR SELECT
    USING (auth.uid() = user_id);

-- Policy: Users can delete own posts
CREATE POLICY "Users can delete own activity posts"
    ON public.activity_posts FOR DELETE
    USING (auth.uid() = user_id);

-- Policy: No updates for now (posts are immutable after creation)
-- Can be added later if needed

-- ============================================
-- REALTIME ENABLEMENT
-- ============================================

ALTER PUBLICATION supabase_realtime ADD TABLE public.activity_posts;

-- ============================================
-- GRANT PERMISSIONS
-- ============================================

GRANT ALL ON public.activity_posts TO authenticated;
GRANT ALL ON public.activity_posts TO service_role;
GRANT SELECT ON public.activity_posts TO anon;

-- ============================================
-- HELPER FUNCTION: GET NEARBY ACTIVITIES
-- ============================================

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
        p.name AS user_name,
        p.avatar_url AS user_avatar_url,
        ST_Distance(ap.location, search_point) AS distance_meters
    FROM public.activity_posts ap
    LEFT JOIN public.profiles p ON ap.user_id = p.user_id
    WHERE ap.expiry_time > NOW()
    AND ST_DWithin(ap.location, search_point, p_radius_km * 1000)
    ORDER BY distance_meters ASC
    LIMIT 100;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================
-- CLEANUP FUNCTION (OPTIONAL SCHEDULED TASK)
-- ============================================

CREATE OR REPLACE FUNCTION cleanup_expired_activities()
RETURNS INTEGER AS $$
DECLARE
    deleted_count INTEGER;
BEGIN
    DELETE FROM public.activity_posts WHERE expiry_time < NOW();
    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    RETURN deleted_count;
END;
$$ LANGUAGE plpgsql;

-- Grant execute on helper functions
GRANT EXECUTE ON FUNCTION get_nearby_activities TO authenticated;
GRANT EXECUTE ON FUNCTION get_nearby_activities TO anon;
GRANT EXECUTE ON FUNCTION cleanup_expired_activities TO service_role;
