# Promate Backend

A production-ready backend for a hyperlocal task marketplace app built with Supabase.

## 🚀 Features

- **User Roles**: User (posts tasks), Runner (accepts tasks), Admin
- **OTP Authentication**: Phone-based authentication via Supabase Auth
- **Task Management**: Create, accept, start, complete, cancel tasks
- **Price Calculation**: Automatic pricing based on distance
- **Wallet System**: Balance management with Razorpay integration
- **Real-time Updates**: Task status changes via Supabase Realtime
- **Anti-fraud System**: OTP verification, fraud flags, penalties
- **Admin Panel**: Full administrative control

## 📋 Prerequisites

- [Supabase CLI](https://supabase.com/docs/guides/cli)
- [Deno](https://deno.land/) (for Edge Functions)
- [Razorpay Account](https://razorpay.com/) (for payments)

## 🛠️ Setup

### 1. Install Supabase CLI

```bash
npm install -g supabase
```

### 2. Login to Supabase

```bash
supabase login
```

### 3. Create a new Supabase project

```bash
supabase projects create promate --region ap-south-1
```

Or use the [Supabase Dashboard](https://supabase.com/dashboard) to create a project.

### 4. Link your project

```bash
supabase link --project-ref <your-project-ref>
```

### 5. Set environment secrets

```bash
supabase secrets set RAZORPAY_KEY_ID=your_key_id
supabase secrets set RAZORPAY_KEY_SECRET=your_key_secret
```

### 6. Push database migrations

```bash
supabase db push
```

### 7. Deploy Edge Functions

```bash
supabase functions deploy --all
```

## 🔐 Environment Variables

Set these in your Supabase project settings (Dashboard > Settings > API):

| Variable | Description | Required |
|----------|-------------|----------|
| `SUPABASE_URL` | Your Supabase project URL | ✅ |
| `SUPABASE_ANON_KEY` | Public anon key | ✅ |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key (keep secret!) | ✅ |
| `RAZORPAY_KEY_ID` | Razorpay API Key ID | ✅ |
| `RAZORPAY_KEY_SECRET` | Razorpay API Key Secret | ✅ |

## 📁 Project Structure

```
promate-backend/
├── supabase/
│   ├── config.toml              # Supabase configuration
│   ├── migrations/
│   │   └── 20240101000000_initial_schema.sql
│   ├── functions/
│   │   ├── _shared/             # Shared utilities
│   │   │   ├── cors.ts
│   │   │   ├── supabase.ts
│   │   │   ├── pricing.ts
│   │   │   ├── notifications.ts
│   │   │   └── razorpay.ts
│   │   ├── calculate_price/
│   │   ├── create_task/
│   │   ├── accept_task/
│   │   ├── start_task/
│   │   ├── complete_task/
│   │   ├── cancel_task/
│   │   ├── get_nearby_tasks/
│   │   ├── razorpay_create_order/
│   │   ├── razorpay_verify/
│   │   ├── wallet_recharge/
│   │   ├── wallet_withdraw/
│   │   ├── admin_get_users/
│   │   ├── admin_get_tasks/
│   │   ├── admin_block_user/
│   │   ├── admin_wallet_adjust/
│   │   ├── admin_get_transactions/
│   │   └── admin_get_dashboard/
│   └── seed.sql
└── README.md
```

## 📡 API Endpoints

### Public Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/functions/v1/calculate_price` | POST | Calculate task price |

### User Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/functions/v1/create_task` | POST | Create a new task |
| `/functions/v1/cancel_task` | POST | Cancel a task |
| `/functions/v1/wallet_recharge` | POST | Initiate wallet recharge |

### Runner Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/functions/v1/get_nearby_tasks` | GET/POST | Get tasks within 5km |
| `/functions/v1/accept_task` | POST | Accept a task |
| `/functions/v1/start_task` | POST | Start working on task |
| `/functions/v1/complete_task` | POST | Complete task with OTP |
| `/functions/v1/wallet_withdraw` | POST | Request withdrawal |

### Payment Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/functions/v1/razorpay_create_order` | POST | Create Razorpay order |
| `/functions/v1/razorpay_verify` | POST | Verify payment signature |

### Admin Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/functions/v1/admin_get_dashboard` | GET | Dashboard statistics |
| `/functions/v1/admin_get_users` | GET | List all users |
| `/functions/v1/admin_get_tasks` | GET | List all tasks |
| `/functions/v1/admin_get_transactions` | GET | List transactions |
| `/functions/v1/admin_block_user` | POST | Block/unblock user |
| `/functions/v1/admin_wallet_adjust` | POST | Adjust wallet balance |

## 💰 Pricing Formula

```
base_price = ₹40
distance_cost = km × ₹10
effort_cost = ₹20
total_price = base_price + distance_cost + effort_cost

platform_fee = 20% of total_price
runner_payout = total_price - platform_fee
```

## 🔄 Task Flow

```
1. User creates task → status: posted
2. Runner accepts task → status: accepted, OTP generated
3. Runner starts task → status: in_progress
4. User shares OTP after delivery
5. Runner submits OTP → status: completed, payment processed
```

### Cancellation Rules

- **User cancels**: No penalty
- **Runner cancels (accepted)**: No penalty
- **Runner cancels (in_progress)**: ₹50 penalty

## 🔒 Security Features

### Row Level Security (RLS)

- Users can only access their own data
- Runners can view posted tasks
- Admins have full access

### Anti-fraud Measures

- OTP verification for task completion
- Locked balance for active tasks
- Fraud flags for suspicious activity
- Invalid OTP attempt logging
- Cancellation pattern tracking

### Wallet Rules

- Runner minimum balance: ₹300
- Block threshold: ₹100 (cannot accept tasks below this)
- Maximum withdrawal: ₹10,000 per transaction
- Maximum recharge: ₹50,000 per transaction

## 📱 Authentication

### Phone OTP Login (Supabase Auth)

```javascript
// Send OTP
const { data, error } = await supabase.auth.signInWithOtp({
  phone: '+919876543210'
})

// Verify OTP
const { data, error } = await supabase.auth.verifyOtp({
  phone: '+919876543210',
  token: '123456',
  type: 'sms'
})
```

## 🔔 Realtime Subscriptions

```javascript
// Subscribe to task updates
const channel = supabase
  .channel('task-updates')
  .on('postgres_changes', {
    event: '*',
    schema: 'public',
    table: 'tasks',
    filter: `user_id=eq.${userId}`
  }, (payload) => {
    console.log('Task updated:', payload)
  })
  .subscribe()
```

## 🧪 Testing

### Local Development

```bash
# Start local Supabase
supabase start

# Serve functions locally
supabase functions serve --env-file .env.local

# Run tests
supabase test
```

### API Testing with cURL

```bash
# Calculate price
curl -X POST https://your-project.supabase.co/functions/v1/calculate_price \
  -H "Content-Type: application/json" \
  -d '{"pickup_lat":12.9716,"pickup_lng":77.5946,"drop_lat":12.9352,"drop_lng":77.6245}'

# Create task (authenticated)
curl -X POST https://your-project.supabase.co/functions/v1/create_task \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Deliver package",
    "description": "Small electronics item",
    "pickup_address": "MG Road, Bangalore",
    "pickup_lat": 12.9716,
    "pickup_lng": 77.5946,
    "drop_address": "Indiranagar, Bangalore",
    "drop_lat": 12.9352,
    "drop_lng": 77.6245
  }'
```

## 🚢 Deployment

### Production Deployment

1. **Set production secrets**:
```bash
supabase secrets set --project-ref your-project-ref \
  RAZORPAY_KEY_ID=your_production_key \
  RAZORPAY_KEY_SECRET=your_production_secret
```

2. **Deploy migrations**:
```bash
supabase db push --project-ref your-project-ref
```

3. **Deploy functions**:
```bash
supabase functions deploy --project-ref your-project-ref --all
```

### Database Backups

Enable Point-in-Time Recovery (PITR) in Supabase Dashboard:
Settings > Database > Point-in-Time Recovery

## 📊 Monitoring

### View Logs

```bash
# Function logs
supabase functions logs --project-ref your-project-ref

# Database logs
supabase db logs --project-ref your-project-ref
```

### Dashboard Metrics

Access in Supabase Dashboard:
- Reports > Usage
- Logs > API
- Logs > Postgres

## 🔧 Troubleshooting

### Common Issues

1. **RLS Policy Blocking Access**
   - Check user authentication
   - Verify user role in `users` table
   - Test with `auth.uid()` in policies

2. **Edge Function Timeout**
   - Functions have 150s timeout limit
   - Optimize database queries
   - Use connection pooling

3. **Razorpay Verification Failed**
   - Verify `RAZORPAY_KEY_SECRET` is correct
   - Check signature generation
   - Ensure order_id matches

## 📄 License

MIT License

## 🤝 Contributing

1. Fork the repository
2. Create feature branch
3. Commit changes
4. Push to branch
5. Open Pull Request

## 📞 Support

- GitHub Issues: For bug reports
- Supabase Discord: Community support
- Email: support@promate.app
