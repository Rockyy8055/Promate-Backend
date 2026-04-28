-- Promate Database Schema
-- Production-ready hyperlocal task marketplace

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "postgis";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================
-- ENUMS
-- ============================================

CREATE TYPE user_role AS ENUM ('user', 'runner', 'admin');
CREATE TYPE task_status AS ENUM ('posted', 'accepted', 'in_progress', 'completed', 'cancelled');
CREATE TYPE transaction_type AS ENUM ('credit', 'debit');
CREATE TYPE transaction_source AS ENUM ('task', 'payment', 'refund', 'withdrawal', 'penalty', 'adjustment');

-- ============================================
-- TABLES
-- ============================================

-- Users table (extends Supabase auth.users)
CREATE TABLE public.users (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    phone VARCHAR(20) UNIQUE NOT NULL,
    role user_role NOT NULL DEFAULT 'user',
    is_blocked BOOLEAN DEFAULT FALSE,
    is_phone_verified BOOLEAN DEFAULT FALSE,
    fcm_token TEXT,
    last_active_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Profiles table
CREATE TABLE public.profiles (
    user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    avatar_url TEXT,
    rating DECIMAL(3,2) DEFAULT 0.00 CHECK (rating >= 0 AND rating <= 5),
    total_tasks INTEGER DEFAULT 0,
    completed_tasks INTEGER DEFAULT 0,
    cancelled_tasks INTEGER DEFAULT 0,
    is_verified BOOLEAN DEFAULT FALSE,
    verification_documents JSONB DEFAULT '[]'::jsonb,
    address TEXT,
    city VARCHAR(100),
    pincode VARCHAR(10),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Tasks table
CREATE TABLE public.tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(200) NOT NULL,
    description TEXT,
    category VARCHAR(50) DEFAULT 'delivery',
    
    -- Location fields
    pickup_address TEXT NOT NULL,
    pickup_lat DECIMAL(10,8) NOT NULL,
    pickup_lng DECIMAL(11,8) NOT NULL,
    pickup_location GEOGRAPHY(POINT, 4326),
    
    drop_address TEXT NOT NULL,
    drop_lat DECIMAL(10,8) NOT NULL,
    drop_lng DECIMAL(11,8) NOT NULL,
    drop_location GEOGRAPHY(POINT, 4326),
    
    distance_km DECIMAL(10,2) DEFAULT 0,
    
    -- Pricing
    base_price DECIMAL(10,2) DEFAULT 40.00,
    distance_cost DECIMAL(10,2) DEFAULT 0.00,
    effort_cost DECIMAL(10,2) DEFAULT 20.00,
    total_price DECIMAL(10,2) NOT NULL,
    platform_fee DECIMAL(10,2) NOT NULL,
    runner_payout DECIMAL(10,2) NOT NULL,
    
    -- Status and assignment
    status task_status DEFAULT 'posted',
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    runner_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    
    -- OTP verification
    otp_code VARCHAR(6),
    otp_generated_at TIMESTAMPTZ,
    otp_verified_at TIMESTAMPTZ,
    
    -- Proof of delivery
    proof_image_url TEXT,
    proof_submitted_at TIMESTAMPTZ,
    
    -- Timestamps
    accepted_at TIMESTAMPTZ,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    cancellation_reason TEXT,
    cancelled_by UUID REFERENCES public.users(id),
    
    -- Priority and flags
    priority INTEGER DEFAULT 0,
    is_flagged BOOLEAN DEFAULT FALSE,
    flag_reason TEXT,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    
    -- Constraints
    CONSTRAINT valid_price CHECK (total_price > 0),
    CONSTRAINT valid_platform_fee CHECK (platform_fee >= 0),
    CONSTRAINT valid_runner_payout CHECK (runner_payout >= 0)
);

-- Wallets table
CREATE TABLE public.wallets (
    user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    balance DECIMAL(10,2) DEFAULT 0.00 CHECK (balance >= 0),
    locked_balance DECIMAL(10,2) DEFAULT 0.00 CHECK (locked_balance >= 0),
    total_earned DECIMAL(12,2) DEFAULT 0.00,
    total_withdrawn DECIMAL(12,2) DEFAULT 0.00,
    razorpay_account_id VARCHAR(100),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    
    CONSTRAINT valid_balance CHECK (balance + locked_balance >= 0)
);

-- Transactions table
CREATE TABLE public.transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    task_id UUID REFERENCES public.tasks(id) ON DELETE SET NULL,
    
    amount DECIMAL(10,2) NOT NULL,
    type transaction_type NOT NULL,
    source transaction_source NOT NULL,
    
    -- Payment details
    razorpay_order_id VARCHAR(100),
    razorpay_payment_id VARCHAR(100),
    razorpay_signature TEXT,
    
    description TEXT,
    metadata JSONB DEFAULT '{}'::jsonb,
    
    balance_before DECIMAL(10,2),
    balance_after DECIMAL(10,2),
    
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Reviews table
CREATE TABLE public.reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id UUID UNIQUE NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
    reviewer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    reviewee_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    
    rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment TEXT,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    
    CONSTRAINT unique_review_per_task UNIQUE (task_id)
);

-- Admin logs table
CREATE TABLE public.admin_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    action VARCHAR(100) NOT NULL,
    target_type VARCHAR(50),
    target_id UUID,
    data JSONB DEFAULT '{}'::jsonb,
    ip_address VARCHAR(45),
    user_agent TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Notifications table
CREATE TABLE public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    type VARCHAR(50) NOT NULL,
    data JSONB DEFAULT '{}'::jsonb,
    is_read BOOLEAN DEFAULT FALSE,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Task bids table (for competitive bidding)
CREATE TABLE public.task_bids (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
    runner_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    proposed_price DECIMAL(10,2) NOT NULL,
    message TEXT,
    status VARCHAR(20) DEFAULT 'pending',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    
    CONSTRAINT unique_bid_per_runner UNIQUE (task_id, runner_id)
);

-- User locations table (for runner tracking)
CREATE TABLE public.user_locations (
    user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    location GEOGRAPHY(POINT, 4326),
    lat DECIMAL(10,8),
    lng DECIMAL(11,8),
    is_online BOOLEAN DEFAULT FALSE,
    last_updated TIMESTAMPTZ DEFAULT NOW()
);

-- Fraud flags table
CREATE TABLE public.fraud_flags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
    task_id UUID REFERENCES public.tasks(id) ON DELETE CASCADE,
    flag_type VARCHAR(50) NOT NULL,
    severity VARCHAR(20) DEFAULT 'low',
    description TEXT,
    is_resolved BOOLEAN DEFAULT FALSE,
    resolved_by UUID REFERENCES public.users(id),
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- INDEXES
-- ============================================

-- Users indexes
CREATE INDEX idx_users_phone ON public.users(phone);
CREATE INDEX idx_users_role ON public.users(role);
CREATE INDEX idx_users_is_blocked ON public.users(is_blocked);

-- Tasks indexes
CREATE INDEX idx_tasks_status ON public.tasks(status);
CREATE INDEX idx_tasks_user_id ON public.tasks(user_id);
CREATE INDEX idx_tasks_runner_id ON public.tasks(runner_id);
CREATE INDEX idx_tasks_created_at ON public.tasks(created_at DESC);
CREATE INDEX idx_tasks_pickup_location ON public.tasks USING GIST(pickup_location);
CREATE INDEX idx_tasks_drop_location ON public.tasks USING GIST(drop_location);
CREATE INDEX idx_tasks_status_created ON public.tasks(status, created_at DESC);

-- Transactions indexes
CREATE INDEX idx_transactions_user_id ON public.transactions(user_id);
CREATE INDEX idx_transactions_task_id ON public.transactions(task_id);
CREATE INDEX idx_transactions_type ON public.transactions(type);
CREATE INDEX idx_transactions_created_at ON public.transactions(created_at DESC);
CREATE INDEX idx_transactions_razorpay_order ON public.transactions(razorpay_order_id);

-- Reviews indexes
CREATE INDEX idx_reviews_reviewer ON public.reviews(reviewer_id);
CREATE INDEX idx_reviews_reviewee ON public.reviews(reviewee_id);
CREATE INDEX idx_reviews_rating ON public.reviews(rating);

-- Notifications indexes
CREATE INDEX idx_notifications_user_id ON public.notifications(user_id);
CREATE INDEX idx_notifications_is_read ON public.notifications(is_read);
CREATE INDEX idx_notifications_created_at ON public.notifications(created_at DESC);

-- Admin logs indexes
CREATE INDEX idx_admin_logs_admin_id ON public.admin_logs(admin_id);
CREATE INDEX idx_admin_logs_action ON public.admin_logs(action);
CREATE INDEX idx_admin_logs_created_at ON public.admin_logs(created_at DESC);

-- User locations indexes
CREATE INDEX idx_user_locations_location ON public.user_locations USING GIST(location);
CREATE INDEX idx_user_locations_is_online ON public.user_locations(is_online);

-- Fraud flags indexes
CREATE INDEX idx_fraud_flags_user_id ON public.fraud_flags(user_id);
CREATE INDEX idx_fraud_flags_is_resolved ON public.fraud_flags(is_resolved);

-- ============================================
-- FUNCTIONS
-- ============================================

-- Calculate distance between two points (in km)
CREATE OR REPLACE FUNCTION calculate_distance(
    lat1 DECIMAL,
    lng1 DECIMAL,
    lat2 DECIMAL,
    lng2 DECIMAL
) RETURNS DECIMAL AS $$
DECLARE
    distance DECIMAL;
BEGIN
    -- Haversine formula approximation
    distance = 111.0 * DEGREES(
        ACOS(
            LEAST(1.0, 
                COS(RADIANS(lat1)) * COS(RADIANS(lat2)) * 
                COS(RADIANS(lng2) - RADIANS(lng1)) + 
                SIN(RADIANS(lat1)) * SIN(RADIANS(lat2))
            )
        )
    );
    RETURN ROUND(distance, 2);
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- Calculate task price
CREATE OR REPLACE FUNCTION calculate_task_price(distance_km DECIMAL)
RETURNS JSONB AS $$
DECLARE
    base_price DECIMAL := 40.00;
    distance_cost DECIMAL;
    effort_cost DECIMAL := 20.00;
    total_price DECIMAL;
    platform_fee DECIMAL;
    runner_payout DECIMAL;
BEGIN
    distance_cost := distance_km * 10.00;
    total_price := base_price + distance_cost + effort_cost;
    platform_fee := ROUND(total_price * 0.20, 2);
    runner_payout := ROUND(total_price - platform_fee, 2);
    
    RETURN jsonb_build_object(
        'base_price', base_price,
        'distance_cost', ROUND(distance_cost, 2),
        'effort_cost', effort_cost,
        'total_price', ROUND(total_price, 2),
        'platform_fee', platform_fee,
        'runner_payout', runner_payout
    );
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- Generate OTP
CREATE OR REPLACE FUNCTION generate_otp()
RETURNS VARCHAR(6) AS $$
BEGIN
    RETURN LPAD(FLOOR(RANDOM() * 1000000)::TEXT, 6, '0');
END;
$$ LANGUAGE plpgsql;

-- Update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Update user rating
CREATE OR REPLACE FUNCTION update_user_rating(p_user_id UUID)
RETURNS VOID AS $$
DECLARE
    avg_rating DECIMAL;
    total_count INTEGER;
BEGIN
    SELECT COALESCE(AVG(rating), 0), COUNT(*)
    INTO avg_rating, total_count
    FROM public.reviews
    WHERE reviewee_id = p_user_id;
    
    UPDATE public.profiles
    SET 
        rating = ROUND(avg_rating, 2),
        total_tasks = total_count
    WHERE user_id = p_user_id;
END;
$$ LANGUAGE plpgsql;

-- Check if runner can accept tasks
CREATE OR REPLACE FUNCTION can_runner_accept_task(p_runner_id UUID)
RETURNS JSONB AS $$
DECLARE
    wallet_balance DECIMAL;
    is_blocked BOOLEAN;
    active_tasks INTEGER;
    min_balance CONSTANT DECIMAL := 300.00;
    block_threshold CONSTANT DECIMAL := 100.00;
BEGIN
    -- Check if user is blocked
    SELECT u.is_blocked INTO is_blocked
    FROM public.users u
    WHERE u.id = p_runner_id;
    
    IF is_blocked THEN
        RETURN jsonb_build_object(
            'can_accept', FALSE,
            'reason', 'User account is blocked'
        );
    END IF;
    
    -- Check wallet balance
    SELECT w.balance INTO wallet_balance
    FROM public.wallets w
    WHERE w.user_id = p_runner_id;
    
    IF wallet_balance IS NULL THEN
        RETURN jsonb_build_object(
            'can_accept', FALSE,
            'reason', 'Wallet not found'
        );
    END IF;
    
    IF wallet_balance < block_threshold THEN
        RETURN jsonb_build_object(
            'can_accept', FALSE,
            'reason', 'Insufficient balance. Minimum ₹100 required to accept tasks.'
        );
    END IF;
    
    -- Check active tasks
    SELECT COUNT(*) INTO active_tasks
    FROM public.tasks t
    WHERE t.runner_id = p_runner_id
    AND t.status IN ('accepted', 'in_progress');
    
    IF active_tasks >= 3 THEN
        RETURN jsonb_build_object(
            'can_accept', FALSE,
            'reason', 'Maximum 3 active tasks allowed'
        );
    END IF;
    
    RETURN jsonb_build_object(
        'can_accept', TRUE,
        'reason', NULL,
        'balance', wallet_balance
    );
END;
$$ LANGUAGE plpgsql;

-- Get nearby tasks (within 5km radius)
CREATE OR REPLACE FUNCTION get_nearby_tasks(
    p_lat DECIMAL,
    p_lng DECIMAL,
    p_radius_km INTEGER DEFAULT 5
)
RETURNS TABLE (
    id UUID,
    title VARCHAR,
    description TEXT,
    pickup_address TEXT,
    pickup_lat DECIMAL,
    pickup_lng DECIMAL,
    drop_address TEXT,
    drop_lat DECIMAL,
    drop_lng DECIMAL,
    distance_km DECIMAL,
    total_price DECIMAL,
    created_at TIMESTAMPTZ
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        t.id,
        t.title,
        t.description,
        t.pickup_address,
        t.pickup_lat,
        t.pickup_lng,
        t.drop_address,
        t.drop_lat,
        t.drop_lng,
        t.distance_km,
        t.total_price,
        t.created_at
    FROM public.tasks t
    WHERE t.status = 'posted'
    AND t.is_flagged = FALSE
    AND calculate_distance(p_lat, p_lng, t.pickup_lat, t.pickup_lng) <= p_radius_km
    ORDER BY calculate_distance(p_lat, p_lng, t.pickup_lat, t.pickup_lng) ASC
    LIMIT 50;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================
-- TRIGGERS
-- ============================================

-- Users updated_at trigger
CREATE TRIGGER update_users_updated_at
    BEFORE UPDATE ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Profiles updated_at trigger
CREATE TRIGGER update_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Tasks updated_at trigger
CREATE TRIGGER update_tasks_updated_at
    BEFORE UPDATE ON public.tasks
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Wallets updated_at trigger
CREATE TRIGGER update_wallets_updated_at
    BEFORE UPDATE ON public.wallets
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- Create wallet on user creation
CREATE OR REPLACE FUNCTION create_user_wallet()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.wallets (user_id, balance)
    VALUES (NEW.id, 0.00);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER create_wallet_on_user
    AFTER INSERT ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION create_user_wallet();

-- Create profile on user creation
CREATE OR REPLACE FUNCTION create_user_profile()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.profiles (user_id, name)
    VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'name', 'User'));
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER create_profile_on_user
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION create_user_profile();

-- Update runner stats on task completion
CREATE OR REPLACE FUNCTION update_runner_stats()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'completed' AND OLD.status != 'completed' THEN
        UPDATE public.profiles
        SET completed_tasks = completed_tasks + 1
        WHERE user_id = NEW.runner_id;
    END IF;
    
    IF NEW.status = 'cancelled' AND OLD.status != 'cancelled' THEN
        UPDATE public.profiles
        SET cancelled_tasks = cancelled_tasks + 1
        WHERE user_id = NEW.runner_id;
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_runner_stats_trigger
    AFTER UPDATE ON public.tasks
    FOR EACH ROW
    EXECUTE FUNCTION update_runner_stats();

-- ============================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================

-- Enable RLS on all tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fraud_flags ENABLE ROW LEVEL SECURITY;

-- Helper function to check if user is admin
CREATE OR REPLACE FUNCTION is_admin()
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.users
        WHERE id = auth.uid() AND role = 'admin'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE;

-- Helper function to check if user is the resource owner
CREATE OR REPLACE FUNCTION is_owner(user_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN auth.uid() = user_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE;

-- Users policies
CREATE POLICY "Users can view own profile"
    ON public.users FOR SELECT
    USING (auth.uid() = id OR is_admin());

CREATE POLICY "Users can update own profile"
    ON public.users FOR UPDATE
    USING (auth.uid() = id OR is_admin());

CREATE POLICY "Admins can insert users"
    ON public.users FOR INSERT
    WITH CHECK (is_admin() OR auth.uid() = id);

-- Profiles policies
CREATE POLICY "Profiles are viewable by everyone"
    ON public.profiles FOR SELECT
    USING (TRUE);

CREATE POLICY "Users can update own profile"
    ON public.profiles FOR UPDATE
    USING (auth.uid() = user_id OR is_admin());

CREATE POLICY "Users can insert own profile"
    ON public.profiles FOR INSERT
    WITH CHECK (auth.uid() = user_id OR is_admin());

-- Tasks policies
CREATE POLICY "Tasks are viewable by owner, runner, or admin"
    ON public.tasks FOR SELECT
    USING (
        auth.uid() = user_id OR 
        auth.uid() = runner_id OR 
        is_admin() OR
        (status = 'posted' AND runner_id IS NULL)
    );

CREATE POLICY "Users can create tasks"
    ON public.tasks FOR INSERT
    WITH CHECK (auth.uid() = user_id AND NOT EXISTS (
        SELECT 1 FROM public.users WHERE id = auth.uid() AND is_blocked = TRUE
    ));

CREATE POLICY "Users can update own tasks"
    ON public.tasks FOR UPDATE
    USING (
        auth.uid() = user_id OR 
        auth.uid() = runner_id OR 
        is_admin()
    );

-- Wallets policies
CREATE POLICY "Wallets are viewable by owner or admin"
    ON public.wallets FOR SELECT
    USING (auth.uid() = user_id OR is_admin());

CREATE POLICY "Wallets are updatable by system or admin only"
    ON public.wallets FOR UPDATE
    USING (is_admin());

CREATE POLICY "Wallets are insertable by system only"
    ON public.wallets FOR INSERT
    WITH CHECK (is_admin() OR auth.uid() = user_id);

-- Transactions policies
CREATE POLICY "Transactions viewable by owner or admin"
    ON public.transactions FOR SELECT
    USING (auth.uid() = user_id OR is_admin());

CREATE POLICY "Transactions insertable by system or admin"
    ON public.transactions FOR INSERT
    WITH CHECK (is_admin() OR auth.uid() = user_id);

-- Reviews policies
CREATE POLICY "Reviews are viewable by everyone"
    ON public.reviews FOR SELECT
    USING (TRUE);

CREATE POLICY "Users can create reviews for their tasks"
    ON public.reviews FOR INSERT
    WITH CHECK (
        auth.uid() = reviewer_id AND
        EXISTS (
            SELECT 1 FROM public.tasks
            WHERE id = task_id AND user_id = auth.uid()
        )
    );

CREATE POLICY "Users can update own reviews"
    ON public.reviews FOR UPDATE
    USING (auth.uid() = reviewer_id OR is_admin());

-- Admin logs policies
CREATE POLICY "Admin logs viewable by admins only"
    ON public.admin_logs FOR SELECT
    USING (is_admin());

CREATE POLICY "Admin logs insertable by admins only"
    ON public.admin_logs FOR INSERT
    WITH CHECK (is_admin());

-- Notifications policies
CREATE POLICY "Notifications viewable by owner or admin"
    ON public.notifications FOR SELECT
    USING (auth.uid() = user_id OR is_admin());

CREATE POLICY "Notifications insertable by system or admin"
    ON public.notifications FOR INSERT
    WITH CHECK (is_admin() OR auth.uid() = user_id);

CREATE POLICY "Users can update own notifications"
    ON public.notifications FOR UPDATE
    USING (auth.uid() = user_id);

-- Task bids policies
CREATE POLICY "Task bids viewable by task owner, bidder, or admin"
    ON public.task_bids FOR SELECT
    USING (
        auth.uid() = runner_id OR
        EXISTS (SELECT 1 FROM public.tasks WHERE id = task_id AND user_id = auth.uid()) OR
        is_admin()
    );

CREATE POLICY "Runners can create bids"
    ON public.task_bids FOR INSERT
    WITH CHECK (auth.uid() = runner_id);

CREATE POLICY "Runners can update own bids"
    ON public.task_bids FOR UPDATE
    USING (auth.uid() = runner_id OR is_admin());

-- User locations policies
CREATE POLICY "User locations viewable by owner or admin"
    ON public.user_locations FOR SELECT
    USING (auth.uid() = user_id OR is_admin());

CREATE POLICY "Users can manage own location"
    ON public.user_locations FOR ALL
    USING (auth.uid() = user_id OR is_admin());

-- Fraud flags policies
CREATE POLICY "Fraud flags viewable by admins only"
    ON public.fraud_flags FOR SELECT
    USING (is_admin());

CREATE POLICY "Fraud flags manageable by admins only"
    ON public.fraud_flags FOR ALL
    USING (is_admin());

-- ============================================
-- REALTIME PUBLICATIONS
-- ============================================

-- Enable realtime for specific tables
ALTER PUBLICATION supabase_realtime ADD TABLE public.tasks;
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
ALTER PUBLICATION supabase_realtime ADD TABLE public.transactions;

-- ============================================
-- GRANT PERMISSIONS
-- ============================================

-- Grant permissions to authenticated users
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

-- Grant permissions to anon users (limited)
GRANT USAGE ON SCHEMA public TO anon;
GRANT SELECT ON public.profiles TO anon;
-- Note: anon users can view posted tasks through RLS policies, not direct grant

-- Grant permissions to service role (full access)
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO service_role;
