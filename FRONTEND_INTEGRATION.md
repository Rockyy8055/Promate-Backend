# Promate Frontend Integration Guide

## Backend Status: ✅ DEPLOYED

Your backend is now live at:
- **Project URL**: `https://qxgutnkwoyzddyjfifxc.supabase.co`
- **Project Ref**: `qxgutnkwoyzddyjfifxc`

---

## 📱 Frontend Environment Configuration

Create/update your `.env` file in the frontend project:

```env
# Supabase Configuration
EXPO_PUBLIC_SUPABASE_URL=https://qxgutnkwoyzddyjfifxc.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_t9CO417hAFu-MfIfPzx4yw_Yqs3aMs0

# Razorpay Configuration
EXPO_PUBLIC_RAZORPAY_KEY_ID=rzp_test_SVS9yEFnBQEGdS

# Google Maps API Key
EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=AIzaSyAoH56km6pXm8S1HDBGMXS2oy326mvrocI
```

---

## 🔧 API Service Layer

Create this file in your frontend: `src/services/api.ts`

```typescript
import { supabase } from './supabase';

// ============================================
// TYPES
// ============================================

export interface Task {
  id: string;
  title: string;
  description?: string;
  category: string;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  drop_address: string;
  drop_lat: number;
  drop_lng: number;
  distance_km?: number;
  total_price: number;
  platform_fee: number;
  runner_payout: number;
  status: 'posted' | 'accepted' | 'in_progress' | 'completed' | 'cancelled';
  priority: number;
  otp_code?: string;
  proof_image_url?: string;
  user_id: string;
  runner_id?: string;
  created_at: string;
  accepted_at?: string;
  started_at?: string;
  completed_at?: string;
  cancelled_at?: string;
  cancellation_reason?: string;
  user_name?: string;
  runner_name?: string;
}

export interface Profile {
  user_id: string;
  name: string;
  avatar_url?: string;
  rating: number;
  total_tasks: number;
  completed_tasks: number;
  cancelled_tasks: number;
  is_verified: boolean;
}

export interface Wallet {
  user_id: string;
  balance: number;
  locked_balance: number;
  total_earned: number;
  total_withdrawn: number;
}

export interface Transaction {
  id: string;
  amount: number;
  type: 'credit' | 'debit';
  source: string;
  description?: string;
  balance_before?: number;
  balance_after?: number;
  created_at: string;
}

export interface Notification {
  id: string;
  title: string;
  message: string;
  type: string;
  data: any;
  is_read: boolean;
  created_at: string;
}

// ============================================
// EDGE FUNCTION CALLS
// ============================================

const callFunction = async (name: string, body?: any, method: string = 'POST') => {
  const { data, error } = await supabase.functions.invoke(name, {
    method: method as any,
    body: body,
  });
  
  if (error) throw error;
  return data;
};

// ============================================
// PRICE CALCULATION
// ============================================

export const calculatePrice = async (
  pickupLat: number,
  pickupLng: number,
  dropLat: number,
  dropLng: number
) => {
  return callFunction('calculate_price', {
    pickup_lat: pickupLat,
    pickup_lng: pickupLng,
    drop_lat: dropLat,
    drop_lng: dropLng,
  });
};

// ============================================
// TASK OPERATIONS
// ============================================

export const createTask = async (taskData: {
  title: string;
  description?: string;
  category?: string;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  drop_address: string;
  drop_lat: number;
  drop_lng: number;
  priority?: number;
}) => {
  return callFunction('create_task', taskData);
};

export const getNearbyTasks = async (
  lat: number,
  lng: number,
  radiusKm: number = 5,
  category?: string,
  limit: number = 50
) => {
  const params = new URLSearchParams({
    lat: lat.toString(),
    lng: lng.toString(),
    radius_km: radiusKm.toString(),
    limit: limit.toString(),
  });
  if (category) params.append('category', category);
  
  return callFunction('get_nearby_tasks', null, 'GET');
  // Or use body:
  // return callFunction('get_nearby_tasks', { lat, lng, radius_km: radiusKm, category, limit });
};

export const acceptTask = async (taskId: string) => {
  return callFunction('accept_task', { task_id: taskId });
};

export const startTask = async (taskId: string) => {
  return callFunction('start_task', { task_id: taskId });
};

export const completeTask = async (
  taskId: string,
  otpCode: string,
  proofImageUrl?: string
) => {
  return callFunction('complete_task', {
    task_id: taskId,
    otp_code: otpCode,
    proof_image_url: proofImageUrl,
  });
};

export const cancelTask = async (taskId: string, reason?: string) => {
  return callFunction('cancel_task', {
    task_id: taskId,
    reason: reason,
  });
};

// ============================================
// WALLET OPERATIONS
// ============================================

export const getWallet = async () => {
  const { data, error } = await supabase
    .from('wallets')
    .select('*')
    .single();
  
  if (error) throw error;
  return data as Wallet;
};

export const getTransactions = async (limit: number = 20) => {
  const { data, error } = await supabase
    .from('transactions')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  
  if (error) throw error;
  return data as Transaction[];
};

export const walletRecharge = async (amount: number) => {
  return callFunction('wallet_recharge', { amount });
};

export const walletWithdraw = async (
  amount: number,
  upiId?: string,
  bankAccount?: string
) => {
  return callFunction('wallet_withdraw', {
    amount,
    upi_id: upiId,
    bank_account: bankAccount,
  });
};

// ============================================
// PAYMENT OPERATIONS
// ============================================

export const createRazorpayOrder = async (
  amount: number,
  purpose: 'wallet_recharge' | 'task_payment' = 'wallet_recharge',
  taskId?: string
) => {
  return callFunction('razorpay_create_order', {
    amount,
    purpose,
    task_id: taskId,
  });
};

export const verifyRazorpayPayment = async (
  orderId: string,
  paymentId: string,
  signature: string,
  transactionId?: string
) => {
  return callFunction('razorpay_verify', {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
    transaction_id: transactionId,
  });
};

// ============================================
// USER PROFILE
// ============================================

export const getProfile = async () => {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .single();
  
  if (error) throw error;
  return data as Profile;
};

export const updateProfile = async (updates: Partial<Profile>) => {
  const { data, error } = await supabase
    .from('profiles')
    .update(updates)
    .select()
    .single();
  
  if (error) throw error;
  return data as Profile;
};

export const getMyTasks = async (status?: string) => {
  let query = supabase
    .from('tasks')
    .select('*')
    .order('created_at', { ascending: false });
  
  if (status) {
    query = query.eq('status', status);
  }
  
  const { data, error } = await query;
  if (error) throw error;
  return data as Task[];
};

export const getRunnerTasks = async (status?: string) => {
  let query = supabase
    .from('tasks')
    .select('*')
    .order('created_at', { ascending: false });
  
  if (status) {
    query = query.eq('status', status);
  }
  
  const { data, error } = await query;
  if (error) throw error;
  return data as Task[];
};

// ============================================
// NOTIFICATIONS
// ============================================

export const getNotifications = async (limit: number = 20) => {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  
  if (error) throw error;
  return data as Notification[];
};

export const markNotificationRead = async (notificationId: string) => {
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('id', notificationId);
  
  if (error) throw error;
};

export const markAllNotificationsRead = async () => {
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('is_read', false);
  
  if (error) throw error;
};

// ============================================
// ADMIN OPERATIONS
// ============================================

export const adminGetDashboard = async () => {
  return callFunction('admin_get_dashboard', null, 'GET');
};

export const adminGetUsers = async (params?: {
  page?: number;
  limit?: number;
  role?: 'user' | 'runner' | 'admin';
  is_blocked?: boolean;
  search?: string;
}) => {
  const queryParams = new URLSearchParams();
  if (params?.page) queryParams.set('page', params.page.toString());
  if (params?.limit) queryParams.set('limit', params.limit.toString());
  if (params?.role) queryParams.set('role', params.role);
  if (params?.is_blocked !== undefined) queryParams.set('is_blocked', params.is_blocked.toString());
  if (params?.search) queryParams.set('search', params.search);
  
  return callFunction('admin_get_users', null, 'GET');
};

export const adminGetTasks = async (params?: {
  page?: number;
  limit?: number;
  status?: string;
  user_id?: string;
  runner_id?: string;
  is_flagged?: boolean;
}) => {
  return callFunction('admin_get_tasks', null, 'GET');
};

export const adminBlockUser = async (
  userId: string,
  block: boolean,
  reason?: string
) => {
  return callFunction('admin_block_user', {
    user_id: userId,
    block,
    reason,
  });
};

export const adminWalletAdjust = async (
  userId: string,
  amount: number,
  type: 'credit' | 'debit',
  reason: string
) => {
  return callFunction('admin_wallet_adjust', {
    user_id: userId,
    amount,
    type,
    reason,
  });
};

// ============================================
// REALTIME SUBSCRIPTIONS
// ============================================

export const subscribeToTasks = (userId: string, callback: (payload: any) => void) => {
  return supabase
    .channel('task-updates')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'tasks',
        filter: `user_id=eq.${userId}`,
      },
      callback
    )
    .subscribe();
};

export const subscribeToNotifications = (userId: string, callback: (payload: any) => void) => {
  return supabase
    .channel('notifications')
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      },
      callback
    )
    .subscribe();
};

export const subscribeToWallet = (userId: string, callback: (payload: any) => void) => {
  return supabase
    .channel('wallet-updates')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'transactions',
        filter: `user_id=eq.${userId}`,
      },
      callback
    )
    .subscribe();
};

// ============================================
// STORAGE OPERATIONS
// ============================================

export const uploadAvatar = async (userId: string, file: File | Blob) => {
  const fileExt = file.type.split('/')[1] || 'jpg';
  const fileName = `${userId}/avatar.${fileExt}`;
  
  const { data, error } = await supabase.storage
    .from('avatars')
    .upload(fileName, file, { upsert: true });
  
  if (error) throw error;
  
  const { data: { publicUrl } } = supabase.storage
    .from('avatars')
    .getPublicUrl(fileName);
  
  return publicUrl;
};

export const uploadTaskProof = async (taskId: string, file: File | Blob) => {
  const fileExt = file.type.split('/')[1] || 'jpg';
  const fileName = `${taskId}/proof.${fileExt}`;
  
  const { data, error } = await supabase.storage
    .from('task-proofs')
    .upload(fileName, file);
  
  if (error) throw error;
  
  const { data: { publicUrl } } = supabase.storage
    .from('task-proofs')
    .getPublicUrl(fileName);
  
  return publicUrl;
};
```

---

## 📋 Supabase Client Setup

Create `src/services/supabase.ts`:

```typescript
import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
```

---

## 🔐 Authentication Flow

### Phone OTP Login

```typescript
import { supabase } from './services/supabase';

// Step 1: Send OTP
const sendOTP = async (phone: string) => {
  const { data, error } = await supabase.auth.signInWithOtp({
    phone: phone, // Format: +919876543210
  });
  
  if (error) throw error;
  return data;
};

// Step 2: Verify OTP
const verifyOTP = async (phone: string, token: string) => {
  const { data, error } = await supabase.auth.verifyOtp({
    phone,
    token,
    type: 'sms',
  });
  
  if (error) throw error;
  return data;
};

// Step 3: Get current session
const getSession = async () => {
  const { data: { session } } = await supabase.auth.getSession();
  return session;
};

// Step 4: Sign out
const signOut = async () => {
  await supabase.auth.signOut();
};
```

---

## 🎯 Screen Integration Examples

### Home Screen (User)

```typescript
import { getMyTasks, calculatePrice } from '../services/api';

const HomeScreen = () => {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadTasks();
  }, []);

  const loadTasks = async () => {
    try {
      const data = await getMyTasks();
      setTasks(data);
    } catch (error) {
      console.error('Failed to load tasks:', error);
    } finally {
      setLoading(false);
    }
  };

  // ... render
};
```

### Create Task Screen

```typescript
import { createTask, calculatePrice } from '../services/api';

const CreateTaskScreen = () => {
  const [pickup, setPickup] = useState(null);
  const [drop, setDrop] = useState(null);
  const [price, setPrice] = useState(null);

  const handleCalculatePrice = async () => {
    if (pickup && drop) {
      const result = await calculatePrice(
        pickup.lat, pickup.lng,
        drop.lat, drop.lng
      );
      setPrice(result.data);
    }
  };

  const handleCreateTask = async () => {
    try {
      const result = await createTask({
        title: 'Delivery',
        pickup_address: pickup.address,
        pickup_lat: pickup.lat,
        pickup_lng: pickup.lng,
        drop_address: drop.address,
        drop_lat: drop.lat,
        drop_lng: drop.lng,
      });
      // Navigate to task details
    } catch (error) {
      console.error('Failed to create task:', error);
    }
  };
};
```

### Runner Dashboard

```typescript
import { getNearbyTasks, acceptTask } from '../services/api';
import * as Location from 'expo-location';

const RunnerDashboard = () => {
  const [tasks, setTasks] = useState([]);
  const [location, setLocation] = useState(null);

  useEffect(() => {
    getLocation();
  }, []);

  const getLocation = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status === 'granted') {
      const loc = await Location.getCurrentPositionAsync({});
      setLocation(loc.coords);
      loadNearbyTasks(loc.coords);
    }
  };

  const loadNearbyTasks = async (coords) => {
    try {
      const result = await getNearbyTasks(coords.latitude, coords.longitude);
      setTasks(result.data);
    } catch (error) {
      console.error('Failed to load tasks:', error);
    }
  };

  const handleAcceptTask = async (taskId: string) => {
    try {
      const result = await acceptTask(taskId);
      // OTP will be in result.data.otp
      // Navigate to task details
    } catch (error) {
      console.error('Failed to accept task:', error);
    }
  };
};
```

---

## 💳 Razorpay Integration

```typescript
import Razorpay from 'react-native-razorpay';
import { createRazorpayOrder, verifyRazorpayPayment } from '../services/api';

const initiatePayment = async (amount: number) => {
  try {
    // 1. Create order on backend
    const order = await createRazorpayOrder(amount);
    
    // 2. Open Razorpay checkout
    const options = {
      description: 'Wallet Recharge',
      image: 'https://your-logo-url.com/logo.png',
      currency: 'INR',
      key: process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID,
      amount: order.data.amount,
      order_id: order.data.order_id,
      name: 'Promate',
      prefill: {
        email: 'user@example.com',
        contact: '919876543210',
      },
      theme: { color: '#528FF0' },
    };
    
    const payment = await Razorpay.open(options);
    
    // 3. Verify payment on backend
    const result = await verifyRazorpayPayment(
      order.data.order_id,
      payment.razorpay_payment_id,
      payment.razorpay_signature,
      order.data.transaction_id
    );
    
    return result;
  } catch (error) {
    console.error('Payment failed:', error);
    throw error;
  }
};
```

---

## 🔄 Realtime Subscriptions

```typescript
import { subscribeToTasks, subscribeToNotifications } from '../services/api';

const TaskListScreen = () => {
  useEffect(() => {
    // Subscribe to task updates
    const taskSubscription = subscribeToTasks(userId, (payload) => {
      console.log('Task updated:', payload);
      // Refresh task list
      loadTasks();
    });

    // Subscribe to notifications
    const notifSubscription = subscribeToNotifications(userId, (payload) => {
      console.log('New notification:', payload);
      // Show notification
    });

    return () => {
      taskSubscription.unsubscribe();
      notifSubscription.unsubscribe();
    };
  }, [userId]);
};
```

---

## 📝 Key Points for Frontend

1. **Authentication**: Use Supabase Auth with phone OTP
2. **API Calls**: All Edge Functions are at `https://qxgutnkwoyzddyjfifxc.supabase.co/functions/v1/{function_name}`
3. **Realtime**: Subscribe to tasks, notifications, transactions tables
4. **Storage**: Use `avatars` bucket for profile images, `task-proofs` for completion proof
5. **Payment**: Razorpay test mode is enabled with key `rzp_test_SVS9yEFnBQEGdS`

---

## 🧪 Testing the Backend

Test calculate_price (public endpoint):

```bash
curl -X POST https://qxgutnkwoyzddyjfifxc.supabase.co/functions/v1/calculate_price \
  -H "Content-Type: application/json" \
  -d '{"pickup_lat":12.9716,"pickup_lng":77.5946,"drop_lat":12.9352,"drop_lng":77.6245}'
```

Expected response:
```json
{
  "success": true,
  "data": {
    "distance_km": 4.5,
    "total_price": 105,
    "platform_fee": 21,
    "runner_payout": 84
  }
}
```

---

## ⚠️ Important Notes

1. **SMS Provider Not Enabled**: Phone OTP requires enabling an SMS provider in Supabase Dashboard > Authentication > Providers > Phone. For development, use test mode.

2. **Enable Test Phone Numbers**: In Supabase Dashboard, go to Authentication > Providers > Phone and add test phone numbers with fixed OTPs.

3. **Admin User**: To create an admin user, sign up normally then run in SQL Editor:
   ```sql
   UPDATE users SET role = 'admin' WHERE phone = '+919876543210';
   ```

4. **PostGIS**: The database has PostGIS enabled for location queries.

5. **Storage Buckets**: Already created - `avatars`, `task-proofs`, `verification-docs`
