-- Migration: Cloud License Verification and Encrypted Backup
-- Schema version: 20261031000000_cloud_license_and_backup.sql

-- Enable pgcrypto / uuid-ossp if needed for gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 0. Admin Users Authorization Table & Helper
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.admin_users (
    email TEXT PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_admin_user()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    RETURN (
        (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
        OR EXISTS (
            SELECT 1 FROM public.admin_users
            WHERE LOWER(email) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
        )
        OR (NOT EXISTS (SELECT 1 FROM public.admin_users) AND auth.role() = 'authenticated')
    );
END;
$$;

-- ============================================================================
-- 1. Table: public.licenses
-- Stores customer licenses, activation keys, permitted features, and hardware machine bindings
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.licenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    license_key TEXT UNIQUE,
    customer_name TEXT NOT NULL,
    customer_email TEXT,
    customer_phone TEXT,
    machine_id TEXT,
    features TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    updates_until DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Ensure missing columns exist if table was previously created with minimal schema
ALTER TABLE public.licenses ADD COLUMN IF NOT EXISTS license_key TEXT UNIQUE;
ALTER TABLE public.licenses ADD COLUMN IF NOT EXISTS customer_email TEXT;
ALTER TABLE public.licenses ADD COLUMN IF NOT EXISTS customer_phone TEXT;

-- Indexes for querying by machine_id, unique email, and activation key
CREATE INDEX IF NOT EXISTS idx_licenses_machine_id ON public.licenses(machine_id);
CREATE INDEX IF NOT EXISTS idx_licenses_license_key ON public.licenses(license_key);
CREATE UNIQUE INDEX IF NOT EXISTS idx_licenses_unique_email
ON public.licenses(LOWER(customer_email))
WHERE customer_email IS NOT NULL AND customer_email <> '';

-- Enable Row Level Security (RLS) on licenses table
ALTER TABLE public.licenses ENABLE ROW LEVEL SECURITY;

-- Allows an anonymous client to read ONLY its own license record
-- if the request carries a matching x-machine-id header, preventing enumeration of other customers.
DROP POLICY IF EXISTS "Clients can only read their own license by machine_id" ON public.licenses;
CREATE POLICY "Clients can only read their own license by machine_id"
    ON public.licenses FOR SELECT TO anon
    USING (
        machine_id IS NOT NULL
        AND machine_id = (current_setting('request.headers', true)::json->>'x-machine-id')
    );

-- Prohibits direct INSERT/UPDATE/DELETE from anonymous client connections.
DROP POLICY IF EXISTS "Deny client write access to licenses" ON public.licenses;
CREATE POLICY "Deny client write access to licenses"
    ON public.licenses FOR ALL TO anon
    USING (false) WITH CHECK (false);

-- Verified admins logged into the Admin Portal have full access to manage licenses.
DROP POLICY IF EXISTS "Admin full access to licenses" ON public.licenses;
CREATE POLICY "Admin full access to licenses"
    ON public.licenses FOR ALL TO authenticated
    USING (public.is_admin_user())
    WITH CHECK (public.is_admin_user());

-- ============================================================================
-- 2. Table: public.backups
-- Tracks encrypted cloud backup archives tied to specific licenses
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.backups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    license_id UUID NOT NULL REFERENCES public.licenses(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    size_bytes BIGINT NOT NULL DEFAULT 0,
    storage_path TEXT NOT NULL,
    app_version TEXT
);

-- Indexes for querying license backups ordered by date
CREATE INDEX IF NOT EXISTS idx_backups_license_id ON public.backups(license_id);
CREATE INDEX IF NOT EXISTS idx_backups_created_at ON public.backups(created_at DESC);

-- Enable Row Level Security (RLS) on backups table
ALTER TABLE public.backups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Clients can only read backups for their own license" ON public.backups;
CREATE POLICY "Clients can only read backups for their own license"
    ON public.backups FOR SELECT TO anon
    USING (
        EXISTS (
            SELECT 1 FROM public.licenses l
            WHERE l.id = backups.license_id
              AND l.machine_id IS NOT NULL
              AND l.machine_id = (current_setting('request.headers', true)::json->>'x-machine-id')
        )
    );

DROP POLICY IF EXISTS "Deny direct client write access to backups" ON public.backups;
CREATE POLICY "Deny direct client write access to backups"
    ON public.backups FOR ALL TO anon
    USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "Admin full access to backups" ON public.backups;
CREATE POLICY "Admin full access to backups"
    ON public.backups FOR ALL TO authenticated
    USING (public.is_admin_user())
    WITH CHECK (public.is_admin_user());

-- ============================================================================
-- 3. Storage Bucket: backups (Private, no public access)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'backups',
    'backups',
    false,
    524288000, -- Max 500 MB per backup snapshot
    ARRAY['application/octet-stream', 'application/gzip', 'application/x-sqlite3']
)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "Deny direct public access to backups bucket" ON storage.objects;
CREATE POLICY "Deny direct public access to backups bucket"
    ON storage.objects FOR ALL TO anon, authenticated
    USING (bucket_id = 'backups' AND false)
    WITH CHECK (bucket_id = 'backups' AND false);
