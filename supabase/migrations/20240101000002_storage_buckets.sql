-- Storage buckets for Promate

-- ============================================
-- STORAGE BUCKETS
-- ============================================

-- Profile avatars bucket
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  true,
  5242880, -- 5MB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
) ON CONFLICT (id) DO NOTHING;

-- Task proof images bucket
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'task-proofs',
  'task-proofs',
  false,
  10485760, -- 10MB
  ARRAY['image/jpeg', 'image/png', 'image/webp']
) ON CONFLICT (id) DO NOTHING;

-- Verification documents bucket
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'verification-docs',
  'verification-docs',
  false,
  10485760, -- 10MB
  ARRAY['image/jpeg', 'image/png', 'application/pdf']
) ON CONFLICT (id) DO NOTHING;

-- ============================================
-- STORAGE POLICIES
-- ============================================

-- Avatars bucket policies
CREATE POLICY "Anyone can view avatars"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'avatars');

CREATE POLICY "Users can upload own avatar"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'avatars' 
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

CREATE POLICY "Users can update own avatar"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'avatars' 
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

CREATE POLICY "Users can delete own avatar"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'avatars' 
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

-- Task proofs bucket policies
CREATE POLICY "Task owner and runner can view proofs"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'task-proofs'
    AND (
      EXISTS (
        SELECT 1 FROM tasks 
        WHERE id::text = (storage.foldername(name))[1]
        AND (user_id = auth.uid() OR runner_id = auth.uid())
      )
      OR EXISTS (
        SELECT 1 FROM users WHERE id = auth.uid() AND role = 'admin'
      )
    )
  );

CREATE POLICY "Runners can upload task proofs"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'task-proofs'
    AND EXISTS (
      SELECT 1 FROM tasks 
      WHERE id::text = (storage.foldername(name))[1]
      AND runner_id = auth.uid()
    )
  );

-- Verification documents policies
CREATE POLICY "Admins can view verification docs"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'verification-docs'
    AND EXISTS (
      SELECT 1 FROM users WHERE id = auth.uid() AND role = 'admin'
    )
  );

CREATE POLICY "Users can upload own verification docs"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'verification-docs'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

-- ============================================
-- STORAGE FUNCTIONS
-- ============================================

-- Function to generate signed URL for task proof
CREATE OR REPLACE FUNCTION get_task_proof_url(
  p_task_id UUID,
  p_file_name TEXT
)
RETURNS TEXT AS $$
DECLARE
  url TEXT;
BEGIN
  -- Verify user has access to task
  IF NOT EXISTS (
    SELECT 1 FROM tasks 
    WHERE id = p_task_id 
    AND (user_id = auth.uid() OR runner_id = auth.uid())
  ) THEN
    RETURN NULL;
  END IF;
  
  -- Generate signed URL (valid for 1 hour)
  -- Note: This would typically be done via Supabase Storage API
  -- This is a placeholder for the concept
  url := 'SUPABASE_URL/storage/v1/object/sign/task-proofs/' || p_task_id || '/' || p_file_name;
  
  RETURN url;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
