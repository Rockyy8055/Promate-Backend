// Razorpay integration utilities

/**
 * Create HMAC SHA256 signature for Razorpay verification
 */
export async function createHmacSignature(
  message: string,
  secret: string
): Promise<string> {
  const encoder = new TextEncoder()
  const keyData = encoder.encode(secret)
  const messageData = encoder.encode(message)

  const key = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )

  const signature = await crypto.subtle.sign('HMAC', key, messageData)
  return Array.from(new Uint8Array(signature))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * Verify Razorpay payment signature
 */
export async function verifyPaymentSignature(
  orderId: string,
  paymentId: string,
  signature: string,
  keySecret: string
): Promise<boolean> {
  const message = `${orderId}|${paymentId}`
  const expectedSignature = await createHmacSignature(message, keySecret)
  return expectedSignature === signature
}

/**
 * Create Razorpay order via API
 */
export async function createRazorpayOrder(
  amount: number,
  currency: string,
  receipt: string,
  keyId: string,
  keySecret: string,
  notes?: Record<string, string>
): Promise<any> {
  const credentials = btoa(`${keyId}:${keySecret}`)

  const orderData: any = {
    amount: Math.round(amount * 100), // Amount in paise
    currency: currency || 'INR',
    receipt,
    payment_capture: 1,
  }

  if (notes) {
    orderData.notes = notes
  }

  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${credentials}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(orderData),
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Razorpay order creation failed: ${error}`)
  }

  return response.json()
}

/**
 * Fetch Razorpay payment details
 */
export async function fetchPaymentDetails(
  paymentId: string,
  keyId: string,
  keySecret: string
): Promise<any> {
  const credentials = btoa(`${keyId}:${keySecret}`)

  const response = await fetch(`https://api.razorpay.com/v1/payments/${paymentId}`, {
    method: 'GET',
    headers: {
      'Authorization': `Basic ${credentials}`,
      'Content-Type': 'application/json',
    },
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Failed to fetch payment details: ${error}`)
  }

  return response.json()
}

/**
 * Create Razorpay refund
 */
export async function createRefund(
  paymentId: string,
  amount: number,
  keyId: string,
  keySecret: string,
  notes?: Record<string, string>
): Promise<any> {
  const credentials = btoa(`${keyId}:${keySecret}`)

  const refundData: any = {
    amount: Math.round(amount * 100), // Amount in paise
    notes: notes || {},
  }

  const response = await fetch(
    `https://api.razorpay.com/v1/payments/${paymentId}/refund`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${credentials}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(refundData),
    }
  )

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Refund creation failed: ${error}`)
  }

  return response.json()
}
