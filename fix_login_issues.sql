-- Fix existing database issues for login system
-- Run this in Supabase SQL Editor

-- 1. Add is_approved column if it doesn't exist
ALTER TABLE public.users 
ADD COLUMN IF NOT EXISTS is_approved boolean NOT NULL DEFAULT false;

-- 2. Update existing users to be approved (for testing)
UPDATE public.users SET is_approved = true WHERE role = 'customer';

-- 3. Create super_admin user if it doesn't exist
INSERT INTO public.users (id, email, password, role, is_approved)
VALUES (
  gen_random_uuid(),
  'admin@siarokaw.com',
  'admin', -- This is a placeholder - you'll need to hash this properly
  'super_admin',
  true
)
ON CONFLICT (email) DO NOTHING;

-- 4. Create table_pins table if it doesn't exist
CREATE TABLE IF NOT EXISTS public.table_pins (
  table_id text primary key,
  pin text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Enable RLS on table_pins
ALTER TABLE public.table_pins ENABLE ROW LEVEL SECURITY;

-- 6. Create policies for table_pins
CREATE POLICY "Table PINs are readable by everyone"
  ON public.table_pins FOR SELECT USING (true);

CREATE POLICY "Anyone can create or update table PINs"
  ON public.table_pins FOR INSERT WITH CHECK (true);

CREATE POLICY "Anyone can update table PINs"
  ON public.table_pins FOR UPDATE USING (true);

CREATE POLICY "Anyone can delete table PINs"
  ON public.table_pins FOR DELETE USING (true);

-- 7. Add super_admin to role check constraint
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users ADD CONSTRAINT users_role_check 
  CHECK (role IN ('customer', 'owner', 'super_admin'));

-- 8. Set default PINs for tables
INSERT INTO public.table_pins (table_id, pin) VALUES
  ('1', '123'),
  ('2', '456'),
  ('3', '789')
ON CONFLICT (table_id) DO NOTHING;
