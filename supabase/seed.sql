-- Seed data for Promate
-- Run this after the main schema migration

-- Insert default admin user (password: admin123 - change in production!)
-- Note: In production, use Supabase Auth to create users

-- Create extension for UUID generation
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Insert a test admin profile (will be created via auth in production)
-- This is just placeholder data - actual users created through Supabase Auth

-- Sample task statuses for reference
COMMENT ON TYPE task_status IS 'Task lifecycle: posted -> accepted -> in_progress -> completed OR cancelled';

-- Sample transaction types for reference
COMMENT ON TYPE transaction_type IS 'credit: money added, debit: money deducted';
COMMENT ON TYPE transaction_source IS 'Source of transaction: task completion, payment, refund, or withdrawal';
