-- ============================================================================
-- TIMELY — Employee Time-Attendance & Reporting App (Mongolia)
-- Complete Supabase PostgreSQL Schema, Functions, Triggers, RLS & Seed Data
-- Run this entire file in the Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. ENUMS
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('employee', 'manager', 'hr', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE request_type AS ENUM ('leave_annual', 'leave_sick', 'leave_unpaid', 'overtime', 'business_trip', 'forgot_clock');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE request_status AS ENUM ('pending', 'approved', 'rejected', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE attendance_source AS ENUM ('mobile', 'offline_sync', 'admin_manual', 'request_correction');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payroll_status AS ENUM ('draft', 'finalized', 'paid');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- 2. CORE TABLES
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS organizations (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                TEXT NOT NULL,
  registration_number TEXT,
  timezone            TEXT NOT NULL DEFAULT 'Asia/Ulaanbaatar',
  default_locale      TEXT NOT NULL DEFAULT 'mn' CHECK (default_locale IN ('mn', 'en')),
  work_week_days      INTEGER[] NOT NULL DEFAULT ARRAY[1,2,3,4,5], -- 1=Mon .. 7=Sun
  default_grace_mins  INTEGER NOT NULL DEFAULT 10 CHECK (default_grace_mins >= 0),
  selfie_required     BOOLEAN NOT NULL DEFAULT FALSE,
  geofence_strict     BOOLEAN NOT NULL DEFAULT TRUE,
  overtime_enabled    BOOLEAN NOT NULL DEFAULT TRUE,
  overtime_multiplier NUMERIC(4,2) NOT NULL DEFAULT 1.50,
  weekend_multiplier  NUMERIC(4,2) NOT NULL DEFAULT 2.00,
  late_deduct_per_min NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency            TEXT NOT NULL DEFAULT 'MNT',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS departments (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  code       TEXT,
  manager_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, name)
);

CREATE TABLE IF NOT EXISTS work_locations (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  address       TEXT,
  latitude      DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude     DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  radius_meters INTEGER NOT NULL DEFAULT 150 CHECK (radius_meters BETWEEN 20 AND 5000),
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shifts (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  start_time     TIME NOT NULL, -- local org time, e.g. 09:00
  end_time       TIME NOT NULL, -- e.g. 18:00 (or 06:00 for overnight)
  break_minutes  INTEGER NOT NULL DEFAULT 60 CHECK (break_minutes >= 0),
  grace_minutes  INTEGER NOT NULL DEFAULT 10 CHECK (grace_minutes >= 0),
  crosses_midnight BOOLEAN NOT NULL DEFAULT FALSE,
  work_days      INTEGER[] NOT NULL DEFAULT ARRAY[1,2,3,4,5],
  color_hex      TEXT NOT NULL DEFAULT '#2563EB',
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS profiles (
  id                   UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  org_id               UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  department_id        UUID REFERENCES departments(id) ON DELETE SET NULL,
  default_shift_id     UUID REFERENCES shifts(id) ON DELETE SET NULL,
  employee_code        TEXT,
  full_name            TEXT NOT NULL,
  email                TEXT,
  phone                TEXT,
  position             TEXT,
  role                 user_role NOT NULL DEFAULT 'employee',
  base_salary          NUMERIC(14,2) NOT NULL DEFAULT 0,
  hourly_rate          NUMERIC(12,2),
  allowances           NUMERIC(14,2) NOT NULL DEFAULT 0,
  remote_allowed       BOOLEAN NOT NULL DEFAULT FALSE,
  annual_leave_balance NUMERIC(5,2) NOT NULL DEFAULT 15.0,
  avatar_url           TEXT,
  invite_code          TEXT,
  invite_accepted_at   TIMESTAMPTZ,
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,
  locale               TEXT NOT NULL DEFAULT 'mn' CHECK (locale IN ('mn', 'en')),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Link department manager FK after profiles exists
DO $$ BEGIN
  ALTER TABLE departments
    ADD CONSTRAINT fk_departments_manager
    FOREIGN KEY (manager_id) REFERENCES profiles(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Employee <-> Allowed work locations (many-to-many)
CREATE TABLE IF NOT EXISTS profile_work_locations (
  profile_id       UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  work_location_id UUID NOT NULL REFERENCES work_locations(id) ON DELETE CASCADE,
  org_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  PRIMARY KEY (profile_id, work_location_id)
);

CREATE TABLE IF NOT EXISTS shift_assignments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  shift_id      UUID NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  profile_id    UUID REFERENCES profiles(id) ON DELETE CASCADE,
  department_id UUID REFERENCES departments(id) ON DELETE CASCADE,
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  effective_to   DATE,
  is_day_off     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (profile_id IS NOT NULL OR department_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS holidays (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  holiday_date DATE NOT NULL,
  name_mn      TEXT NOT NULL,
  name_en      TEXT NOT NULL,
  is_paid      BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (org_id, holiday_date)
);

CREATE TABLE IF NOT EXISTS attendance_records (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id          UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  shift_id         UUID REFERENCES shifts(id) ON DELETE SET NULL,
  work_location_id UUID REFERENCES work_locations(id) ON DELETE SET NULL,
  client_uuid      UUID UNIQUE, -- idempotency key for offline sync deduplication
  work_date        DATE NOT NULL,
  clock_in_at      TIMESTAMPTZ NOT NULL,
  clock_out_at     TIMESTAMPTZ,
  in_lat           DOUBLE PRECISION,
  in_lng           DOUBLE PRECISION,
  out_lat          DOUBLE PRECISION,
  out_lng          DOUBLE PRECISION,
  in_distance_m    NUMERIC(10,2),
  out_distance_m   NUMERIC(10,2),
  inside_geofence  BOOLEAN NOT NULL DEFAULT FALSE,
  is_remote        BOOLEAN NOT NULL DEFAULT FALSE,
  is_mock_location BOOLEAN NOT NULL DEFAULT FALSE,
  selfie_url       TEXT,
  device_id        TEXT,
  source           attendance_source NOT NULL DEFAULT 'mobile',
  late_minutes     INTEGER NOT NULL DEFAULT 0,
  early_leave_mins INTEGER NOT NULL DEFAULT 0,
  worked_minutes   INTEGER NOT NULL DEFAULT 0,
  overtime_minutes INTEGER NOT NULL DEFAULT 0,
  flags            JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce only ONE open attendance record per employee at a time
CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_one_open_per_user
  ON attendance_records (user_id)
  WHERE clock_out_at IS NULL;

CREATE TABLE IF NOT EXISTS requests (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id               UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type                  request_type NOT NULL,
  status                request_status NOT NULL DEFAULT 'pending',
  start_date            DATE NOT NULL,
  end_date              DATE NOT NULL,
  corrected_clock_in    TIMESTAMPTZ,
  corrected_clock_out   TIMESTAMPTZ,
  requested_minutes     INTEGER,
  reason                TEXT NOT NULL,
  approver_id           UUID REFERENCES profiles(id) ON DELETE SET NULL,
  approver_comment      TEXT,
  decided_at            TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date >= start_date)
);

CREATE TABLE IF NOT EXISTS request_attachments (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  request_id UUID NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  file_url   TEXT NOT NULL,
  file_name  TEXT,
  mime_type  TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payroll_settings (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                  UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  standard_monthly_hours  NUMERIC(6,2) NOT NULL DEFAULT 168.00,
  overtime_multiplier     NUMERIC(4,2) NOT NULL DEFAULT 1.50,
  night_multiplier        NUMERIC(4,2) NOT NULL DEFAULT 1.20,
  holiday_multiplier      NUMERIC(4,2) NOT NULL DEFAULT 2.00,
  late_deduction_per_min  NUMERIC(12,2) NOT NULL DEFAULT 500.00,
  social_insurance_rate   NUMERIC(5,4) NOT NULL DEFAULT 0.1150, -- Mongolia NDSh employee share 11.5%
  income_tax_rate         NUMERIC(5,4) NOT NULL DEFAULT 0.1000, -- Mongolia HHOAT flat 10%
  personal_tax_credit_mnt NUMERIC(12,2) NOT NULL DEFAULT 20000.00,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payroll_runs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  year         INTEGER NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  month        INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  status       payroll_status NOT NULL DEFAULT 'draft',
  total_gross  NUMERIC(16,2) NOT NULL DEFAULT 0,
  total_net    NUMERIC(16,2) NOT NULL DEFAULT 0,
  generated_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  finalized_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, year, month)
);

CREATE TABLE IF NOT EXISTS payroll_items (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  payroll_run_id   UUID NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
  user_id          UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  base_salary      NUMERIC(14,2) NOT NULL DEFAULT 0,
  scheduled_hours  NUMERIC(8,2) NOT NULL DEFAULT 0,
  worked_hours     NUMERIC(8,2) NOT NULL DEFAULT 0,
  overtime_hours   NUMERIC(8,2) NOT NULL DEFAULT 0,
  late_minutes     INTEGER NOT NULL DEFAULT 0,
  absent_days      INTEGER NOT NULL DEFAULT 0,
  hours_pay        NUMERIC(14,2) NOT NULL DEFAULT 0,
  overtime_pay     NUMERIC(14,2) NOT NULL DEFAULT 0,
  allowances       NUMERIC(14,2) NOT NULL DEFAULT 0,
  late_deduction   NUMERIC(14,2) NOT NULL DEFAULT 0,
  other_deductions NUMERIC(14,2) NOT NULL DEFAULT 0,
  social_insurance NUMERIC(14,2) NOT NULL DEFAULT 0,
  income_tax       NUMERIC(14,2) NOT NULL DEFAULT 0,
  gross_pay        NUMERIC(14,2) NOT NULL DEFAULT 0,
  net_pay          NUMERIC(14,2) NOT NULL DEFAULT 0,
  UNIQUE (payroll_run_id, user_id)
);

CREATE TABLE IF NOT EXISTS announcements (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  author_id     UUID REFERENCES profiles(id) ON DELETE SET NULL,
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  pinned        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  category   TEXT NOT NULL DEFAULT 'general',
  is_read    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_id    UUID REFERENCES profiles(id) ON DELETE SET NULL,
  entity_type TEXT NOT NULL,
  entity_id   UUID NOT NULL,
  action      TEXT NOT NULL,
  old_values  JSONB,
  new_values  JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. INDEXES
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_profiles_org ON profiles(org_id);
CREATE INDEX IF NOT EXISTS idx_profiles_dept ON profiles(department_id);
CREATE INDEX IF NOT EXISTS idx_attendance_org_date ON attendance_records(org_id, work_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_user_date ON attendance_records(user_id, work_date DESC);
CREATE INDEX IF NOT EXISTS idx_requests_org_status ON requests(org_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_requests_user ON requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shift_assign_profile ON shift_assignments(profile_id, effective_from);
CREATE INDEX IF NOT EXISTS idx_shift_assign_dept ON shift_assignments(department_id, effective_from);
CREATE INDEX IF NOT EXISTS idx_payroll_items_user ON payroll_items(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_org_created ON audit_log(org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_holidays_org_date ON holidays(org_id, holiday_date);

-- ----------------------------------------------------------------------------
-- 4. SECURITY HELPER FUNCTIONS (SECURITY DEFINER)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_org_id()
RETURNS UUID
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT org_id FROM profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS user_role
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT role FROM profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.is_org_admin()
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT COALESCE(role IN ('admin', 'hr', 'manager'), FALSE)
  FROM profiles WHERE id = auth.uid();
$$;

-- Company registration helper (called immediately after auth.signUp)
CREATE OR REPLACE FUNCTION public.register_company(
  p_org_name TEXT,
  p_full_name TEXT,
  p_phone TEXT DEFAULT NULL,
  p_timezone TEXT DEFAULT 'Asia/Ulaanbaatar',
  p_locale TEXT DEFAULT 'mn'
)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_org_id UUID;
  v_uid UUID := auth.uid();
  v_email TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF EXISTS (SELECT 1 FROM profiles WHERE id = v_uid) THEN
    RAISE EXCEPTION 'Profile already exists';
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

  INSERT INTO organizations (name, timezone, default_locale)
  VALUES (p_org_name, p_timezone, p_locale)
  RETURNING id INTO v_org_id;

  INSERT INTO payroll_settings (org_id) VALUES (v_org_id);

  INSERT INTO profiles (id, org_id, full_name, email, phone, role, locale)
  VALUES (v_uid, v_org_id, p_full_name, v_email, p_phone, 'admin', p_locale);

  INSERT INTO shifts (org_id, name, start_time, end_time, break_minutes, grace_minutes)
  VALUES (v_org_id, 'Өдрийн ээлж / Day Shift', '09:00', '18:00', 60, 10);

  RETURN v_org_id;
END;
$$;

-- Invite redemption helper
CREATE OR REPLACE FUNCTION public.accept_employee_invite(
  p_invite_code TEXT,
  p_full_name TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_target RECORD;
BEGIN
  SELECT * INTO v_target
  FROM profiles
  WHERE invite_code = upper(trim(p_invite_code))
    AND invite_accepted_at IS NULL
    AND is_active = TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or expired invite code';
  END IF;

  RETURN jsonb_build_object(
    'org_id', v_target.org_id,
    'full_name', COALESCE(p_full_name, v_target.full_name),
    'email', v_target.email,
    'role', v_target.role
  );
END;
$$;

-- Audit trigger for attendance changes
CREATE OR REPLACE FUNCTION public.trg_audit_attendance()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.clock_in_at IS DISTINCT FROM NEW.clock_in_at
     OR OLD.clock_out_at IS DISTINCT FROM NEW.clock_out_at
     OR OLD.late_minutes IS DISTINCT FROM NEW.late_minutes
     OR OLD.worked_minutes IS DISTINCT FROM NEW.worked_minutes
     OR OLD.source IS DISTINCT FROM NEW.source) THEN
    INSERT INTO audit_log (org_id, actor_id, entity_type, entity_id, action, old_values, new_values)
    VALUES (
      NEW.org_id,
      auth.uid(),
      'attendance_records',
      NEW.id,
      'update',
      jsonb_build_object('clock_in_at', OLD.clock_in_at, 'clock_out_at', OLD.clock_out_at, 'late_minutes', OLD.late_minutes, 'worked_minutes', OLD.worked_minutes),
      jsonb_build_object('clock_in_at', NEW.clock_in_at, 'clock_out_at', NEW.clock_out_at, 'late_minutes', NEW.late_minutes, 'worked_minutes', NEW.worked_minutes)
    );
  ELSIF TG_OP = 'INSERT' AND NEW.source IN ('admin_manual', 'request_correction') THEN
    INSERT INTO audit_log (org_id, actor_id, entity_type, entity_id, action, new_values)
    VALUES (
      NEW.org_id,
      auth.uid(),
      'attendance_records',
      NEW.id,
      'insert',
      jsonb_build_object('clock_in_at', NEW.clock_in_at, 'clock_out_at', NEW.clock_out_at, 'source', NEW.source)
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS audit_attendance_trg ON attendance_records;
CREATE TRIGGER audit_attendance_trg
AFTER INSERT OR UPDATE ON attendance_records
FOR EACH ROW EXECUTE FUNCTION public.trg_audit_attendance();

-- Side effects when a request is approved (forgot_clock -> attendance, leave -> balance)
CREATE OR REPLACE FUNCTION public.trg_request_approved()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_days INTEGER;
BEGIN
  IF OLD.status = 'pending' AND NEW.status = 'approved' THEN
    IF NEW.type = 'forgot_clock' AND NEW.corrected_clock_in IS NOT NULL THEN
      INSERT INTO attendance_records (
        org_id, user_id, work_date, clock_in_at, clock_out_at,
        inside_geofence, is_remote, source, notes
      ) VALUES (
        NEW.org_id, NEW.user_id, NEW.start_date,
        NEW.corrected_clock_in, NEW.corrected_clock_out,
        TRUE, FALSE, 'request_correction', NEW.reason
      )
      ON CONFLICT DO NOTHING;
    ELSIF NEW.type = 'leave_annual' THEN
      v_days := (NEW.end_date - NEW.start_date) + 1;
      UPDATE profiles
      SET annual_leave_balance = GREATEST(0, annual_leave_balance - v_days),
          updated_at = NOW()
      WHERE id = NEW.user_id;
    END IF;

    INSERT INTO notifications (org_id, user_id, title, body, category)
    VALUES (
      NEW.org_id,
      NEW.user_id,
      'Хүсэлт зөвшөөрөгдлөө / Request Approved',
      COALESCE(NEW.approver_comment, NEW.reason),
      'request'
    );
  ELSIF OLD.status = 'pending' AND NEW.status = 'rejected' THEN
    INSERT INTO notifications (org_id, user_id, title, body, category)
    VALUES (
      NEW.org_id,
      NEW.user_id,
      'Хүсэлт татгалзагдлаа / Request Rejected',
      COALESCE(NEW.approver_comment, NEW.reason),
      'request'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS request_approved_trg ON requests;
CREATE TRIGGER request_approved_trg
AFTER UPDATE ON requests
FOR EACH ROW EXECUTE FUNCTION public.trg_request_approved();

-- ----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile_work_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE request_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;

-- Organizations
CREATE POLICY org_select ON organizations FOR SELECT USING (id = current_user_org_id());
CREATE POLICY org_update ON organizations FOR UPDATE USING (id = current_user_org_id() AND is_org_admin());

-- Departments
CREATE POLICY dept_select ON departments FOR SELECT USING (org_id = current_user_org_id());
CREATE POLICY dept_all_admin ON departments FOR ALL USING (org_id = current_user_org_id() AND is_org_admin())
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

-- Work Locations
CREATE POLICY loc_select ON work_locations FOR SELECT USING (org_id = current_user_org_id());
CREATE POLICY loc_all_admin ON work_locations FOR ALL USING (org_id = current_user_org_id() AND is_org_admin())
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

-- Shifts
CREATE POLICY shift_select ON shifts FOR SELECT USING (org_id = current_user_org_id());
CREATE POLICY shift_all_admin ON shifts FOR ALL USING (org_id = current_user_org_id() AND is_org_admin())
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

-- Profiles
CREATE POLICY prof_select ON profiles FOR SELECT USING (org_id = current_user_org_id());
CREATE POLICY prof_update_self ON profiles FOR UPDATE USING (id = auth.uid())
  WITH CHECK (id = auth.uid() AND org_id = current_user_org_id() AND role = (SELECT role FROM profiles WHERE id = auth.uid()));
CREATE POLICY prof_all_admin ON profiles FOR ALL USING (org_id = current_user_org_id() AND is_org_admin())
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

-- Profile Work Locations
CREATE POLICY pwl_select ON profile_work_locations FOR SELECT USING (org_id = current_user_org_id());
CREATE POLICY pwl_all_admin ON profile_work_locations FOR ALL USING (org_id = current_user_org_id() AND is_org_admin())
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

-- Shift Assignments
CREATE POLICY sa_select ON shift_assignments FOR SELECT USING (org_id = current_user_org_id());
CREATE POLICY sa_all_admin ON shift_assignments FOR ALL USING (org_id = current_user_org_id() AND is_org_admin())
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

-- Holidays
CREATE POLICY hol_select ON holidays FOR SELECT USING (org_id = current_user_org_id());
CREATE POLICY hol_all_admin ON holidays FOR ALL USING (org_id = current_user_org_id() AND is_org_admin())
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

-- Attendance Records: Employees can READ own, INSERT own clock-in, and ONLY close their open clock_out_at (cannot edit historical times)
CREATE POLICY att_select ON attendance_records FOR SELECT
  USING (org_id = current_user_org_id() AND (user_id = auth.uid() OR is_org_admin()));
CREATE POLICY att_insert_self ON attendance_records FOR INSERT
  WITH CHECK (org_id = current_user_org_id() AND user_id = auth.uid() AND source IN ('mobile', 'offline_sync'));
CREATE POLICY att_clock_out_self ON attendance_records FOR UPDATE
  USING (org_id = current_user_org_id() AND user_id = auth.uid() AND clock_out_at IS NULL)
  WITH CHECK (org_id = current_user_org_id() AND user_id = auth.uid());
CREATE POLICY att_all_admin ON attendance_records FOR ALL
  USING (org_id = current_user_org_id() AND is_org_admin())
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

-- Requests
CREATE POLICY req_select ON requests FOR SELECT
  USING (org_id = current_user_org_id() AND (user_id = auth.uid() OR is_org_admin()));
CREATE POLICY req_insert_self ON requests FOR INSERT
  WITH CHECK (org_id = current_user_org_id() AND user_id = auth.uid() AND status = 'pending');
CREATE POLICY req_cancel_self ON requests FOR UPDATE
  USING (org_id = current_user_org_id() AND user_id = auth.uid() AND status = 'pending')
  WITH CHECK (org_id = current_user_org_id() AND user_id = auth.uid() AND status IN ('pending', 'cancelled'));
CREATE POLICY req_update_admin ON requests FOR UPDATE
  USING (org_id = current_user_org_id() AND is_org_admin())
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

-- Request Attachments
CREATE POLICY ra_select ON request_attachments FOR SELECT
  USING (org_id = current_user_org_id());
CREATE POLICY ra_insert ON request_attachments FOR INSERT
  WITH CHECK (org_id = current_user_org_id());

-- Payroll Settings, Runs, Items
CREATE POLICY ps_select ON payroll_settings FOR SELECT USING (org_id = current_user_org_id());
CREATE POLICY ps_all_admin ON payroll_settings FOR ALL USING (org_id = current_user_org_id() AND is_org_admin())
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

CREATE POLICY pr_select ON payroll_runs FOR SELECT USING (org_id = current_user_org_id());
CREATE POLICY pr_all_admin ON payroll_runs FOR ALL USING (org_id = current_user_org_id() AND is_org_admin())
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

CREATE POLICY pi_select ON payroll_items FOR SELECT
  USING (org_id = current_user_org_id() AND (user_id = auth.uid() OR is_org_admin()));
CREATE POLICY pi_all_admin ON payroll_items FOR ALL
  USING (org_id = current_user_org_id() AND is_org_admin())
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

-- Announcements & Notifications
CREATE POLICY ann_select ON announcements FOR SELECT USING (org_id = current_user_org_id());
CREATE POLICY ann_all_admin ON announcements FOR ALL USING (org_id = current_user_org_id() AND is_org_admin())
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

CREATE POLICY notif_select ON notifications FOR SELECT USING (user_id = auth.uid());
CREATE POLICY notif_update ON notifications FOR UPDATE USING (user_id = auth.uid());
CREATE POLICY notif_insert_admin ON notifications FOR INSERT
  WITH CHECK (org_id = current_user_org_id() AND is_org_admin());

-- Audit Log (read-only for admins)
CREATE POLICY audit_select_admin ON audit_log FOR SELECT
  USING (org_id = current_user_org_id() AND is_org_admin());

-- ----------------------------------------------------------------------------
-- 6. STORAGE BUCKETS (Selfies & Request Attachments)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('attendance-selfies', 'attendance-selfies', false),
       ('request-attachments', 'request-attachments', false)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 7. SEED DATA (Demo Organization: Монгол Тек ХХК)
-- Note: Create the auth.users accounts first via Supabase Dashboard or Auth API
-- with these emails & password "TimelyDemo2026!":
--   admin@mongoltech.mn      (Admin / HR)
--   batbold@mongoltech.mn    (Employee - Engineering)
--   sarantuya@mongoltech.mn  (Employee - Finance, remote allowed)
--   temuulen@mongoltech.mn   (Employee - Operations)
-- Then uncomment the profile UUID linkage or run the block below.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_org_id     UUID := '11111111-1111-4111-8111-111111111111';
  v_dept_eng   UUID := '22222222-2222-4222-8222-222222222201';
  v_dept_fin   UUID := '22222222-2222-4222-8222-222222222202';
  v_dept_ops   UUID := '22222222-2222-4222-8222-222222222203';
  v_loc_hq     UUID := '33333333-3333-4333-8333-333333333301';
  v_loc_khan   UUID := '33333333-3333-4333-8333-333333333302';
  v_shift_day  UUID := '44444444-4444-4444-8444-444444444401';
  v_shift_eve  UUID := '44444444-4444-4444-8444-444444444402';
BEGIN
  INSERT INTO organizations (id, name, registration_number, timezone, default_locale, selfie_required, geofence_strict)
  VALUES (v_org_id, 'Монгол Тек ХХК', '5123456', 'Asia/Ulaanbaatar', 'mn', false, true)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO payroll_settings (org_id) VALUES (v_org_id) ON CONFLICT (org_id) DO NOTHING;

  INSERT INTO departments (id, org_id, name, code) VALUES
    (v_dept_eng, v_org_id, 'Инженерчлэл', 'ENG'),
    (v_dept_fin, v_org_id, 'Санхүү', 'FIN'),
    (v_dept_ops, v_org_id, 'Үйл ажиллагаа', 'OPS')
  ON CONFLICT (id) DO NOTHING;

  -- Real Ulaanbaatar coordinates
  INSERT INTO work_locations (id, org_id, name, address, latitude, longitude, radius_meters) VALUES
    (v_loc_hq, v_org_id, 'Төв оффис (Сентрал Тауэр)', 'СБД, 8-р хороо, Сүхбаатарын талбай 2', 47.9185, 106.9176, 150),
    (v_loc_khan, v_org_id, 'Хан-Уул салбар', 'ХУД, 15-р хороо, Махатма Ганди гудамж', 47.9012, 106.9125, 200)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO shifts (id, org_id, name, start_time, end_time, break_minutes, grace_minutes, crosses_midnight) VALUES
    (v_shift_day, v_org_id, 'Үндсэн өдрийн ээлж', '09:00', '18:00', 60, 10, false),
    (v_shift_eve, v_org_id, 'Шөнийн ээлж', '22:00', '06:00', 45, 10, true)
  ON CONFLICT (id) DO NOTHING;

  -- Mongolia public holidays (sample year)
  INSERT INTO holidays (org_id, holiday_date, name_mn, name_en) VALUES
    (v_org_id, '2026-01-01', 'Шинэ жил', 'New Year''s Day'),
    (v_org_id, '2026-02-18', 'Цагаан сар (Шинийн 1)', 'Tsagaan Sar Day 1'),
    (v_org_id, '2026-02-19', 'Цагаан сар (Шинийн 2)', 'Tsagaan Sar Day 2'),
    (v_org_id, '2026-03-08', 'Олон улсын эмэгтэйчүүдийн өдөр', 'International Women''s Day'),
    (v_org_id, '2026-06-01', 'Хүүхдийн баяр', 'Children''s Day'),
    (v_org_id, '2026-07-11', 'Үндэсний их баяр наадам', 'Naadam Festival'),
    (v_org_id, '2026-07-12', 'Үндэсний их баяр наадам', 'Naadam Festival'),
    (v_org_id, '2026-11-26', 'Бүгд Найрамдах Улс тунхагласны өдөр', 'Republic Day'),
    (v_org_id, '2026-12-29', 'Үндэсний эрх чөлөө, тусгаар тогтнолын өдөр', 'Independence Day')
  ON CONFLICT (org_id, holiday_date) DO NOTHING;

  INSERT INTO announcements (org_id, title, body, pinned) VALUES
    (v_org_id, 'Цаг бүртгэлийн шинэ журам', 'Ирэх сараас эхлэн өглөөний 09:10-аас хойш ирсэн бүртгэлийг хоцролтоор тооцох тул цагаа барина уу.', true),
    (v_org_id, 'Жилийн эцсийн амралтын хүсэлт', 'Ээлжийн амралт авах хүсэлтээ дор хаяж 7 хоногийн өмнө Timely апп-аар илгээнэ үү.', false);
END $$;

-- Helper snippet to link auth users created in Supabase Auth Dashboard:
-- INSERT INTO profiles (id, org_id, department_id, default_shift_id, employee_code, full_name, email, phone, position, role, base_salary, allowances, remote_allowed)
-- SELECT id, '11111111-1111-4111-8111-111111111111',
--   CASE email
--     WHEN 'admin@mongoltech.mn' THEN '22222222-2222-4222-8222-222222222203'::uuid
--     WHEN 'batbold@mongoltech.mn' THEN '22222222-2222-4222-8222-222222222201'::uuid
--     WHEN 'sarantuya@mongoltech.mn' THEN '22222222-2222-4222-8222-222222222202'::uuid
--     ELSE '22222222-2222-4222-8222-222222222203'::uuid
--   END,
--   '44444444-4444-4444-8444-444444444401'::uuid,
--   CASE email
--     WHEN 'admin@mongoltech.mn' THEN 'MT-001'
--     WHEN 'batbold@mongoltech.mn' THEN 'MT-002'
--     WHEN 'sarantuya@mongoltech.mn' THEN 'MT-003'
--     ELSE 'MT-004'
--   END,
--   CASE email
--     WHEN 'admin@mongoltech.mn' THEN 'Энхтуяа Дорж'
--     WHEN 'batbold@mongoltech.mn' THEN 'Батболд Ганбат'
--     WHEN 'sarantuya@mongoltech.mn' THEN 'Сарантуяа Болд'
--     ELSE 'Тэмүүлэн Очир'
--   END,
--   email,
--   CASE email
--     WHEN 'admin@mongoltech.mn' THEN '+97699110001'
--     WHEN 'batbold@mongoltech.mn' THEN '+97699110002'
--     WHEN 'sarantuya@mongoltech.mn' THEN '+97699110003'
--     ELSE '+97699110004'
--   END,
--   CASE email
--     WHEN 'admin@mongoltech.mn' THEN 'Хүний нөөцийн захирал'
--     WHEN 'batbold@mongoltech.mn' THEN 'Ахлах инженер'
--     WHEN 'sarantuya@mongoltech.mn' THEN 'Нягтлан бодогч'
--     ELSE 'Үйл ажиллагааны мэргэжилтэн'
--   END,
--   CASE email WHEN 'admin@mongoltech.mn' THEN 'admin'::user_role ELSE 'employee'::user_role END,
--   CASE email
--     WHEN 'admin@mongoltech.mn' THEN 4200000
--     WHEN 'batbold@mongoltech.mn' THEN 3800000
--     WHEN 'sarantuya@mongoltech.mn' THEN 3200000
--     ELSE 2600000
--   END,
--   300000,
--   (email = 'sarantuya@mongoltech.mn')
-- FROM auth.users
-- WHERE email IN ('admin@mongoltech.mn', 'batbold@mongoltech.mn', 'sarantuya@mongoltech.mn', 'temuulen@mongoltech.mn')
-- ON CONFLICT (id) DO NOTHING;
