# Promate API Documentation

## Base URL

```
https://your-project.supabase.co/functions/v1
```

## Authentication

All endpoints (except `calculate_price`) require JWT authentication via Supabase Auth.

```http
Authorization: Bearer <your-jwt-token>
```

## Response Format

All responses follow this format:

```json
{
  "success": true,
  "data": { ... }
}
```

Error responses:

```json
{
  "error": "Error type",
  "message": "Detailed error message"
}
```

---

## Public Endpoints

### Calculate Price

Calculate task price based on coordinates.

**POST** `/calculate_price`

**Request Body:**
```json
{
  "pickup_lat": 12.9716,
  "pickup_lng": 77.5946,
  "drop_lat": 12.9352,
  "drop_lng": 77.6245
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "distance_km": 4.5,
    "base_price": 40,
    "distance_cost": 45,
    "effort_cost": 20,
    "total_price": 105,
    "platform_fee": 21,
    "runner_payout": 84
  }
}
```

---

## User Endpoints

### Create Task

Create a new task.

**POST** `/create_task`

**Request Body:**
```json
{
  "title": "Deliver package",
  "description": "Small electronics item",
  "category": "delivery",
  "pickup_address": "MG Road, Bangalore",
  "pickup_lat": 12.9716,
  "pickup_lng": 77.5946,
  "drop_address": "Indiranagar, Bangalore",
  "drop_lat": 12.9352,
  "drop_lng": 77.6245,
  "priority": 0
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "title": "Deliver package",
    "status": "posted",
    "total_price": 105,
    "created_at": "2024-01-01T00:00:00Z"
  }
}
```

### Cancel Task

Cancel an existing task.

**POST** `/cancel_task`

**Request Body:**
```json
{
  "task_id": "uuid",
  "reason": "Changed my mind"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "task": { ... },
    "penalty_applied": 0
  }
}
```

---

## Runner Endpoints

### Get Nearby Tasks

Get tasks within specified radius (default 5km).

**GET** `/get_nearby_tasks?lat=12.9716&lng=77.5946&radius_km=5`

**or POST:**

**Request Body:**
```json
{
  "lat": 12.9716,
  "lng": 77.5946,
  "radius_km": 5,
  "category": "delivery",
  "limit": 50
}
```

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "title": "Deliver package",
      "pickup_address": "MG Road",
      "total_price": 105,
      "runner_payout": 84,
      "distance_from_runner": 2.3,
      "created_at": "2024-01-01T00:00:00Z"
    }
  ],
  "count": 10
}
```

### Accept Task

Accept a posted task.

**POST** `/accept_task`

**Request Body:**
```json
{
  "task_id": "uuid"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "task": { ... },
    "otp": "123456"
  }
}
```

### Start Task

Mark task as in progress.

**POST** `/start_task`

**Request Body:**
```json
{
  "task_id": "uuid"
}
```

### Complete Task

Complete task with OTP verification.

**POST** `/complete_task`

**Request Body:**
```json
{
  "task_id": "uuid",
  "otp_code": "123456",
  "proof_image_url": "https://storage.url/proof.jpg"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "task": { ... },
    "payout": 84
  }
}
```

### Wallet Withdraw

Request withdrawal from wallet.

**POST** `/wallet_withdraw`

**Request Body:**
```json
{
  "amount": 500,
  "upi_id": "user@upi"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "transaction": { ... },
    "new_balance": 300,
    "message": "Withdrawal request submitted successfully"
  }
}
```

---

## Payment Endpoints

### Create Razorpay Order

Create order for wallet recharge.

**POST** `/razorpay_create_order`

**Request Body:**
```json
{
  "amount": 500,
  "purpose": "wallet_recharge"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "order_id": "order_xxx",
    "amount": 50000,
    "currency": "INR",
    "key_id": "rzp_test_xxx",
    "transaction_id": "uuid"
  }
}
```

### Verify Payment

Verify Razorpay payment and update wallet.

**POST** `/razorpay_verify`

**Request Body:**
```json
{
  "razorpay_order_id": "order_xxx",
  "razorpay_payment_id": "pay_xxx",
  "razorpay_signature": "signature_hash",
  "transaction_id": "uuid"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "transaction": { ... },
    "wallet_balance": 500,
    "amount_added": 500
  }
}
```

---

## Admin Endpoints

All admin endpoints require admin role.

### Get Dashboard Stats

**GET** `/admin_get_dashboard`

**Response:**
```json
{
  "success": true,
  "data": {
    "users": {
      "total": 1000,
      "runners": 200,
      "blocked": 5
    },
    "tasks": {
      "total": 5000,
      "posted": 50,
      "in_progress": 30,
      "completed": 4800,
      "cancelled": 120,
      "flagged": 10
    },
    "revenue": {
      "platform_fees": 50000,
      "total_deposits": 100000,
      "total_payouts": 80000
    },
    "flags": {
      "pending_fraud": 10,
      "pending_withdrawals": 5
    }
  }
}
```

### Get Users

**GET** `/admin_get_users?page=1&limit=20&role=runner&is_blocked=false&search=john`

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "phone": "+919876543210",
      "role": "runner",
      "is_blocked": false,
      "profiles": {
        "name": "John Doe",
        "rating": 4.5,
        "completed_tasks": 50
      },
      "wallets": {
        "balance": 500,
        "total_earned": 5000
      }
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 200,
    "total_pages": 10
  }
}
```

### Get Tasks

**GET** `/admin_get_tasks?page=1&status=completed&is_flagged=false`

### Block/Unblock User

**POST** `/admin_block_user`

**Request Body:**
```json
{
  "user_id": "uuid",
  "block": true,
  "reason": "Policy violation"
}
```

### Wallet Adjustment

**POST** `/admin_wallet_adjust`

**Request Body:**
```json
{
  "user_id": "uuid",
  "amount": 100,
  "type": "credit",
  "reason": "Refund for cancelled task"
}
```

---

## Database Tables

### users
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key (auth.users) |
| phone | VARCHAR | Phone number |
| role | ENUM | user, runner, admin |
| is_blocked | BOOLEAN | Account blocked status |
| created_at | TIMESTAMPTZ | Creation timestamp |

### profiles
| Column | Type | Description |
|--------|------|-------------|
| user_id | UUID | Foreign key to users |
| name | VARCHAR | Display name |
| rating | DECIMAL | Average rating (0-5) |
| total_tasks | INTEGER | Total completed tasks |
| is_verified | BOOLEAN | Runner verification status |

### tasks
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| title | VARCHAR | Task title |
| status | ENUM | posted, accepted, in_progress, completed, cancelled |
| total_price | DECIMAL | Total price |
| platform_fee | DECIMAL | 20% platform fee |
| runner_payout | DECIMAL | Runner earnings |
| user_id | UUID | Task owner |
| runner_id | UUID | Assigned runner |
| otp_code | VARCHAR | Completion OTP |

### wallets
| Column | Type | Description |
|--------|------|-------------|
| user_id | UUID | Foreign key to users |
| balance | DECIMAL | Available balance |
| locked_balance | DECIMAL | Locked for active tasks |
| total_earned | DECIMAL | Total earnings |

### transactions
| Column | Type | Description |
|--------|------|-------------|
| id | UUID | Primary key |
| user_id | UUID | Foreign key to users |
| amount | DECIMAL | Transaction amount |
| type | ENUM | credit, debit |
| source | ENUM | task, payment, refund, withdrawal, penalty, adjustment |

---

## Error Codes

| HTTP Code | Description |
|-----------|-------------|
| 400 | Bad Request - Invalid parameters |
| 401 | Unauthorized - Missing/invalid token |
| 403 | Forbidden - Insufficient permissions |
| 404 | Not Found - Resource doesn't exist |
| 500 | Internal Server Error |

---

## Webhooks (Future)

### Razorpay Webhook

Configure in Razorpay Dashboard to receive payment events:

```
POST /webhooks/razorpay
```

Events:
- `payment.authorized`
- `payment.failed`
- `refund.created`

---

## Rate Limits

Supabase Edge Functions have the following limits:
- 150 seconds timeout
- 500MB memory
- Rate limited per project

---

## SDK Usage

### JavaScript/TypeScript

```typescript
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

// Call Edge Function
const { data, error } = await supabase.functions.invoke('create_task', {
  body: {
    title: 'Deliver package',
    pickup_address: 'MG Road',
    pickup_lat: 12.9716,
    pickup_lng: 77.5946,
    drop_address: 'Indiranagar',
    drop_lat: 12.9352,
    drop_lng: 77.6245
  }
})
```

### Flutter

```dart
import 'package:supabase_flutter/supabase_flutter.dart';

await Supabase.initialize(
  url: SUPABASE_URL,
  anonKey: SUPABASE_ANON_KEY,
);

final response = await Supabase.instance.client.functions.invoke(
  'create_task',
  body: {
    'title': 'Deliver package',
    // ... other fields
  },
);
```
