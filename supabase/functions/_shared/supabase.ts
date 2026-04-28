import { createClient } from '@supabase/supabase-js'

export interface EnvConfig {
  SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
  SUPABASE_ANON_KEY: string
  RAZORPAY_KEY_ID: string
  RAZORPAY_KEY_SECRET: string
}

export function getSupabaseClient(env: EnvConfig, useServiceRole = false) {
  const key = useServiceRole ? env.SUPABASE_SERVICE_ROLE_KEY : env.SUPABASE_ANON_KEY
  return createClient(env.SUPABASE_URL, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })
}

export function getSupabaseClientWithAuth(env: EnvConfig, jwt: string) {
  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${jwt}`,
      },
    },
  })
  return supabase
}

export async function getUserFromRequest(req: Request, env: EnvConfig) {
  const authHeader = req.headers.get('Authorization')
  if (!authHeader) {
    return { user: null, error: 'Missing authorization header' }
  }

  const token = authHeader.replace('Bearer ', '')
  const supabase = getSupabaseClient(env, true)

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(token)

  if (error) {
    return { user: null, error: error.message }
  }

  return { user, error: null }
}

export async function isAdmin(userId: string, env: EnvConfig): Promise<boolean> {
  const supabase = getSupabaseClient(env, true)
  const { data } = await supabase
    .from('users')
    .select('role')
    .eq('id', userId)
    .single()
  
  return data?.role === 'admin'
}
