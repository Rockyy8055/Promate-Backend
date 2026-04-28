# Promate Deployment Guide

## Prerequisites

1. Supabase account (https://supabase.com)
2. Razorpay account (https://razorpay.com)
3. Supabase CLI installed

## Step 1: Create Supabase Project

### Option A: Via Dashboard

1. Go to https://supabase.com/dashboard
2. Click "New Project"
3. Name: `promate`
4. Region: Choose closest to your users (e.g., `ap-south-1` for India)
5. Wait for project to be ready (~2 minutes)

### Option B: Via CLI

```bash
supabase projects create promate --region ap-south-1
```

## Step 2: Get Project Credentials

1. Go to Project Settings > API
2. Copy the following:
   - Project URL (`SUPABASE_URL`)
   - anon/public key (`SUPABASE_ANON_KEY`)
   - service_role key (`SUPABASE_SERVICE_ROLE_KEY`) - Keep this secret!

## Step 3: Link Project

```bash
supabase link --project-ref your-project-ref
```

## Step 4: Set Environment Secrets

### Via CLI

```bash
supabase secrets set RAZORPAY_KEY_ID=rzp_test_xxxxxxxx
supabase secrets set RAZORPAY_KEY_SECRET=your_razorpay_secret
```

### Via Dashboard

1. Go to Project Settings > Edge Functions
2. Add secrets:
   - `RAZORPAY_KEY_ID`
   - `RAZORPAY_KEY_SECRET`

## Step 5: Push Database Schema

```bash
supabase db push
```

This will run all migrations in `supabase/migrations/`.

## Step 6: Deploy Edge Functions

### Deploy All Functions

```bash
supabase functions deploy --all
```

### Deploy Individual Functions

```bash
supabase functions deploy calculate_price
supabase functions deploy create_task
supabase functions deploy accept_task
supabase functions deploy start_task
supabase functions deploy complete_task
supabase functions deploy cancel_task
supabase functions deploy get_nearby_tasks
supabase functions deploy razorpay_create_order
supabase functions deploy razorpay_verify
supabase functions deploy wallet_recharge
supabase functions deploy wallet_withdraw
supabase functions deploy admin_get_users
supabase functions deploy admin_get_tasks
supabase functions deploy admin_block_user
supabase functions deploy admin_wallet_adjust
supabase functions deploy admin_get_transactions
supabase functions deploy admin_get_dashboard
```

## Step 7: Configure Authentication

### Enable Phone Auth

1. Go to Authentication > Providers
2. Enable "Phone" provider
3. Configure SMS provider (Twilio, MessageBird, or Supabase's built-in)

### For Development

Enable test mode for OTP:
1. Go to Authentication > Providers > Phone
2. Enable "Test Mode"
3. Add test phone numbers and OTP codes

### Create Admin User

1. Go to Authentication > Users
2. Click "Add User" > "Create new user"
3. Enter phone number
4. After creation, run in SQL Editor:

```sql
UPDATE users SET role = 'admin' WHERE phone = '+919876543210';
```

## Step 8: Configure Storage

The storage buckets are created via migration. Verify:

1. Go to Storage
2. Confirm buckets exist:
   - `avatars` (public)
   - `task-proofs` (private)
   - `verification-docs` (private)

## Step 9: Configure Razorpay

### Create Razorpay Account

1. Sign up at https://razorpay.com
2. Complete KYC verification
3. Generate API keys:
   - Go to Settings > API Keys
   - Generate Test Keys for development
   - Generate Live Keys for production

### Configure Webhooks (Optional)

1. Go to Settings > Webhooks
2. Add webhook URL:
   ```
   https://your-project.supabase.co/functions/v1/webhook_razorpay
   ```
3. Select events:
   - `payment.authorized`
   - `payment.failed`
   - `refund.created`

## Step 10: Production Checklist

### Security

- [ ] Enable Row Level Security (RLS) - Done via migration
- [ ] Review RLS policies
- [ ] Set strong password policy
- [ ] Enable 2FA for admin accounts
- [ ] Restrict service_role key usage

### Database

- [ ] Enable Point-in-Time Recovery (PITR)
  - Go to Database > Backups
  - Enable PITR
- [ ] Configure connection pooling
  - Go to Settings > Database
  - Enable connection pooling

### Monitoring

- [ ] Set up alerts for:
  - High error rates
  - Database size limits
  - Bandwidth usage
- [ ] Configure log retention

### Rate Limiting

- [ ] Review Supabase rate limits
- [ ] Implement client-side rate limiting if needed

### CORS

- [ ] Configure allowed origins
  - Go to Settings > API
  - Add your app domains

## Step 11: Testing

### Test Authentication

```bash
# Send OTP
curl -X POST https://your-project.supabase.co/auth/v1/otp \
  -H "Content-Type: application/json" \
  -d '{"phone":"+919876543210"}'

# Verify OTP
curl -X POST https://your-project.supabase.co/auth/v1/verify \
  -H "Content-Type: application/json" \
  -d '{"phone":"+919876543210","token":"123456","type":"sms"}'
```

### Test Edge Functions

```bash
# Calculate price (public)
curl -X POST https://your-project.supabase.co/functions/v1/calculate_price \
  -H "Content-Type: application/json" \
  -d '{"pickup_lat":12.9716,"pickup_lng":77.5946,"drop_lat":12.9352,"drop_lng":77.6245}'

# Create task (authenticated)
curl -X POST https://your-project.supabase.co/functions/v1/create_task \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "Content-Type: application/json" \
  -d '{"title":"Test task","pickup_address":"MG Road","pickup_lat":12.9716,"pickup_lng":77.5946,"drop_address":"Indiranagar","drop_lat":12.9352,"drop_lng":77.6245}'
```

## Step 12: Monitoring & Maintenance

### View Logs

```bash
# Function logs
supabase functions logs

# Database logs
supabase db logs
```

### Monitor Usage

1. Go to Reports > Usage
2. Monitor:
   - Database size
   - Bandwidth
   - Edge Function invocations
   - Auth users

### Backup Strategy

1. PITR is enabled (recommended)
2. For additional backup:
   ```bash
   supabase db dump -f backup.sql
   ```

## Troubleshooting

### Edge Function Errors

```bash
# View detailed logs
supabase functions logs --function-name create_task

# Test locally
supabase functions serve create_task --env-file .env.local
```

### Database Issues

```sql
-- Check RLS policies
SELECT * FROM pg_policies WHERE tablename = 'tasks';

-- Check user permissions
SELECT * FROM auth.users;
SELECT * FROM public.users;
```

### Payment Issues

1. Verify Razorpay keys are correct
2. Check webhook logs in Razorpay dashboard
3. Verify signature generation

## Scaling Considerations

### Database

- Use connection pooling for high concurrency
- Consider read replicas for analytics
- Monitor slow queries

### Edge Functions

- Functions scale automatically
- Consider caching for frequently accessed data
- Optimize database queries

### Storage

- Use CDN for public assets
- Implement image optimization
- Set up lifecycle policies for old files

## Cost Estimation

### Supabase Pricing (as of 2024)

- Free tier: 500MB database, 1GB storage, 50K monthly active users
- Pro tier ($25/mo): 8GB database, 100GB storage, 100K MAU
- Team tier ($599/mo): For production workloads

### Razorpay Pricing

- 2% platform fee on transactions
- No setup fees
- GST applicable

## Support

- Supabase Discord: https://discord.supabase.com
- Supabase GitHub: https://github.com/supabase/supabase
- Razorpay Support: https://razorpay.com/support
