import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export function getSupabaseAdmin() {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('MISSING_SERVICE_ROLE_CONFIGURATION');
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export interface TenantRow {
  id: string;
  license_key: string;
  store_name: string;
  owner_email: string;
  owner_name?: string | null;
  store_phone?: string | null;
  business_type: 'mobile_shop' | 'vet_pharmacy' | 'general_retail';
  subscription_status: 'trial' | 'active' | 'expired' | 'suspended' | 'pending_approval';
  plan_name?: string | null;
  trial_ends_at?: string | null;
  subscription_ends_at?: string | null;
  max_devices?: number | null;
  enabled_modules?: Record<string, boolean> | null;
  deleted_at?: string | null;
  created_at: string;
}

export interface TenantBackupRow {
  id: string;
  tenant_id: string;
  machine_id: string | null;
  file_name: string;
  storage_path: string;
  size_bytes: number;
  app_version: string | null;
  created_at: string;
}

export async function findTenantByKeyOrEmail(supabase: any, rawKey: string): Promise<TenantRow | null> {
  const clean = rawKey.trim();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean);
  const isEmail = clean.includes('@');

  let query = supabase.from('tenants').select('*').is('deleted_at', null);
  if (isEmail) {
    query = query.ilike('owner_email', clean.toLowerCase());
  } else if (isUuid) {
    query = query.eq('id', clean);
  } else {
    query = query.eq('license_key', clean.toUpperCase());
  }

  const { data: rows, error } = await query.order('created_at', { ascending: false }).limit(1);
  if (error || !Array.isArray(rows) || rows.length === 0) {
    return null;
  }
  return rows[0] as TenantRow;
}
