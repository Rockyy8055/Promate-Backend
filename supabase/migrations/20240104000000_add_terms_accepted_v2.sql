-- Add terms_accepted field to users table
-- This is a separate migration to avoid conflicts with existing migrations

-- Add columns if they don't exist
DO $$ 
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'terms_accepted') THEN
        ALTER TABLE public.users ADD COLUMN terms_accepted BOOLEAN DEFAULT FALSE;
    END IF;
    
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'terms_accepted_at') THEN
        ALTER TABLE public.users ADD COLUMN terms_accepted_at TIMESTAMPTZ;
    END IF;
END $$;

-- Create index for quick lookup
CREATE INDEX IF NOT EXISTS idx_users_terms_accepted ON public.users(terms_accepted);

-- Grant permissions
GRANT ALL ON public.users TO authenticated;
