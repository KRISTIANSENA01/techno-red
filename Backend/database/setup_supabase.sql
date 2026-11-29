-- Techno Red: esquema de Supabase. Ejecutar en Supabase SQL Editor.
-- Respaldar antes si la base ya contiene datos.

-- ===== 001_roles_permitidos.sql =====
-- Sincroniza los roles con Backend/src_roles.js.
-- public.profiles existe en el proyecto Supabase conectado.

ALTER TABLE public.profiles ALTER COLUMN role DROP DEFAULT;
ALTER TABLE public.profiles ALTER COLUMN role TYPE text USING role::text;
ALTER TABLE public.profiles ALTER COLUMN role SET DEFAULT 'user';

-- Retira primero la regla anterior, que puede rechazar alias como 'support'.
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;

UPDATE public.profiles
SET role = CASE lower(trim(role))
  WHEN 'ventas' THEN 'support'
  WHEN 'seller' THEN 'support'
  WHEN 'sales' THEN 'support'
  WHEN 'cliente' THEN 'user'
  WHEN 'clientes' THEN 'user'
  WHEN 'customer' THEN 'user'
  WHEN 'administrador' THEN 'admin'
  WHEN 'administrator' THEN 'admin'
  WHEN 'user' THEN 'user'
  WHEN 'support' THEN 'support'
  WHEN 'admin' THEN 'admin'
  ELSE 'user'
END
WHERE role IS NOT NULL;

ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('user', 'support', 'admin'));

-- ===== 002_product_meta.sql =====
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  price numeric(12, 2) not null check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  image_url text not null,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.product_meta (
  product_id uuid primary key references public.products(id) on delete cascade,
  seller_email text,
  brand text,
  available_units integer,
  colors_available jsonb not null default '[]'::jsonb,
  technical_specs jsonb not null default '[]'::jsonb,
  terms_and_conditions text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_product_meta_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_product_meta_updated_at on public.product_meta;
create trigger trg_product_meta_updated_at
before update on public.product_meta
for each row
execute function public.set_product_meta_updated_at();


alter table public.products enable row level security;
alter table public.product_images enable row level security;
alter table public.product_meta enable row level security;

drop policy if exists "Public reads active products" on public.products;
create policy "Public reads active products" on public.products
  for select to anon, authenticated using (is_active = true);

drop policy if exists "Public reads active product images" on public.product_images;
create policy "Public reads active product images" on public.product_images
  for select to anon, authenticated using (
    exists (select 1 from public.products p where p.id = product_id and p.is_active = true)
  );

notify pgrst, 'reload schema';

-- ===== 003_profiles_auth_fields.sql =====
-- public.profiles base: id, role, is_active, full_name, created_at.
-- Adds fields required by the backend registration/login handlers.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS first_name text,
  ADD COLUMN IF NOT EXISTS last_name text;

UPDATE public.profiles
SET first_name = COALESCE(first_name, NULLIF(split_part(trim(full_name), ' ', 1), '')),
    last_name = COALESCE(last_name, NULLIF(trim(CASE WHEN strpos(trim(full_name), ' ') > 0 THEN substr(trim(full_name), strpos(trim(full_name), ' ') + 1) ELSE '' END), ''))
WHERE full_name IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_lower_unique
  ON public.profiles (lower(email)) WHERE email IS NOT NULL;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
-- Backend access is through SUPABASE_SERVICE_ROLE_KEY; do not expose it in Angular.
DO $$
DECLARE existing_policy record;
BEGIN
  FOR existing_policy IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.profiles', existing_policy.policyname);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
