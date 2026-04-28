// Price calculation utilities

export type TaskCategory = 'delivery' | 'shopping' | 'errand' | 'other';
export type TaskUrgency = 'normal' | 'priority' | 'express';

export interface PriceBreakdown {
  base_price: number
  distance_cost: number
  effort_cost: number
  urgency_cost: number
  total_price: number
  platform_fee: number
  runner_payout: number
}

export interface PricingOptions {
  budget: number
  recommended: number
  priority: number
  platform_fee: number
  distance_km: number
}

// Effort costs by category
const EFFORT_COSTS: Record<TaskCategory, number> = {
  delivery: 0,
  shopping: 20,
  errand: 30,
  other: 20,
};

// Urgency costs
const URGENCY_COSTS: Record<TaskUrgency, number> = {
  normal: 0,
  priority: 20,
  express: 40,
};

/**
 * Calculate distance between two coordinates using Haversine formula
 * @returns distance in kilometers
 */
export function calculateDistance(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371 // Earth's radius in km
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2)
  
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  const distance = R * c
  
  return Math.round(distance * 100) / 100
}

function toRad(deg: number): number {
  return deg * (Math.PI / 180)
}

/**
 * Round to nearest 10
 */
function roundToNearest10(value: number): number {
  return Math.round(value / 10) * 10
}

/**
 * Calculate task price based on distance, category, and urgency
 * Formula: base (₹40) + distance_cost (km × ₹10) + effort + urgency
 * Platform fee: 20% of total
 * 
 * Returns three pricing tiers:
 * - Budget: total - 20
 * - Recommended: total
 * - Priority: total + 30
 */
export function calculateTaskPrice(
  distanceKm: number,
  category: TaskCategory = 'delivery',
  urgency: TaskUrgency = 'normal'
): PricingOptions {
  const basePrice = 40
  const distanceCost = Math.round(distanceKm * 10 * 100) / 100
  const effortCost = EFFORT_COSTS[category] || 0
  const urgencyCost = URGENCY_COSTS[urgency] || 0
  
  // Calculate total and round to nearest 10
  const rawTotal = basePrice + distanceCost + effortCost + urgencyCost
  const recommended = roundToNearest10(rawTotal)
  
  // Calculate pricing tiers
  const budget = Math.max(40, recommended - 20)
  const priority = recommended + 30
  
  // Platform fee is 20% of recommended price
  const platformFee = Math.round(recommended * 0.2 * 100) / 100
  
  return {
    budget,
    recommended,
    priority,
    platform_fee: platformFee,
    distance_km: distanceKm,
  }
}

/**
 * Get price breakdown for a specific tier
 */
export function getPriceBreakdown(
  selectedPrice: number,
  distanceKm: number,
  category: TaskCategory = 'delivery',
  urgency: TaskUrgency = 'normal'
): PriceBreakdown {
  const basePrice = 40
  const distanceCost = Math.round(distanceKm * 10 * 100) / 100
  const effortCost = EFFORT_COSTS[category] || 0
  const urgencyCost = URGENCY_COSTS[urgency] || 0
  const platformFee = Math.round(selectedPrice * 0.2 * 100) / 100
  const runnerPayout = Math.round((selectedPrice - platformFee) * 100) / 100
  
  return {
    base_price: basePrice,
    distance_cost: distanceCost,
    effort_cost: effortCost,
    urgency_cost: urgencyCost,
    total_price: selectedPrice,
    platform_fee: platformFee,
    runner_payout: runnerPayout,
  }
}

/**
 * Generate a random 6-digit OTP
 */
export function generateOTP(): string {
  return Math.floor(100000 + Math.random() * 900000).toString()
}

/**
 * Validate phone number format (Indian numbers)
 */
export function isValidPhoneNumber(phone: string): boolean {
  const phoneRegex = /^[6-9]\d{9}$/
  return phoneRegex.test(phone.replace(/\D/g, ''))
}

/**
 * Format phone number with country code
 */
export function formatPhoneNumber(phone: string): string {
  const cleaned = phone.replace(/\D/g, '')
  if (cleaned.length === 10) {
    return `+91${cleaned}`
  }
  if (cleaned.length === 12 && cleaned.startsWith('91')) {
    return `+${cleaned}`
  }
  if (cleaned.length === 13 && cleaned.startsWith('+91')) {
    return cleaned
  }
  return phone
}
