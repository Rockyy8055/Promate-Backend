-- Scheduled Cleanup for Expired Activity Posts
-- This runs automatically every hour to delete expired posts

-- ============================================
-- ENABLE PG_CRON EXTENSION
-- ============================================

CREATE EXTENSION IF NOT EXISTS pg_cron;

-- ============================================
-- SCHEDULE CLEANUP JOB
-- ============================================

-- Delete expired activities every hour
SELECT cron.schedule(
    'cleanup_expired_activities_hourly',
    '0 * * * *',  -- Run at minute 0 of every hour
    $job$
    DELETE FROM public.activity_posts WHERE expiry_time < NOW();
    $job$
);

-- ============================================
-- GRANT PERMISSIONS
-- ============================================

-- Ensure the cron job can delete from the table
GRANT DELETE ON public.activity_posts TO postgres;

-- ============================================
-- OPTIONAL: UNSCHEDULE (for removal)
-- ============================================
-- SELECT cron.unschedule('cleanup_expired_activities_hourly');
