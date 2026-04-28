import { SupabaseClient } from '@supabase/supabase-js'

export interface NotificationPayload {
  user_id: string
  title: string
  message: string
  type: 'task_created' | 'task_accepted' | 'task_started' | 'task_completed' | 
        'task_cancelled' | 'payment_received' | 'wallet_updated' | 'review_received' |
        'otp_generated' | 'system'
  data?: Record<string, any>
}

/**
 * Create an in-app notification
 */
export async function createNotification(
  supabase: SupabaseClient,
  payload: NotificationPayload
): Promise<void> {
  await supabase.from('notifications').insert({
    user_id: payload.user_id,
    title: payload.title,
    message: payload.message,
    type: payload.type,
    data: payload.data || {},
    is_read: false,
  })
}

/**
 * Send push notification via FCM (placeholder for actual implementation)
 * In production, integrate with Firebase Cloud Messaging
 */
export async function sendPushNotification(
  fcmToken: string,
  title: string,
  message: string,
  data?: Record<string, any>
): Promise<void> {
  // TODO: Implement actual FCM integration
  // This would use the Firebase Admin SDK to send push notifications
  
  console.log('Push notification would be sent:', {
    to: fcmToken,
    title,
    message,
    data,
  })
}

/**
 * Notify user about task status change
 */
export async function notifyTaskStatus(
  supabase: SupabaseClient,
  userId: string,
  taskId: string,
  status: string,
  additionalData?: Record<string, any>
): Promise<void> {
  const notifications: Record<string, { title: string; message: string }> = {
    posted: {
      title: 'Task Posted',
      message: 'Your task has been posted successfully. Waiting for a runner.',
    },
    accepted: {
      title: 'Runner Assigned',
      message: 'A runner has accepted your task.',
    },
    in_progress: {
      title: 'Task In Progress',
      message: 'Your task is now in progress. The runner is on the way.',
    },
    completed: {
      title: 'Task Completed',
      message: 'Your task has been completed successfully.',
    },
    cancelled: {
      title: 'Task Cancelled',
      message: 'Your task has been cancelled.',
    },
  }

  const notification = notifications[status]
  if (notification) {
    await createNotification(supabase, {
      user_id: userId,
      title: notification.title,
      message: notification.message,
      type: `task_${status}` as any,
      data: { task_id: taskId, ...additionalData },
    })
  }
}
