-- Auth triggers and additional functions for Promate

-- ============================================
-- AUTH TRIGGERS
-- ============================================

-- Function to handle new user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  -- Insert into users table
  INSERT INTO public.users (id, phone, role, is_phone_verified)
  VALUES (
    NEW.id,
    COALESCE(NEW.phone, ''),
    COALESCE(NEW.raw_user_meta_data->>'role', 'user')::user_role,
    NEW.phone IS NOT NULL
  )
  ON CONFLICT (id) DO NOTHING;
  
  -- Insert into profiles table
  INSERT INTO public.profiles (user_id, name)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'name', 'User')
  )
  ON CONFLICT (user_id) DO NOTHING;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Create trigger for new user signup
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================
-- ADDITIONAL DATABASE FUNCTIONS
-- ============================================

-- Get transaction statistics
CREATE OR REPLACE FUNCTION get_transaction_stats()
RETURNS JSONB AS $$
DECLARE
  result JSONB;
BEGIN
  SELECT jsonb_build_object(
    'total_credits', COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'credit'), 0),
    'total_debits', COALESCE((SELECT SUM(amount) FROM transactions WHERE type = 'debit'), 0),
    'total_payments', COALESCE((SELECT SUM(amount) FROM transactions WHERE source = 'payment'), 0),
    'total_task_payouts', COALESCE((SELECT SUM(amount) FROM transactions WHERE source = 'task' AND type = 'credit'), 0),
    'total_withdrawals', COALESCE((SELECT SUM(amount) FROM transactions WHERE source = 'withdrawal'), 0),
    'total_penalties', COALESCE((SELECT SUM(amount) FROM transactions WHERE source = 'penalty'), 0)
  ) INTO result;
  
  RETURN result;
END;
$$ LANGUAGE plpgsql STABLE;

-- Get runner statistics
CREATE OR REPLACE FUNCTION get_runner_stats(p_runner_id UUID)
RETURNS JSONB AS $$
DECLARE
  result JSONB;
BEGIN
  SELECT jsonb_build_object(
    'total_tasks', COALESCE((SELECT COUNT(*) FROM tasks WHERE runner_id = p_runner_id), 0),
    'completed_tasks', COALESCE((SELECT COUNT(*) FROM tasks WHERE runner_id = p_runner_id AND status = 'completed'), 0),
    'cancelled_tasks', COALESCE((SELECT COUNT(*) FROM tasks WHERE runner_id = p_runner_id AND status = 'cancelled'), 0),
    'total_earnings', COALESCE((SELECT SUM(runner_payout) FROM tasks WHERE runner_id = p_runner_id AND status = 'completed'), 0),
    'average_rating', COALESCE((SELECT AVG(rating) FROM reviews WHERE reviewee_id = p_runner_id), 0),
    'current_balance', COALESCE((SELECT balance FROM wallets WHERE user_id = p_runner_id), 0)
  ) INTO result;
  
  RETURN result;
END;
$$ LANGUAGE plpgsql STABLE;

-- Get user statistics
CREATE OR REPLACE FUNCTION get_user_stats(p_user_id UUID)
RETURNS JSONB AS $$
DECLARE
  result JSONB;
BEGIN
  SELECT jsonb_build_object(
    'total_tasks', COALESCE((SELECT COUNT(*) FROM tasks WHERE user_id = p_user_id), 0),
    'completed_tasks', COALESCE((SELECT COUNT(*) FROM tasks WHERE user_id = p_user_id AND status = 'completed'), 0),
    'active_tasks', COALESCE((SELECT COUNT(*) FROM tasks WHERE user_id = p_user_id AND status IN ('posted', 'accepted', 'in_progress')), 0),
    'total_spent', COALESCE((SELECT SUM(total_price) FROM tasks WHERE user_id = p_user_id AND status = 'completed'), 0),
    'average_rating', COALESCE((SELECT AVG(rating) FROM reviews WHERE reviewee_id = p_user_id), 0)
  ) INTO result;
  
  RETURN result;
END;
$$ LANGUAGE plpgsql STABLE;

-- Flag suspicious activity
CREATE OR REPLACE FUNCTION flag_suspicious_activity(
  p_user_id UUID,
  p_flag_type VARCHAR,
  p_description TEXT,
  p_task_id UUID DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
  flag_id UUID;
BEGIN
  INSERT INTO fraud_flags (user_id, task_id, flag_type, description)
  VALUES (p_user_id, p_task_id, p_flag_type, p_description)
  RETURNING id INTO flag_id;
  
  -- Auto-block user if too many flags
  IF (SELECT COUNT(*) FROM fraud_flags WHERE user_id = p_user_id AND is_resolved = FALSE) >= 5 THEN
    UPDATE users SET is_blocked = TRUE WHERE id = p_user_id;
  END IF;
  
  RETURN flag_id;
END;
$$ LANGUAGE plpgsql;

-- Resolve fraud flag
CREATE OR REPLACE FUNCTION resolve_fraud_flag(
  p_flag_id UUID,
  p_resolved_by UUID
)
RETURNS BOOLEAN AS $$
BEGIN
  UPDATE fraud_flags
  SET 
    is_resolved = TRUE,
    resolved_by = p_resolved_by,
    resolved_at = NOW()
  WHERE id = p_flag_id;
  
  RETURN TRUE;
END;
$$ LANGUAGE plpgsql;

-- ============================================
-- VIEWS FOR COMMON QUERIES
-- ============================================

-- View for active tasks with details
CREATE OR REPLACE VIEW active_tasks_view AS
SELECT 
  t.id,
  t.title,
  t.description,
  t.category,
  t.pickup_address,
  t.pickup_lat,
  t.pickup_lng,
  t.drop_address,
  t.drop_lat,
  t.drop_lng,
  t.distance_km,
  t.total_price,
  t.runner_payout,
  t.status,
  t.priority,
  t.created_at,
  u.phone AS user_phone,
  p.name AS user_name,
  p.rating AS user_rating,
  r.phone AS runner_phone,
  rp.name AS runner_name,
  rp.rating AS runner_rating
FROM tasks t
LEFT JOIN users u ON t.user_id = u.id
LEFT JOIN profiles p ON t.user_id = p.user_id
LEFT JOIN users r ON t.runner_id = r.id
LEFT JOIN profiles rp ON t.runner_id = rp.user_id
WHERE t.status IN ('posted', 'accepted', 'in_progress');

-- View for runner leaderboard
CREATE OR REPLACE VIEW runner_leaderboard_view AS
SELECT 
  u.id,
  p.name,
  p.avatar_url,
  p.rating,
  p.completed_tasks,
  w.total_earned,
  RANK() OVER (ORDER BY p.completed_tasks DESC, p.rating DESC) as rank
FROM users u
JOIN profiles p ON u.id = p.user_id
JOIN wallets w ON u.id = w.user_id
WHERE u.role = 'runner'
AND u.is_blocked = FALSE
ORDER BY rank;

-- ============================================
-- INDEXES FOR VIEWS
-- ============================================

CREATE INDEX IF NOT EXISTS idx_tasks_status_runner 
ON tasks(status, runner_id) 
WHERE status IN ('posted', 'accepted', 'in_progress');

-- ============================================
-- GRANT PERMISSIONS
-- ============================================

GRANT SELECT ON active_tasks_view TO authenticated;
GRANT SELECT ON runner_leaderboard_view TO authenticated;

GRANT EXECUTE ON FUNCTION get_transaction_stats TO authenticated;
GRANT EXECUTE ON FUNCTION get_runner_stats TO authenticated;
GRANT EXECUTE ON FUNCTION get_user_stats TO authenticated;
GRANT EXECUTE ON FUNCTION flag_suspicious_activity TO service_role;
GRANT EXECUTE ON FUNCTION resolve_fraud_flag TO service_role;
