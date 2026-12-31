-- ============================================================================
-- EduBridge complete database setup (single file)
-- Run this ONCE in the Supabase SQL Editor on a new project.
-- It contains the former migrations 0001-0009, in order, unchanged.
-- Already-deployed projects that ran 0001-0009 need to do nothing.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- PART: 0001_initial_schema
-- ---------------------------------------------------------------------------
-- EduBridge School Management SaaS
-- Migration 0001: Complete 29-Table Multi-Tenant PostgreSQL Schema
-- Execute in Supabase SQL Editor in order: 0001 -> 0002 -> 0003

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 1. schools
CREATE TABLE IF NOT EXISTS public.schools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  motto TEXT,
  school_type TEXT NOT NULL DEFAULT 'combined' CHECK (school_type IN ('primary', 'secondary', 'combined')),
  email TEXT,
  phone TEXT,
  address TEXT,
  state TEXT DEFAULT 'Lagos',
  country TEXT DEFAULT 'Nigeria',
  logo_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. profiles (mirrors auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  avatar_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. school_memberships (multi-tenant RBAC)
CREATE TABLE IF NOT EXISTS public.school_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'school_admin', 'sub_admin', 'teacher', 'parent')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'pending', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, user_id)
);

-- 29. school_settings
CREATE TABLE IF NOT EXISTS public.school_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL UNIQUE REFERENCES public.schools(id) ON DELETE CASCADE,
  currency_code TEXT NOT NULL DEFAULT 'NGN',
  currency_symbol TEXT NOT NULL DEFAULT '₦',
  ca_weight INTEGER NOT NULL DEFAULT 40 CHECK (ca_weight BETWEEN 0 AND 100),
  exam_weight INTEGER NOT NULL DEFAULT 60 CHECK (exam_weight BETWEEN 0 AND 100),
  pass_mark NUMERIC(5,2) NOT NULL DEFAULT 50.00,
  show_class_rankings BOOLEAN NOT NULL DEFAULT TRUE,
  auto_notify_absence BOOLEAN NOT NULL DEFAULT TRUE,
  auto_notify_results BOOLEAN NOT NULL DEFAULT TRUE,
  auto_notify_fees BOOLEAN NOT NULL DEFAULT TRUE,
  grading_scale JSONB NOT NULL DEFAULT '[
    {"grade":"A1","min":75,"max":100,"remark":"Excellent"},
    {"grade":"B2","min":70,"max":74.99,"remark":"Very Good"},
    {"grade":"B3","min":65,"max":69.99,"remark":"Good"},
    {"grade":"C4","min":60,"max":64.99,"remark":"Credit"},
    {"grade":"C5","min":55,"max":59.99,"remark":"Credit"},
    {"grade":"C6","min":50,"max":54.99,"remark":"Credit"},
    {"grade":"D7","min":45,"max":49.99,"remark":"Pass"},
    {"grade":"E8","min":40,"max":44.99,"remark":"Pass"},
    {"grade":"F9","min":0,"max":39.99,"remark":"Fail"}
  ]'::jsonb,
  bank_name TEXT,
  bank_account_name TEXT,
  bank_account_number TEXT,
  online_payments_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. academic_sessions
CREATE TABLE IF NOT EXISTS public.academic_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, name)
);

-- 13. terms
CREATE TABLE IF NOT EXISTS public.terms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  term_order INTEGER NOT NULL CHECK (term_order BETWEEN 1 AND 3),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, term_order)
);

-- 7. teachers
CREATE TABLE IF NOT EXISTS public.teachers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  staff_number TEXT NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  qualification TEXT,
  specialization TEXT,
  employment_date DATE DEFAULT CURRENT_DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, staff_number),
  UNIQUE (school_id, email)
);

-- 8. classes
CREATE TABLE IF NOT EXISTS public.classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  level_category TEXT NOT NULL CHECK (level_category IN ('nursery', 'primary', 'jss', 'sss')),
  level_order INTEGER NOT NULL DEFAULT 1,
  arm TEXT NOT NULL DEFAULT 'A',
  class_teacher_id UUID REFERENCES public.teachers(id) ON DELETE SET NULL,
  capacity INTEGER NOT NULL DEFAULT 40,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, name, arm)
);

-- 10. subjects
CREATE TABLE IF NOT EXISTS public.subjects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  level_category TEXT NOT NULL DEFAULT 'all' CHECK (level_category IN ('all', 'nursery', 'primary', 'jss', 'sss')),
  is_core BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, code)
);

-- 11. teacher_assignments
CREATE TABLE IF NOT EXISTS public.teacher_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id UUID REFERENCES public.subjects(id) ON DELETE CASCADE,
  is_class_teacher BOOLEAN NOT NULL DEFAULT FALSE,
  schedule_summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (teacher_id, class_id, subject_id)
);

-- 4. students
CREATE TABLE IF NOT EXISTS public.students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  admission_number TEXT NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  middle_name TEXT,
  gender TEXT NOT NULL CHECK (gender IN ('male', 'female')),
  date_of_birth DATE,
  blood_group TEXT,
  address TEXT,
  state_of_origin TEXT,
  current_class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL,
  photo_url TEXT,
  guardian_name TEXT,
  guardian_phone TEXT,
  guardian_email TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'graduated', 'transferred')),
  admission_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, admission_number)
);

-- 5. parents
CREATE TABLE IF NOT EXISTS public.parents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  occupation TEXT,
  address TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, email)
);

-- 6. student_guardians
CREATE TABLE IF NOT EXISTS public.student_guardians (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  parent_id UUID NOT NULL REFERENCES public.parents(id) ON DELETE CASCADE,
  relationship TEXT NOT NULL DEFAULT 'Parent',
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, parent_id)
);

-- 9. class_enrolments
CREATE TABLE IF NOT EXISTS public.class_enrolments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'promoted', 'withdrawn')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, session_id)
);

-- 14. attendance
CREATE TABLE IF NOT EXISTS public.attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  term_id UUID REFERENCES public.terms(id) ON DELETE SET NULL,
  attendance_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'late')),
  remarks TEXT,
  marked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_submitted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, attendance_date)
);

-- 15. assignments
CREATE TABLE IF NOT EXISTS public.assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  term_id UUID REFERENCES public.terms(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  instructions TEXT NOT NULL,
  due_date TIMESTAMPTZ NOT NULL,
  max_score NUMERIC(5,2) NOT NULL DEFAULT 20.00,
  attachment_url TEXT,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. assignment_submissions
CREATE TABLE IF NOT EXISTS public.assignment_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  assignment_id UUID NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  submission_text TEXT,
  attachment_url TEXT,
  score NUMERIC(5,2),
  teacher_feedback TEXT,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('pending', 'submitted', 'graded', 'late')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  graded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (assignment_id, student_id)
);

-- 17. examinations
CREATE TABLE IF NOT EXISTS public.examinations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE CASCADE,
  term_id UUID NOT NULL REFERENCES public.terms(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  start_date DATE,
  end_date DATE,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'ongoing', 'grading', 'published')),
  results_published BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. assessments (CA components or exam schedule slots)
CREATE TABLE IF NOT EXISTS public.assessments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  examination_id UUID REFERENCES public.examinations(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  assessment_type TEXT NOT NULL CHECK (assessment_type IN ('ca1', 'ca2', 'exam', 'practical')),
  max_score NUMERIC(5,2) NOT NULL DEFAULT 20.00,
  assessment_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. student_scores
CREATE TABLE IF NOT EXISTS public.student_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  examination_id UUID NOT NULL REFERENCES public.examinations(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  ca1_score NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (ca1_score BETWEEN 0 AND 20),
  ca2_score NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (ca2_score BETWEEN 0 AND 20),
  exam_score NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (exam_score BETWEEN 0 AND 60),
  total_score NUMERIC(5,2) GENERATED ALWAYS AS (ca1_score + ca2_score + exam_score) STORED,
  grade TEXT,
  remark TEXT,
  teacher_comment TEXT,
  is_submitted BOOLEAN NOT NULL DEFAULT FALSE,
  entered_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (examination_id, student_id, subject_id)
);

-- 20. report_cards
CREATE TABLE IF NOT EXISTS public.report_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  examination_id UUID NOT NULL REFERENCES public.examinations(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  term_id UUID NOT NULL REFERENCES public.terms(id) ON DELETE CASCADE,
  total_obtained NUMERIC(7,2) NOT NULL DEFAULT 0,
  average_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  class_position INTEGER,
  total_students_in_class INTEGER,
  class_teacher_remark TEXT,
  principal_remark TEXT,
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (examination_id, student_id)
);

-- 21. fee_categories
CREATE TABLE IF NOT EXISTS public.fee_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  default_amount NUMERIC(12,2) NOT NULL CHECK (default_amount >= 0),
  is_mandatory BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, name)
);

-- 22. student_fees
CREATE TABLE IF NOT EXISTS public.student_fees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL,
  term_id UUID NOT NULL REFERENCES public.terms(id) ON DELETE CASCADE,
  fee_category_id UUID NOT NULL REFERENCES public.fee_categories(id) ON DELETE RESTRICT,
  amount_due NUMERIC(12,2) NOT NULL CHECK (amount_due >= 0),
  amount_paid NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partial', 'paid', 'waived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, term_id, fee_category_id)
);

-- 23. payments
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_fee_id UUID NOT NULL REFERENCES public.student_fees(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'NGN',
  payment_method TEXT NOT NULL CHECK (payment_method IN ('flutterwave', 'paystack', 'bank_transfer', 'cash', 'pos')),
  reference TEXT NOT NULL,
  gateway_transaction_id TEXT,
  receipt_number TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'failed', 'reversed')),
  paid_by_name TEXT,
  notes TEXT,
  recorded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_reference_key;
CREATE UNIQUE INDEX IF NOT EXISTS payments_school_reference_key ON public.payments (school_id, reference);

-- 24. announcements
CREATE TABLE IF NOT EXISTS public.announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_audience TEXT NOT NULL DEFAULT 'all' CHECK (target_audience IN ('all', 'teachers', 'parents', 'class')),
  target_class_id UUID REFERENCES public.classes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'important', 'urgent')),
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 25. messages
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  student_id UUID REFERENCES public.students(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 26. notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('announcement', 'absence', 'result', 'assignment', 'fee', 'event', 'message')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  link_path TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 27. school_events
CREATE TABLE IF NOT EXISTS public.school_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  event_type TEXT NOT NULL DEFAULT 'event' CHECK (event_type IN ('event', 'examination', 'holiday', 'pta', 'sports')),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  location TEXT,
  audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'teachers', 'parents')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 28. lesson_notes
CREATE TABLE IF NOT EXISTS public.lesson_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  term_id UUID REFERENCES public.terms(id) ON DELETE SET NULL,
  week_number INTEGER NOT NULL DEFAULT 1,
  topic TEXT NOT NULL,
  objectives TEXT,
  content TEXT NOT NULL,
  material_url TEXT,
  scheduled_for DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_memberships_user ON public.school_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_memberships_school_role ON public.school_memberships(school_id, role);
CREATE INDEX IF NOT EXISTS idx_students_school_class ON public.students(school_id, current_class_id);
CREATE INDEX IF NOT EXISTS idx_students_school_status ON public.students(school_id, status);
CREATE INDEX IF NOT EXISTS idx_guardians_parent ON public.student_guardians(parent_id);
CREATE INDEX IF NOT EXISTS idx_guardians_student ON public.student_guardians(student_id);
CREATE INDEX IF NOT EXISTS idx_teacher_assign_teacher ON public.teacher_assignments(teacher_id);
CREATE INDEX IF NOT EXISTS idx_teacher_assign_class ON public.teacher_assignments(class_id);
CREATE INDEX IF NOT EXISTS idx_attendance_school_date ON public.attendance(school_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_attendance_class_date ON public.attendance(class_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_attendance_student ON public.attendance(student_id);
CREATE INDEX IF NOT EXISTS idx_assignments_class ON public.assignments(class_id, due_date);
CREATE INDEX IF NOT EXISTS idx_submissions_assignment ON public.assignment_submissions(assignment_id);
CREATE INDEX IF NOT EXISTS idx_scores_exam_class ON public.student_scores(examination_id, class_id);
CREATE INDEX IF NOT EXISTS idx_scores_student ON public.student_scores(student_id);
CREATE INDEX IF NOT EXISTS idx_report_cards_student ON public.report_cards(student_id);
CREATE INDEX IF NOT EXISTS idx_student_fees_student ON public.student_fees(student_id, term_id);
CREATE INDEX IF NOT EXISTS idx_student_fees_school_status ON public.student_fees(school_id, status);
CREATE INDEX IF NOT EXISTS idx_payments_school_paid ON public.payments(school_id, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_student ON public.payments(student_id);
CREATE INDEX IF NOT EXISTS idx_announcements_school ON public.announcements(school_id, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_recipient ON public.messages(recipient_id, is_read);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_school_start ON public.school_events(school_id, start_at);
CREATE INDEX IF NOT EXISTS idx_lesson_notes_class ON public.lesson_notes(class_id, week_number);

-- Attach updated_at triggers to all tables
DO $$
DECLARE
  tbl TEXT;
  tbls TEXT[] := ARRAY[
    'schools','profiles','school_memberships','school_settings','academic_sessions','terms',
    'teachers','classes','subjects','teacher_assignments','students','parents','student_guardians',
    'class_enrolments','attendance','assignments','assignment_submissions','examinations',
    'assessments','student_scores','report_cards','fee_categories','student_fees','payments',
    'announcements','messages','notifications','school_events','lesson_notes'
  ];
BEGIN
  FOREACH tbl IN ARRAY tbls LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();', tbl, tbl);
  END LOOP;
END $$;

-- Sync auth.users -> public.profiles automatically
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, phone)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(COALESCE(NEW.email, 'User'), '@', 1)),
    NEW.raw_user_meta_data->>'phone'
  )
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Atomic School Onboarding RPC for Self-Serve School Administrators
CREATE OR REPLACE FUNCTION public.register_school_workspace(
  p_school_name TEXT,
  p_school_type TEXT DEFAULT 'combined',
  p_state TEXT DEFAULT 'Lagos',
  p_phone TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_school_id UUID;
  v_session_id UUID;
  v_slug TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to register a school';
  END IF;

  -- Single-school lock: only one school can be created on the platform
  IF EXISTS (SELECT 1 FROM public.schools LIMIT 1) THEN
    RAISE EXCEPTION 'A school has already been created. New users must register as a Teacher or Parent and await administrator approval.';
  END IF;

  v_slug := lower(regexp_replace(trim(p_school_name), '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(gen_random_uuid()::text, 1, 6);

  INSERT INTO public.schools (name, slug, school_type, state, phone, address, email)
  SELECT p_school_name, v_slug, COALESCE(p_school_type, 'combined'), COALESCE(p_state, 'Lagos'), p_phone, p_address, p.email
  FROM public.profiles p WHERE p.id = v_user_id
  RETURNING id INTO v_school_id;

  -- Creator becomes the Ultimate Admin (super_admin)
  INSERT INTO public.school_memberships (school_id, user_id, role, status)
  VALUES (v_school_id, v_user_id, 'super_admin', 'active');

  INSERT INTO public.school_settings (school_id) VALUES (v_school_id);

  INSERT INTO public.academic_sessions (school_id, name, start_date, end_date, is_current)
  VALUES (v_school_id, to_char(CURRENT_DATE, 'YYYY') || '/' || to_char(CURRENT_DATE + INTERVAL '1 year', 'YYYY'), CURRENT_DATE, CURRENT_DATE + INTERVAL '10 months', TRUE)
  RETURNING id INTO v_session_id;

  INSERT INTO public.terms (school_id, session_id, name, term_order, start_date, end_date, is_current)
  VALUES
    (v_school_id, v_session_id, 'First Term', 1, CURRENT_DATE, CURRENT_DATE + INTERVAL '3 months', TRUE),
    (v_school_id, v_session_id, 'Second Term', 2, CURRENT_DATE + INTERVAL '4 months', CURRENT_DATE + INTERVAL '7 months', FALSE),
    (v_school_id, v_session_id, 'Third Term', 3, CURRENT_DATE + INTERVAL '8 months', CURRENT_DATE + INTERVAL '10 months', FALSE);

  -- Seed Nigerian class levels based on school_type
  IF p_school_type IN ('primary', 'combined') THEN
    INSERT INTO public.classes (school_id, name, level_category, level_order, arm)
    VALUES
      (v_school_id, 'Primary 1', 'primary', 1, 'A'),
      (v_school_id, 'Primary 2', 'primary', 2, 'A'),
      (v_school_id, 'Primary 3', 'primary', 3, 'A'),
      (v_school_id, 'Primary 4', 'primary', 4, 'A'),
      (v_school_id, 'Primary 5', 'primary', 5, 'A'),
      (v_school_id, 'Primary 6', 'primary', 6, 'A');
  END IF;

  IF p_school_type IN ('secondary', 'combined') THEN
    INSERT INTO public.classes (school_id, name, level_category, level_order, arm)
    VALUES
      (v_school_id, 'JSS 1', 'jss', 7, 'A'),
      (v_school_id, 'JSS 2', 'jss', 8, 'A'),
      (v_school_id, 'JSS 3', 'jss', 9, 'A'),
      (v_school_id, 'SSS 1', 'sss', 10, 'A'),
      (v_school_id, 'SSS 2', 'sss', 11, 'A'),
      (v_school_id, 'SSS 3', 'sss', 12, 'A');
  END IF;

  -- Seed core Nigerian subjects
  INSERT INTO public.subjects (school_id, name, code, level_category, is_core)
  VALUES
    (v_school_id, 'English Language', 'ENG', 'all', TRUE),
    (v_school_id, 'Mathematics', 'MTH', 'all', TRUE),
    (v_school_id, 'Basic Science', 'BSC', 'primary', TRUE),
    (v_school_id, 'Civic Education', 'CIV', 'all', TRUE),
    (v_school_id, 'Computer Studies', 'ICT', 'all', FALSE);

  -- Seed default fee categories
  INSERT INTO public.fee_categories (school_id, name, description, default_amount, is_mandatory)
  VALUES
    (v_school_id, 'Tuition Fee', 'Standard termly tuition fee', 65000, TRUE),
    (v_school_id, 'Development Levy', 'Campus maintenance & ICT levy', 15000, TRUE),
    (v_school_id, 'Uniform & Books', 'Termly textbooks and school kit', 22000, FALSE);

  RETURN v_school_id;
END;
$$;

-- Public website text, photos, layout and section order, edited on the admin Website page.
-- Everything in here is public: get_school_bootstrap_status returns it to visitors.
ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS site_config JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.schools DROP CONSTRAINT IF EXISTS schools_site_config_chk;
ALTER TABLE public.schools ADD CONSTRAINT schools_site_config_chk
  CHECK (jsonb_typeof(site_config) = 'object' AND length(site_config::text) <= 100000);

-- Public-safe bootstrap check (returns whether the single school exists, without exposing PII)
CREATE OR REPLACE FUNCTION public.get_school_bootstrap_status()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT jsonb_build_object('has_school', TRUE, 'school_id', s.id, 'school_name', s.name)
      FROM public.schools s
      ORDER BY s.created_at ASC
      LIMIT 1
    ),
    jsonb_build_object('has_school', FALSE, 'school_id', NULL, 'school_name', NULL)
  );
$$;

GRANT EXECUTE ON FUNCTION public.get_school_bootstrap_status() TO anon, authenticated;

-- Teacher / Parent self-signup request (always created as pending until Admin approves)
CREATE OR REPLACE FUNCTION public.request_school_membership(p_role TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_school_id UUID;
  v_membership_id UUID;
  v_user_name TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_role NOT IN ('teacher', 'parent') THEN
    RAISE EXCEPTION 'Self-signup is only permitted for teacher or parent roles';
  END IF;

  SELECT id INTO v_school_id FROM public.schools ORDER BY created_at ASC LIMIT 1;
  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'No school has been created yet';
  END IF;

  SELECT full_name INTO v_user_name FROM public.profiles WHERE id = v_user_id;

  INSERT INTO public.school_memberships (school_id, user_id, role, status)
  VALUES (v_school_id, v_user_id, p_role, 'pending')
  ON CONFLICT (school_id, user_id) DO UPDATE
    SET updated_at = NOW()
  RETURNING id INTO v_membership_id;

  -- Notify active school admins & ultimate admin of pending signup
  INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
  SELECT v_school_id, sm.user_id, 'announcement', 'New Signup Pending Approval',
    COALESCE(v_user_name, 'A new user') || ' signed up as a ' || p_role || ' and is awaiting your approval.',
    '/users'
  FROM public.school_memberships sm
  WHERE sm.school_id = v_school_id
    AND sm.status = 'active'
    AND sm.role IN ('super_admin', 'school_admin', 'sub_admin');

  RETURN v_membership_id;
END;
$$;


-- ---------------------------------------------------------------------------
-- PART: 0002_rls_and_security
-- ---------------------------------------------------------------------------
-- EduBridge School Management SaaS
-- Migration 0002: Row Level Security (RLS) Policies & Secure Database Functions

-- Helper Functions (SECURITY DEFINER to prevent recursive RLS overhead)
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.school_memberships
    WHERE user_id = auth.uid() AND role = 'super_admin' AND status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.has_school_role(p_school_id UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.school_memberships
    WHERE school_id = p_school_id
      AND user_id = auth.uid()
      AND status = 'active'
      AND (role = ANY(p_roles) OR role = 'super_admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_school_member(p_school_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_school_role(p_school_id, ARRAY['super_admin','school_admin','sub_admin','teacher','parent']);
$$;

CREATE OR REPLACE FUNCTION public.is_school_admin(p_school_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_school_role(p_school_id, ARRAY['super_admin','school_admin','sub_admin']);
$$;

CREATE OR REPLACE FUNCTION public.current_teacher_id(p_school_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.teachers
  WHERE school_id = p_school_id AND user_id = auth.uid() AND is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_parent_id(p_school_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.parents
  WHERE school_id = p_school_id AND user_id = auth.uid() AND is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_teacher_assigned_class(p_school_id UUID, p_class_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.classes c
    JOIN public.teachers t ON t.id = c.class_teacher_id
    WHERE c.id = p_class_id AND c.school_id = p_school_id AND t.user_id = auth.uid() AND t.is_active = TRUE
  )
  OR EXISTS (
    SELECT 1 FROM public.teacher_assignments ta
    JOIN public.teachers t ON t.id = ta.teacher_id
    WHERE ta.class_id = p_class_id AND ta.school_id = p_school_id AND t.user_id = auth.uid() AND t.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_teacher_for_student(p_school_id UUID, p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = p_student_id
      AND s.school_id = p_school_id
      AND s.current_class_id IS NOT NULL
      AND public.is_teacher_assigned_class(p_school_id, s.current_class_id)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_parent_of_student(p_school_id UUID, p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.student_guardians sg
    JOIN public.parents p ON p.id = sg.parent_id
    WHERE sg.student_id = p_student_id
      AND sg.school_id = p_school_id
      AND p.user_id = auth.uid()
      AND p.is_active = TRUE
  );
$$;

-- Enable RLS across all 29 tables
ALTER TABLE public.schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_enrolments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.examinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_fees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_notes ENABLE ROW LEVEL SECURITY;

-- 1. schools
DROP POLICY IF EXISTS schools_select ON public.schools;
CREATE POLICY schools_select ON public.schools FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.school_memberships sm
      WHERE sm.school_id = schools.id AND sm.user_id = auth.uid()
    )
    OR public.is_super_admin()
  );
DROP POLICY IF EXISTS schools_update ON public.schools;
CREATE POLICY schools_update ON public.schools FOR UPDATE
  USING (public.is_school_admin(id)) WITH CHECK (public.is_school_admin(id));

-- 2. profiles
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT
  USING (
    id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.school_memberships sm1
      JOIN public.school_memberships sm2 ON sm1.school_id = sm2.school_id
      WHERE sm1.user_id = auth.uid() AND sm2.user_id = profiles.id AND sm1.status = 'active'
    )
  );
DROP POLICY IF EXISTS profiles_update_self ON public.profiles;
CREATE POLICY profiles_update_self ON public.profiles FOR UPDATE
  USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- 3. school_memberships (Prevent self-role escalation and protect super_admin!)
DROP POLICY IF EXISTS memberships_select ON public.school_memberships;
CREATE POLICY memberships_select ON public.school_memberships FOR SELECT
  USING (user_id = auth.uid() OR public.is_school_admin(school_id));
DROP POLICY IF EXISTS memberships_insert_admin ON public.school_memberships;
CREATE POLICY memberships_insert_admin ON public.school_memberships FOR INSERT
  WITH CHECK (public.is_school_admin(school_id) AND role <> 'super_admin');
DROP POLICY IF EXISTS memberships_update_admin ON public.school_memberships;
CREATE POLICY memberships_update_admin ON public.school_memberships FOR UPDATE
  USING (public.is_school_admin(school_id) AND user_id <> auth.uid() AND role <> 'super_admin')
  WITH CHECK (public.is_school_admin(school_id) AND role <> 'super_admin');
DROP POLICY IF EXISTS memberships_delete_admin ON public.school_memberships;
CREATE POLICY memberships_delete_admin ON public.school_memberships FOR DELETE
  USING (public.is_school_admin(school_id) AND user_id <> auth.uid() AND role <> 'super_admin');

-- 29. school_settings
DROP POLICY IF EXISTS settings_select ON public.school_settings;
CREATE POLICY settings_select ON public.school_settings FOR SELECT
  USING (public.is_school_member(school_id));
DROP POLICY IF EXISTS settings_manage ON public.school_settings;
CREATE POLICY settings_manage ON public.school_settings FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

-- 12. academic_sessions & 13. terms
DROP POLICY IF EXISTS sessions_select ON public.academic_sessions;
CREATE POLICY sessions_select ON public.academic_sessions FOR SELECT
  USING (public.is_school_member(school_id));
DROP POLICY IF EXISTS sessions_manage ON public.academic_sessions;
CREATE POLICY sessions_manage ON public.academic_sessions FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS terms_select ON public.terms;
CREATE POLICY terms_select ON public.terms FOR SELECT
  USING (public.is_school_member(school_id));
DROP POLICY IF EXISTS terms_manage ON public.terms;
CREATE POLICY terms_manage ON public.terms FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

-- 7. teachers
DROP POLICY IF EXISTS teachers_select ON public.teachers;
CREATE POLICY teachers_select ON public.teachers FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR user_id = auth.uid()
    OR public.is_school_member(school_id)
  );
DROP POLICY IF EXISTS teachers_manage ON public.teachers;
CREATE POLICY teachers_manage ON public.teachers FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

-- 8. classes & 10. subjects & 11. teacher_assignments
DROP POLICY IF EXISTS classes_select ON public.classes;
CREATE POLICY classes_select ON public.classes FOR SELECT
  USING (public.is_school_member(school_id));
DROP POLICY IF EXISTS classes_manage ON public.classes;
CREATE POLICY classes_manage ON public.classes FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS subjects_select ON public.subjects;
CREATE POLICY subjects_select ON public.subjects FOR SELECT
  USING (public.is_school_member(school_id));
DROP POLICY IF EXISTS subjects_manage ON public.subjects;
CREATE POLICY subjects_manage ON public.subjects FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS teacher_assign_select ON public.teacher_assignments;
CREATE POLICY teacher_assign_select ON public.teacher_assignments FOR SELECT
  USING (public.is_school_member(school_id));
DROP POLICY IF EXISTS teacher_assign_manage ON public.teacher_assignments;
CREATE POLICY teacher_assign_manage ON public.teacher_assignments FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

-- 4. students (Strict role-scoped read)
DROP POLICY IF EXISTS students_select ON public.students;
CREATE POLICY students_select ON public.students FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR (current_class_id IS NOT NULL AND public.is_teacher_assigned_class(school_id, current_class_id))
    OR public.is_parent_of_student(school_id, id)
  );
DROP POLICY IF EXISTS students_manage ON public.students;
CREATE POLICY students_manage ON public.students FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

-- 5. parents & 6. student_guardians
DROP POLICY IF EXISTS parents_select ON public.parents;
CREATE POLICY parents_select ON public.parents FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.student_guardians sg
      WHERE sg.parent_id = parents.id AND public.is_teacher_for_student(parents.school_id, sg.student_id)
    )
  );
DROP POLICY IF EXISTS parents_manage ON public.parents;
CREATE POLICY parents_manage ON public.parents FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS guardians_select ON public.student_guardians;
CREATE POLICY guardians_select ON public.student_guardians FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR public.is_parent_of_student(school_id, student_id)
    OR public.is_teacher_for_student(school_id, student_id)
  );
DROP POLICY IF EXISTS guardians_manage ON public.student_guardians;
CREATE POLICY guardians_manage ON public.student_guardians FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

-- 9. class_enrolments
DROP POLICY IF EXISTS enrolments_select ON public.class_enrolments;
CREATE POLICY enrolments_select ON public.class_enrolments FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
    OR public.is_parent_of_student(school_id, student_id)
  );
DROP POLICY IF EXISTS enrolments_manage ON public.class_enrolments;
CREATE POLICY enrolments_manage ON public.class_enrolments FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

-- 14. attendance
DROP POLICY IF EXISTS attendance_select ON public.attendance;
CREATE POLICY attendance_select ON public.attendance FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
    OR public.is_parent_of_student(school_id, student_id)
  );
DROP POLICY IF EXISTS attendance_insert ON public.attendance;
CREATE POLICY attendance_insert ON public.attendance FOR INSERT
  WITH CHECK (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
  );
DROP POLICY IF EXISTS attendance_update ON public.attendance;
CREATE POLICY attendance_update ON public.attendance FOR UPDATE
  USING (
    public.is_school_admin(school_id)
    OR (public.is_teacher_assigned_class(school_id, class_id) AND is_submitted = FALSE)
  )
  WITH CHECK (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
  );
DROP POLICY IF EXISTS attendance_delete ON public.attendance;
CREATE POLICY attendance_delete ON public.attendance FOR DELETE
  USING (public.is_school_admin(school_id));

-- 15. assignments & 16. assignment_submissions
DROP POLICY IF EXISTS assignments_select ON public.assignments;
CREATE POLICY assignments_select ON public.assignments FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
    OR EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.current_class_id = assignments.class_id AND public.is_parent_of_student(school_id, s.id)
    )
  );
DROP POLICY IF EXISTS assignments_manage ON public.assignments;
CREATE POLICY assignments_manage ON public.assignments FOR ALL
  USING (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
  )
  WITH CHECK (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
  );

DROP POLICY IF EXISTS submissions_select ON public.assignment_submissions;
CREATE POLICY submissions_select ON public.assignment_submissions FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR public.is_teacher_for_student(school_id, student_id)
    OR public.is_parent_of_student(school_id, student_id)
  );
DROP POLICY IF EXISTS submissions_insert_parent ON public.assignment_submissions;
CREATE POLICY submissions_insert_parent ON public.assignment_submissions FOR INSERT
  WITH CHECK (
    public.is_school_admin(school_id)
    OR public.is_parent_of_student(school_id, student_id)
    OR public.is_teacher_for_student(school_id, student_id)
  );
DROP POLICY IF EXISTS submissions_update_teacher ON public.assignment_submissions;
CREATE POLICY submissions_update_teacher ON public.assignment_submissions FOR UPDATE
  USING (
    public.is_school_admin(school_id)
    OR public.is_teacher_for_student(school_id, student_id)
  );

-- 17. examinations & 18. assessments
DROP POLICY IF EXISTS examinations_select ON public.examinations;
CREATE POLICY examinations_select ON public.examinations FOR SELECT
  USING (public.is_school_member(school_id));
DROP POLICY IF EXISTS examinations_manage ON public.examinations;
CREATE POLICY examinations_manage ON public.examinations FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS assessments_select ON public.assessments;
CREATE POLICY assessments_select ON public.assessments FOR SELECT
  USING (public.is_school_member(school_id));
DROP POLICY IF EXISTS assessments_manage ON public.assessments;
CREATE POLICY assessments_manage ON public.assessments FOR ALL
  USING (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
  )
  WITH CHECK (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
  );

-- 19. student_scores (Parents read-only on published exams; never write!)
DROP POLICY IF EXISTS scores_select ON public.student_scores;
CREATE POLICY scores_select ON public.student_scores FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
    OR (
      public.is_parent_of_student(school_id, student_id)
      AND EXISTS (
        SELECT 1 FROM public.examinations e
        WHERE e.id = student_scores.examination_id AND e.results_published = TRUE
      )
    )
  );
DROP POLICY IF EXISTS scores_insert ON public.student_scores;
CREATE POLICY scores_insert ON public.student_scores FOR INSERT
  WITH CHECK (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
  );
DROP POLICY IF EXISTS scores_update ON public.student_scores;
CREATE POLICY scores_update ON public.student_scores FOR UPDATE
  USING (
    public.is_school_admin(school_id)
    OR (public.is_teacher_assigned_class(school_id, class_id) AND is_submitted = FALSE)
  )
  WITH CHECK (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
  );
DROP POLICY IF EXISTS scores_delete ON public.student_scores;
CREATE POLICY scores_delete ON public.student_scores FOR DELETE
  USING (public.is_school_admin(school_id));

-- 20. report_cards
DROP POLICY IF EXISTS report_cards_select ON public.report_cards;
CREATE POLICY report_cards_select ON public.report_cards FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
    OR (public.is_parent_of_student(school_id, student_id) AND is_published = TRUE)
  );
DROP POLICY IF EXISTS report_cards_manage ON public.report_cards;
CREATE POLICY report_cards_manage ON public.report_cards FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

-- 21. fee_categories, 22. student_fees, 23. payments (Teachers strictly blocked!)
DROP POLICY IF EXISTS fee_categories_select ON public.fee_categories;
CREATE POLICY fee_categories_select ON public.fee_categories FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR public.has_school_role(school_id, ARRAY['parent'])
  );
DROP POLICY IF EXISTS fee_categories_manage ON public.fee_categories;
CREATE POLICY fee_categories_manage ON public.fee_categories FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS student_fees_select ON public.student_fees;
CREATE POLICY student_fees_select ON public.student_fees FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR public.is_parent_of_student(school_id, student_id)
  );
DROP POLICY IF EXISTS student_fees_manage ON public.student_fees;
CREATE POLICY student_fees_manage ON public.student_fees FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS payments_select ON public.payments;
CREATE POLICY payments_select ON public.payments FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR public.is_parent_of_student(school_id, student_id)
  );
DROP POLICY IF EXISTS payments_manage_admin ON public.payments;
CREATE POLICY payments_manage_admin ON public.payments FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

-- 24. announcements, 25. messages, 26. notifications, 27. school_events, 28. lesson_notes
DROP POLICY IF EXISTS announcements_select ON public.announcements;
CREATE POLICY announcements_select ON public.announcements FOR SELECT
  USING (public.is_school_member(school_id));
DROP POLICY IF EXISTS announcements_manage ON public.announcements;
CREATE POLICY announcements_manage ON public.announcements FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS messages_select ON public.messages;
CREATE POLICY messages_select ON public.messages FOR SELECT
  USING (sender_id = auth.uid() OR recipient_id = auth.uid() OR public.is_school_admin(school_id));
DROP POLICY IF EXISTS messages_insert ON public.messages;
CREATE POLICY messages_insert ON public.messages FOR INSERT
  WITH CHECK (sender_id = auth.uid() AND public.is_school_member(school_id));
DROP POLICY IF EXISTS messages_update_read ON public.messages;
CREATE POLICY messages_update_read ON public.messages FOR UPDATE
  USING (recipient_id = auth.uid()) WITH CHECK (recipient_id = auth.uid());

DROP POLICY IF EXISTS notifications_select ON public.notifications;
CREATE POLICY notifications_select ON public.notifications FOR SELECT
  USING (user_id = auth.uid() OR public.is_school_admin(school_id));
DROP POLICY IF EXISTS notifications_insert ON public.notifications;
CREATE POLICY notifications_insert ON public.notifications FOR INSERT
  WITH CHECK (public.has_school_role(school_id, ARRAY['school_admin','teacher','super_admin']));
DROP POLICY IF EXISTS notifications_update ON public.notifications;
CREATE POLICY notifications_update ON public.notifications FOR UPDATE
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS events_select ON public.school_events;
CREATE POLICY events_select ON public.school_events FOR SELECT
  USING (public.is_school_member(school_id));
DROP POLICY IF EXISTS events_manage ON public.school_events;
CREATE POLICY events_manage ON public.school_events FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS lesson_notes_select ON public.lesson_notes;
CREATE POLICY lesson_notes_select ON public.lesson_notes FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
    OR EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.current_class_id = lesson_notes.class_id AND public.is_parent_of_student(school_id, s.id)
    )
  );
DROP POLICY IF EXISTS lesson_notes_manage ON public.lesson_notes;
CREATE POLICY lesson_notes_manage ON public.lesson_notes FOR ALL
  USING (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
  )
  WITH CHECK (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
  );

-- Secure Database Functions for Sensitive Operations

-- 1. Assign Fee Category to Class (Admin Only)
CREATE OR REPLACE FUNCTION public.assign_fee_to_class(
  p_school_id UUID,
  p_class_id UUID,
  p_term_id UUID,
  p_fee_category_id UUID,
  p_amount_due NUMERIC,
  p_due_date DATE DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  IF NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'Only school administrators can assign class fees';
  END IF;

  IF p_amount_due IS NULL OR p_amount_due <= 0 THEN
    RAISE EXCEPTION 'Fee amount must be greater than zero';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.classes WHERE id = p_class_id AND school_id = p_school_id) THEN
    RAISE EXCEPTION 'Class does not belong to this school';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.terms WHERE id = p_term_id AND school_id = p_school_id) THEN
    RAISE EXCEPTION 'Term does not belong to this school';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.fee_categories WHERE id = p_fee_category_id AND school_id = p_school_id) THEN
    RAISE EXCEPTION 'Fee category does not belong to this school';
  END IF;

  WITH inserted_fees AS (
    INSERT INTO public.student_fees (school_id, student_id, class_id, term_id, fee_category_id, amount_due, due_date)
    SELECT p_school_id, s.id, p_class_id, p_term_id, p_fee_category_id, p_amount_due, p_due_date
    FROM public.students s
    WHERE s.school_id = p_school_id AND s.current_class_id = p_class_id AND s.status = 'active'
    ON CONFLICT (student_id, term_id, fee_category_id) DO NOTHING
    RETURNING student_id
  ),
  notified AS (
    INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
    SELECT DISTINCT p_school_id, p.user_id, 'fee', 'New Fee Invoice Issued',
      'A fee invoice of ₦' || to_char(p_amount_due, 'FM999,999,990.00') || ' has been assigned for your child.',
      '/fees'
    FROM inserted_fees inf
    JOIN public.student_guardians sg ON sg.student_id = inf.student_id
    JOIN public.parents p ON p.id = sg.parent_id
    WHERE p.user_id IS NOT NULL
  )
  SELECT COUNT(*)::INTEGER INTO v_count FROM inserted_fees;

  RETURN v_count;
END;
$$;

-- 2. Record Verified Manual Payment (Admin Only)
CREATE OR REPLACE FUNCTION public.record_manual_payment(
  p_school_id UUID,
  p_student_fee_id UUID,
  p_amount NUMERIC,
  p_payment_method TEXT,
  p_reference TEXT,
  p_paid_by_name TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_fee RECORD;
  v_payment_id UUID;
  v_new_paid NUMERIC;
  v_new_status TEXT;
  v_receipt TEXT;
  v_overpaid NUMERIC;
  v_notes TEXT;
BEGIN
  IF NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'Only school administrators can record manual payments';
  END IF;

  IF p_payment_method NOT IN ('bank_transfer', 'cash', 'pos') THEN
    RAISE EXCEPTION 'Online payments must be verified via Flutterwave gateway';
  END IF;

  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  SELECT * INTO v_fee FROM public.student_fees
  WHERE id = p_student_fee_id AND school_id = p_school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student fee record not found';
  END IF;

  v_overpaid := GREATEST(0, v_fee.amount_paid + p_amount - v_fee.amount_due);
  v_notes := NULLIF(trim(COALESCE(p_notes, '')), '');
  IF v_overpaid > 0 THEN
    v_notes := CASE
      WHEN v_notes IS NOT NULL THEN v_notes || E'\nOverpayment of NGN ' || to_char(v_overpaid, 'FM999,999,990.00') || ' - refund or credit required.'
      ELSE 'Overpayment of NGN ' || to_char(v_overpaid, 'FM999,999,990.00') || ' - refund or credit required.'
    END;
  END IF;

  v_new_paid := LEAST(v_fee.amount_due, v_fee.amount_paid + p_amount);
  v_new_status := CASE WHEN v_new_paid >= v_fee.amount_due THEN 'paid' ELSE 'partial' END;
  v_receipt := 'EDB-' || to_char(NOW(), 'YYMMDD') || '-' || upper(substr(gen_random_uuid()::text, 1, 6));

  INSERT INTO public.payments (
    school_id, student_fee_id, student_id, amount, currency, payment_method,
    reference, receipt_number, verification_status, paid_by_name, notes,
    recorded_by, paid_at, verified_at
  ) VALUES (
    p_school_id, p_student_fee_id, v_fee.student_id, p_amount, 'NGN', p_payment_method,
    COALESCE(NULLIF(trim(p_reference), ''), 'MAN-' || upper(substr(gen_random_uuid()::text, 1, 10))),
    v_receipt, 'verified', p_paid_by_name, v_notes,
    auth.uid(), NOW(), NOW()
  )
  RETURNING id INTO v_payment_id;

  UPDATE public.student_fees
  SET amount_paid = v_new_paid, status = v_new_status
  WHERE id = p_student_fee_id;

  -- Notify linked parents
  INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
  SELECT p_school_id, p.user_id, 'fee', 'Fee Payment Receipt Issued',
    'Payment of ₦' || to_char(p_amount, 'FM999,999,990.00') || ' verified (Receipt ' || v_receipt || ').',
    '/fees'
  FROM public.student_guardians sg
  JOIN public.parents p ON p.id = sg.parent_id
  WHERE sg.student_id = v_fee.student_id AND p.user_id IS NOT NULL;

  RETURN v_payment_id;
END;
$$;

-- 3. Publish Examination Results & Generate Report Cards (Admin Only)
CREATE OR REPLACE FUNCTION public.publish_examination_results(
  p_school_id UUID,
  p_examination_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exam RECORD;
  v_settings RECORD;
  v_count INTEGER := 0;
BEGIN
  IF NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'Only school administrators can publish examination results';
  END IF;

  SELECT * INTO v_exam FROM public.examinations WHERE id = p_examination_id AND school_id = p_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Examination not found';
  END IF;

  SELECT * INTO v_settings FROM public.school_settings WHERE school_id = p_school_id;
  IF NOT FOUND
     OR v_settings.grading_scale IS NULL
     OR jsonb_typeof(v_settings.grading_scale) <> 'array'
     OR jsonb_array_length(v_settings.grading_scale) = 0 THEN
    RAISE EXCEPTION 'School grading scale is not configured';
  END IF;

  -- Grade each score using school_settings grading_scale
  UPDATE public.student_scores ss
  SET
    grade = COALESCE((
      SELECT elem->>'grade'
      FROM jsonb_array_elements(v_settings.grading_scale) AS elem
      WHERE ss.total_score >= (elem->>'min')::numeric
      ORDER BY (elem->>'min')::numeric DESC
      LIMIT 1
    ), 'F9'),
    remark = COALESCE((
      SELECT elem->>'remark'
      FROM jsonb_array_elements(v_settings.grading_scale) AS elem
      WHERE ss.total_score >= (elem->>'min')::numeric
      ORDER BY (elem->>'min')::numeric DESC
      LIMIT 1
    ), 'Needs Improvement'),
    is_submitted = TRUE
  WHERE ss.examination_id = p_examination_id AND ss.school_id = p_school_id;

  -- Upsert report cards with optional class rankings
  WITH student_totals AS (
    SELECT
      ss.student_id,
      ss.class_id,
      SUM(ss.total_score) AS total_obtained,
      ROUND(AVG(ss.total_score), 2) AS average_score,
      COUNT(*) OVER (PARTITION BY ss.class_id) AS class_size,
      DENSE_RANK() OVER (PARTITION BY ss.class_id ORDER BY AVG(ss.total_score) DESC) AS pos
    FROM public.student_scores ss
    WHERE ss.examination_id = p_examination_id AND ss.school_id = p_school_id
    GROUP BY ss.student_id, ss.class_id
  )
  INSERT INTO public.report_cards (
    school_id, examination_id, student_id, class_id, term_id,
    total_obtained, average_score, class_position, total_students_in_class,
    is_published, published_at
  )
  SELECT
    p_school_id, p_examination_id, st.student_id, st.class_id, v_exam.term_id,
    st.total_obtained, st.average_score,
    CASE WHEN COALESCE(v_settings.show_class_rankings, TRUE) THEN st.pos::integer ELSE NULL END,
    st.class_size::integer,
    TRUE, NOW()
  FROM student_totals st
  ON CONFLICT (examination_id, student_id) DO UPDATE
    SET total_obtained = EXCLUDED.total_obtained,
        average_score = EXCLUDED.average_score,
        class_position = EXCLUDED.class_position,
        total_students_in_class = EXCLUDED.total_students_in_class,
        is_published = TRUE,
        published_at = NOW();

  GET DIAGNOSTICS v_count = ROW_COUNT;

  UPDATE public.examinations
  SET status = 'published', results_published = TRUE
  WHERE id = p_examination_id;

  -- Notify linked parents
  IF NOT COALESCE(v_exam.results_published, FALSE) AND COALESCE(v_settings.auto_notify_results, TRUE) THEN
    INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
    SELECT DISTINCT p_school_id, p.user_id, 'result', 'Examination Results Published',
      v_exam.title || ' report cards are now available to view and download.',
      '/academics'
    FROM public.report_cards rc
    JOIN public.student_guardians sg ON sg.student_id = rc.student_id
    JOIN public.parents p ON p.id = sg.parent_id
    WHERE rc.examination_id = p_examination_id AND p.user_id IS NOT NULL;
  END IF;

  RETURN v_count;
END;
$$;

-- 4. Approve Signups & Change User Roles (including sub_admin)
CREATE OR REPLACE FUNCTION public.manage_school_user_membership(
  p_membership_id UUID,
  p_new_role TEXT,
  p_new_status TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target RECORD;
  v_caller_role TEXT;
  v_profile RECORD;
  v_first_name TEXT;
  v_last_name TEXT;
BEGIN
  IF p_new_role NOT IN ('school_admin', 'sub_admin', 'teacher', 'parent') THEN
    RAISE EXCEPTION 'Invalid target role. Ultimate admin (super_admin) cannot be assigned.';
  END IF;

  IF p_new_status NOT IN ('active', 'pending', 'inactive', 'rejected') THEN
    RAISE EXCEPTION 'Invalid membership status.';
  END IF;

  SELECT * INTO v_target FROM public.school_memberships WHERE id = p_membership_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Membership record not found';
  END IF;

  IF v_target.role = 'super_admin' THEN
    RAISE EXCEPTION 'The Ultimate Admin account cannot be demoted or deactivated.';
  END IF;

  IF v_target.user_id = auth.uid() THEN
    RAISE EXCEPTION 'Administrators cannot modify their own membership role or status.';
  END IF;

  SELECT role INTO v_caller_role
  FROM public.school_memberships
  WHERE school_id = v_target.school_id AND user_id = auth.uid() AND status = 'active'
  LIMIT 1;

  IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'school_admin', 'sub_admin') THEN
    RAISE EXCEPTION 'Administrator permissions required';
  END IF;

  -- Sub-admins can approve/manage teachers and parents, but only super_admin/school_admin can grant admin or sub_admin roles
  IF v_caller_role = 'sub_admin' AND (p_new_role IN ('school_admin', 'sub_admin') OR v_target.role IN ('school_admin', 'sub_admin')) THEN
    RAISE EXCEPTION 'Only the Ultimate Admin or School Admin can assign or modify Admin / Sub-Admin roles.';
  END IF;

  UPDATE public.school_memberships
  SET role = p_new_role, status = p_new_status
  WHERE id = p_membership_id;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_target.user_id;

  IF p_new_status = 'active' AND p_new_role = 'teacher' THEN
    v_first_name := split_part(COALESCE(v_profile.full_name, 'Teacher'), ' ', 1);
    v_last_name := COALESCE(NULLIF(trim(substr(COALESCE(v_profile.full_name, ''), length(v_first_name) + 1)), ''), '-');
    INSERT INTO public.teachers (school_id, user_id, staff_number, first_name, last_name, email, phone, is_active)
    VALUES (
      v_target.school_id,
      v_target.user_id,
      'TCH-' || upper(substr(replace(v_target.user_id::text, '-', ''), 1, 5)),
      v_first_name,
      v_last_name,
      COALESCE(v_profile.email, ''),
      v_profile.phone,
      TRUE
    )
    ON CONFLICT (school_id, email) DO UPDATE
      SET user_id = EXCLUDED.user_id, is_active = TRUE;
  ELSIF p_new_status = 'active' AND p_new_role = 'parent' THEN
    INSERT INTO public.parents (school_id, user_id, full_name, email, phone, is_active)
    VALUES (
      v_target.school_id,
      v_target.user_id,
      COALESCE(v_profile.full_name, 'Parent'),
      COALESCE(v_profile.email, ''),
      COALESCE(v_profile.phone, '08000000000'),
      TRUE
    )
    ON CONFLICT (school_id, email) DO UPDATE
      SET user_id = EXCLUDED.user_id, is_active = TRUE;
  END IF;

  IF p_new_status = 'active' THEN
    INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
    VALUES (
      v_target.school_id,
      v_target.user_id,
      'announcement',
      'Account Approved',
      'Your account has been approved with the ' || replace(p_new_role, '_', ' ') || ' role.',
      '/'
    );
  END IF;
END;
$$;


-- ---------------------------------------------------------------------------
-- PART: 0003_storage_and_realtime
-- ---------------------------------------------------------------------------
-- EduBridge School Management SaaS
-- Migration 0003: Storage Buckets, Storage Policies & Realtime Publications

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('student-avatars', 'student-avatars', FALSE, 5242880, ARRAY['image/jpeg','image/png','image/webp']),
  ('school-logos', 'school-logos', TRUE, 5242880, ARRAY['image/jpeg','image/png','image/webp','image/svg+xml']),
  ('lesson-materials', 'lesson-materials', FALSE, 15728640, ARRAY['application/pdf','image/jpeg','image/png','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
  ('assignment-submissions', 'assignment-submissions', FALSE, 15728640, ARRAY['application/pdf','image/jpeg','image/png'])
ON CONFLICT (id) DO NOTHING;

-- Student photos used to be public. Make the bucket private on existing projects too.
UPDATE storage.buckets SET public = FALSE WHERE id = 'student-avatars' AND public;

-- Storage RLS Policies (Folder prefix is school_id/)
DROP POLICY IF EXISTS storage_public_read_avatars ON storage.objects;
CREATE POLICY storage_public_read_avatars ON storage.objects FOR SELECT
  USING (bucket_id = 'school-logos');

-- A photo is visible to whoever may read that student's record: the lookup on students follows its own
-- access rules. The school check stops one school pointing a record at another school's file.
DROP POLICY IF EXISTS storage_student_photos_read ON storage.objects;
CREATE POLICY storage_student_photos_read ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'student-avatars'
    AND EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.school_id::text = split_part(objects.name, '/', 1)
        AND right(s.photo_url, length(objects.name) + 1) = '/' || objects.name
    )
  );

DROP POLICY IF EXISTS storage_admin_manage_school_assets ON storage.objects;
CREATE POLICY storage_admin_manage_school_assets ON storage.objects FOR ALL
  USING (
    bucket_id IN ('student-avatars', 'school-logos')
    AND public.is_school_admin((string_to_array(name, '/'))[1]::uuid)
  )
  WITH CHECK (
    bucket_id IN ('student-avatars', 'school-logos')
    AND public.is_school_admin((string_to_array(name, '/'))[1]::uuid)
  );

DROP POLICY IF EXISTS storage_lesson_materials_read ON storage.objects;
CREATE POLICY storage_lesson_materials_read ON storage.objects FOR SELECT
  USING (
    bucket_id = 'lesson-materials'
    AND public.is_school_member((string_to_array(name, '/'))[1]::uuid)
  );

DROP POLICY IF EXISTS storage_lesson_materials_write ON storage.objects;
CREATE POLICY storage_lesson_materials_write ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'lesson-materials'
    AND public.has_school_role((string_to_array(name, '/'))[1]::uuid, ARRAY['school_admin','teacher'])
  );

DROP POLICY IF EXISTS storage_submissions_access ON storage.objects;
CREATE POLICY storage_submissions_access ON storage.objects FOR ALL
  USING (
    bucket_id = 'assignment-submissions'
    AND public.is_school_member((string_to_array(name, '/'))[1]::uuid)
  )
  WITH CHECK (
    bucket_id = 'assignment-submissions'
    AND public.is_school_member((string_to_array(name, '/'))[1]::uuid)
  );

-- Enable Realtime on live communication tables
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'announcements'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.announcements;
  END IF;
END $$;


-- ---------------------------------------------------------------------------
-- PART: 0004_single_school_approvals_and_sub_admin
-- ---------------------------------------------------------------------------
-- EduBridge School Management SaaS
-- Migration 0004: Single-School Lock, Ultimate Admin (super_admin), Pending Signup Approvals & Sub-Admin Role
-- Safe to run on an existing database that already executed 0001-0003.

ALTER TABLE public.school_memberships
  DROP CONSTRAINT IF EXISTS school_memberships_role_check;
ALTER TABLE public.school_memberships
  ADD CONSTRAINT school_memberships_role_check
  CHECK (role IN ('super_admin', 'school_admin', 'sub_admin', 'teacher', 'parent'));

ALTER TABLE public.school_memberships
  DROP CONSTRAINT IF EXISTS school_memberships_status_check;
ALTER TABLE public.school_memberships
  ADD CONSTRAINT school_memberships_status_check
  CHECK (status IN ('active', 'inactive', 'pending', 'rejected'));

CREATE OR REPLACE FUNCTION public.is_school_member(p_school_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_school_role(p_school_id, ARRAY['super_admin','school_admin','sub_admin','teacher','parent']);
$$;

CREATE OR REPLACE FUNCTION public.is_school_admin(p_school_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_school_role(p_school_id, ARRAY['super_admin','school_admin','sub_admin']);
$$;

DROP POLICY IF EXISTS schools_select ON public.schools;
CREATE POLICY schools_select ON public.schools FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.school_memberships sm
      WHERE sm.school_id = schools.id AND sm.user_id = auth.uid()
    )
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS memberships_update_admin ON public.school_memberships;
CREATE POLICY memberships_update_admin ON public.school_memberships FOR UPDATE
  USING (public.is_school_admin(school_id) AND user_id <> auth.uid() AND role <> 'super_admin')
  WITH CHECK (public.is_school_admin(school_id) AND role <> 'super_admin');

DROP POLICY IF EXISTS memberships_delete_admin ON public.school_memberships;
CREATE POLICY memberships_delete_admin ON public.school_memberships FOR DELETE
  USING (public.is_school_admin(school_id) AND user_id <> auth.uid() AND role <> 'super_admin');

-- Ensure single-school lock and Ultimate Admin (super_admin) assignment on register_school_workspace
CREATE OR REPLACE FUNCTION public.register_school_workspace(
  p_school_name TEXT,
  p_school_type TEXT DEFAULT 'combined',
  p_state TEXT DEFAULT 'Lagos',
  p_phone TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_school_id UUID;
  v_session_id UUID;
  v_slug TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to register a school';
  END IF;

  IF EXISTS (SELECT 1 FROM public.schools LIMIT 1) THEN
    RAISE EXCEPTION 'A school has already been created. New users must register as a Teacher or Parent and await administrator approval.';
  END IF;

  v_slug := lower(regexp_replace(trim(p_school_name), '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(gen_random_uuid()::text, 1, 6);

  INSERT INTO public.schools (name, slug, school_type, state, phone, address, email)
  SELECT p_school_name, v_slug, COALESCE(p_school_type, 'combined'), COALESCE(p_state, 'Lagos'), p_phone, p_address, p.email
  FROM public.profiles p WHERE p.id = v_user_id
  RETURNING id INTO v_school_id;

  INSERT INTO public.school_memberships (school_id, user_id, role, status)
  VALUES (v_school_id, v_user_id, 'super_admin', 'active');

  INSERT INTO public.school_settings (school_id) VALUES (v_school_id);

  INSERT INTO public.academic_sessions (school_id, name, start_date, end_date, is_current)
  VALUES (v_school_id, to_char(CURRENT_DATE, 'YYYY') || '/' || to_char(CURRENT_DATE + INTERVAL '1 year', 'YYYY'), CURRENT_DATE, CURRENT_DATE + INTERVAL '10 months', TRUE)
  RETURNING id INTO v_session_id;

  INSERT INTO public.terms (school_id, session_id, name, term_order, start_date, end_date, is_current)
  VALUES
    (v_school_id, v_session_id, 'First Term', 1, CURRENT_DATE, CURRENT_DATE + INTERVAL '3 months', TRUE),
    (v_school_id, v_session_id, 'Second Term', 2, CURRENT_DATE + INTERVAL '4 months', CURRENT_DATE + INTERVAL '7 months', FALSE),
    (v_school_id, v_session_id, 'Third Term', 3, CURRENT_DATE + INTERVAL '8 months', CURRENT_DATE + INTERVAL '10 months', FALSE);

  IF p_school_type IN ('primary', 'combined') THEN
    INSERT INTO public.classes (school_id, name, level_category, level_order, arm)
    VALUES
      (v_school_id, 'Primary 1', 'primary', 1, 'A'),
      (v_school_id, 'Primary 2', 'primary', 2, 'A'),
      (v_school_id, 'Primary 3', 'primary', 3, 'A'),
      (v_school_id, 'Primary 4', 'primary', 4, 'A'),
      (v_school_id, 'Primary 5', 'primary', 5, 'A'),
      (v_school_id, 'Primary 6', 'primary', 6, 'A');
  END IF;

  IF p_school_type IN ('secondary', 'combined') THEN
    INSERT INTO public.classes (school_id, name, level_category, level_order, arm)
    VALUES
      (v_school_id, 'JSS 1', 'jss', 7, 'A'),
      (v_school_id, 'JSS 2', 'jss', 8, 'A'),
      (v_school_id, 'JSS 3', 'jss', 9, 'A'),
      (v_school_id, 'SSS 1', 'sss', 10, 'A'),
      (v_school_id, 'SSS 2', 'sss', 11, 'A'),
      (v_school_id, 'SSS 3', 'sss', 12, 'A');
  END IF;

  INSERT INTO public.subjects (school_id, name, code, level_category, is_core)
  VALUES
    (v_school_id, 'English Language', 'ENG', 'all', TRUE),
    (v_school_id, 'Mathematics', 'MTH', 'all', TRUE),
    (v_school_id, 'Basic Science', 'BSC', 'primary', TRUE),
    (v_school_id, 'Civic Education', 'CIV', 'all', TRUE),
    (v_school_id, 'Computer Studies', 'ICT', 'all', FALSE);

  INSERT INTO public.fee_categories (school_id, name, description, default_amount, is_mandatory)
  VALUES
    (v_school_id, 'Tuition Fee', 'Standard termly tuition fee', 65000, TRUE),
    (v_school_id, 'Development Levy', 'Campus maintenance & ICT levy', 15000, TRUE),
    (v_school_id, 'Uniform & Books', 'Termly textbooks and school kit', 22000, FALSE);

  RETURN v_school_id;
END;
$$;

-- If a school already existed before this migration, promote its earliest school_admin to super_admin
UPDATE public.school_memberships
SET role = 'super_admin'
WHERE id = (
  SELECT sm.id
  FROM public.school_memberships sm
  WHERE sm.role = 'school_admin'
    AND NOT EXISTS (SELECT 1 FROM public.school_memberships s WHERE s.role = 'super_admin')
  ORDER BY sm.created_at ASC
  LIMIT 1
);

CREATE OR REPLACE FUNCTION public.get_school_bootstrap_status()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT jsonb_build_object('has_school', TRUE, 'school_id', s.id, 'school_name', s.name)
      FROM public.schools s
      ORDER BY s.created_at ASC
      LIMIT 1
    ),
    jsonb_build_object('has_school', FALSE, 'school_id', NULL, 'school_name', NULL)
  );
$$;

GRANT EXECUTE ON FUNCTION public.get_school_bootstrap_status() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.request_school_membership(p_role TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_school_id UUID;
  v_membership_id UUID;
  v_user_name TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_role NOT IN ('teacher', 'parent') THEN
    RAISE EXCEPTION 'Self-signup is only permitted for teacher or parent roles';
  END IF;

  SELECT id INTO v_school_id FROM public.schools ORDER BY created_at ASC LIMIT 1;
  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'No school has been created yet';
  END IF;

  SELECT full_name INTO v_user_name FROM public.profiles WHERE id = v_user_id;

  INSERT INTO public.school_memberships (school_id, user_id, role, status)
  VALUES (v_school_id, v_user_id, p_role, 'pending')
  ON CONFLICT (school_id, user_id) DO UPDATE
    SET updated_at = NOW()
  RETURNING id INTO v_membership_id;

  INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
  SELECT v_school_id, sm.user_id, 'announcement', 'New Signup Pending Approval',
    COALESCE(v_user_name, 'A new user') || ' signed up as a ' || p_role || ' and is awaiting your approval.',
    '/users'
  FROM public.school_memberships sm
  WHERE sm.school_id = v_school_id
    AND sm.status = 'active'
    AND sm.role IN ('super_admin', 'school_admin', 'sub_admin');

  RETURN v_membership_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.manage_school_user_membership(
  p_membership_id UUID,
  p_new_role TEXT,
  p_new_status TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target RECORD;
  v_caller_role TEXT;
  v_profile RECORD;
  v_first_name TEXT;
  v_last_name TEXT;
BEGIN
  IF p_new_role NOT IN ('school_admin', 'sub_admin', 'teacher', 'parent') THEN
    RAISE EXCEPTION 'Invalid target role. Ultimate admin (super_admin) cannot be assigned.';
  END IF;

  IF p_new_status NOT IN ('active', 'pending', 'inactive', 'rejected') THEN
    RAISE EXCEPTION 'Invalid membership status.';
  END IF;

  SELECT * INTO v_target FROM public.school_memberships WHERE id = p_membership_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Membership record not found';
  END IF;

  IF v_target.role = 'super_admin' THEN
    RAISE EXCEPTION 'The Ultimate Admin account cannot be demoted or deactivated.';
  END IF;

  IF v_target.user_id = auth.uid() THEN
    RAISE EXCEPTION 'Administrators cannot modify their own membership role or status.';
  END IF;

  SELECT role INTO v_caller_role
  FROM public.school_memberships
  WHERE school_id = v_target.school_id AND user_id = auth.uid() AND status = 'active'
  LIMIT 1;

  IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'school_admin', 'sub_admin') THEN
    RAISE EXCEPTION 'Administrator permissions required';
  END IF;

  IF v_caller_role = 'sub_admin' AND (p_new_role IN ('school_admin', 'sub_admin') OR v_target.role IN ('school_admin', 'sub_admin')) THEN
    RAISE EXCEPTION 'Only the Ultimate Admin or School Admin can assign or modify Admin / Sub-Admin roles.';
  END IF;

  UPDATE public.school_memberships
  SET role = p_new_role, status = p_new_status
  WHERE id = p_membership_id;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_target.user_id;

  IF p_new_status = 'active' AND p_new_role = 'teacher' THEN
    v_first_name := split_part(COALESCE(v_profile.full_name, 'Teacher'), ' ', 1);
    v_last_name := COALESCE(NULLIF(trim(substr(COALESCE(v_profile.full_name, ''), length(v_first_name) + 1)), ''), '-');
    INSERT INTO public.teachers (school_id, user_id, staff_number, first_name, last_name, email, phone, is_active)
    VALUES (
      v_target.school_id,
      v_target.user_id,
      'TCH-' || upper(substr(replace(v_target.user_id::text, '-', ''), 1, 5)),
      v_first_name,
      v_last_name,
      COALESCE(v_profile.email, ''),
      v_profile.phone,
      TRUE
    )
    ON CONFLICT (school_id, email) DO UPDATE
      SET user_id = EXCLUDED.user_id, is_active = TRUE;
  ELSIF p_new_status = 'active' AND p_new_role = 'parent' THEN
    INSERT INTO public.parents (school_id, user_id, full_name, email, phone, is_active)
    VALUES (
      v_target.school_id,
      v_target.user_id,
      COALESCE(v_profile.full_name, 'Parent'),
      COALESCE(v_profile.email, ''),
      COALESCE(v_profile.phone, '08000000000'),
      TRUE
    )
    ON CONFLICT (school_id, email) DO UPDATE
      SET user_id = EXCLUDED.user_id, is_active = TRUE;
  END IF;

  IF p_new_status = 'active' THEN
    INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
    VALUES (
      v_target.school_id,
      v_target.user_id,
      'announcement',
      'Account Approved',
      'Your account has been approved with the ' || replace(p_new_role, '_', ' ') || ' role.',
      '/'
    );
  END IF;
END;
$$;


-- ---------------------------------------------------------------------------
-- PART: 0005_production_hardening
-- ---------------------------------------------------------------------------
-- School Portal
-- Migration 0005: Production hardening
-- Safe to run once on a database that already executed 0001-0004.
--
-- What this fixes
--   1. Anyone could claim the school (and become Ultimate Admin) by signing up first.
--   2. A Sub-Admin could promote people to Admin by writing to school_memberships directly.
--   3. Admins could edit/delete payment records and rewrite amount_paid directly (no audit trail).
--   4. Any member could read/overwrite any student's homework files.
--   5. Any teacher could push notifications to any user id.
--   6. Users could change their own profile email / is_active.
--   7. Online payments are now applied atomically in one SQL function.

-- ---------------------------------------------------------------------------
-- 1. Setup allowlist: only pre-approved, email-verified accounts may create the school
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bootstrap_admin_emails (
  email TEXT PRIMARY KEY CHECK (email = lower(email)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.bootstrap_admin_emails ENABLE ROW LEVEL SECURITY;
-- Deliberately NO policies: clients can never read or write this table.
-- Manage it only from the Supabase SQL Editor (service role).
REVOKE ALL ON public.bootstrap_admin_emails FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.register_school_workspace(
  p_school_name TEXT,
  p_school_type TEXT DEFAULT 'combined',
  p_state TEXT DEFAULT 'Lagos',
  p_phone TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_auth_email TEXT;
  v_confirmed BOOLEAN;
  v_school_id UUID;
  v_session_id UUID;
  v_slug TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to register a school';
  END IF;

  -- Serialise concurrent attempts so two callers can never both pass the "no school yet" check
  PERFORM pg_advisory_xact_lock(hashtext('register_school_workspace'));

  IF EXISTS (SELECT 1 FROM public.schools LIMIT 1) THEN
    RAISE EXCEPTION 'A school has already been created. New users must register as a Teacher or Parent and await administrator approval.';
  END IF;

  -- Use the identity from auth.users (not the editable profile row)
  SELECT lower(u.email), (u.email_confirmed_at IS NOT NULL)
    INTO v_auth_email, v_confirmed
  FROM auth.users u
  WHERE u.id = v_user_id;

  IF v_auth_email IS NULL OR NOT COALESCE(v_confirmed, FALSE) THEN
    RAISE EXCEPTION 'Please confirm your email address before creating the school workspace.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.bootstrap_admin_emails b WHERE b.email = v_auth_email) THEN
    RAISE EXCEPTION 'This account is not authorised to create the school workspace. Ask the platform owner to add your email to the setup allowlist.';
  END IF;

  v_slug := lower(regexp_replace(trim(p_school_name), '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(gen_random_uuid()::text, 1, 6);

  INSERT INTO public.schools (name, slug, school_type, state, phone, address, email)
  VALUES (trim(p_school_name), v_slug, COALESCE(p_school_type, 'combined'), COALESCE(p_state, 'Lagos'), p_phone, p_address, v_auth_email)
  RETURNING id INTO v_school_id;

  INSERT INTO public.school_memberships (school_id, user_id, role, status)
  VALUES (v_school_id, v_user_id, 'super_admin', 'active');

  INSERT INTO public.school_settings (school_id) VALUES (v_school_id);

  INSERT INTO public.academic_sessions (school_id, name, start_date, end_date, is_current)
  VALUES (v_school_id, to_char(CURRENT_DATE, 'YYYY') || '/' || to_char(CURRENT_DATE + INTERVAL '1 year', 'YYYY'), CURRENT_DATE, CURRENT_DATE + INTERVAL '10 months', TRUE)
  RETURNING id INTO v_session_id;

  INSERT INTO public.terms (school_id, session_id, name, term_order, start_date, end_date, is_current)
  VALUES
    (v_school_id, v_session_id, 'First Term', 1, CURRENT_DATE, CURRENT_DATE + INTERVAL '3 months', TRUE),
    (v_school_id, v_session_id, 'Second Term', 2, CURRENT_DATE + INTERVAL '4 months', CURRENT_DATE + INTERVAL '7 months', FALSE),
    (v_school_id, v_session_id, 'Third Term', 3, CURRENT_DATE + INTERVAL '8 months', CURRENT_DATE + INTERVAL '10 months', FALSE);

  IF p_school_type IN ('primary', 'combined') THEN
    INSERT INTO public.classes (school_id, name, level_category, level_order, arm)
    VALUES
      (v_school_id, 'Primary 1', 'primary', 1, 'A'),
      (v_school_id, 'Primary 2', 'primary', 2, 'A'),
      (v_school_id, 'Primary 3', 'primary', 3, 'A'),
      (v_school_id, 'Primary 4', 'primary', 4, 'A'),
      (v_school_id, 'Primary 5', 'primary', 5, 'A'),
      (v_school_id, 'Primary 6', 'primary', 6, 'A');
  END IF;

  IF p_school_type IN ('secondary', 'combined') THEN
    INSERT INTO public.classes (school_id, name, level_category, level_order, arm)
    VALUES
      (v_school_id, 'JSS 1', 'jss', 7, 'A'),
      (v_school_id, 'JSS 2', 'jss', 8, 'A'),
      (v_school_id, 'JSS 3', 'jss', 9, 'A'),
      (v_school_id, 'SSS 1', 'sss', 10, 'A'),
      (v_school_id, 'SSS 2', 'sss', 11, 'A'),
      (v_school_id, 'SSS 3', 'sss', 12, 'A');
  END IF;

  INSERT INTO public.subjects (school_id, name, code, level_category, is_core)
  VALUES
    (v_school_id, 'English Language', 'ENG', 'all', TRUE),
    (v_school_id, 'Mathematics', 'MTH', 'all', TRUE),
    (v_school_id, 'Basic Science', 'BSC', 'primary', TRUE),
    (v_school_id, 'Civic Education', 'CIV', 'all', TRUE),
    (v_school_id, 'Computer Studies', 'ICT', 'all', FALSE);

  INSERT INTO public.fee_categories (school_id, name, description, default_amount, is_mandatory)
  VALUES
    (v_school_id, 'Tuition Fee', 'Standard termly tuition fee', 65000, TRUE),
    (v_school_id, 'Development Levy', 'Campus maintenance & ICT levy', 15000, TRUE),
    (v_school_id, 'Uniform & Books', 'Termly textbooks and school kit', 22000, FALSE);

  RETURN v_school_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Profiles: users may edit their own name/phone/avatar, but not email or is_active
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_profile_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- current_user is 'authenticated'/'anon' for direct API calls, and the function owner
  -- when running inside SECURITY DEFINER code (signup trigger, edge functions).
  IF current_user IN ('authenticated', 'anon') THEN
    IF NEW.email IS DISTINCT FROM OLD.email OR NEW.is_active IS DISTINCT FROM OLD.is_active THEN
      RAISE EXCEPTION 'Email and account status cannot be changed directly.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_columns();

-- ---------------------------------------------------------------------------
-- 3. Memberships: Sub-Admins may only manage Teacher / Parent rows
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_manage_membership_role(p_school_id UUID, p_role TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_role = 'super_admin' THEN FALSE
    WHEN public.has_school_role(p_school_id, ARRAY['school_admin']) THEN TRUE
    WHEN public.has_school_role(p_school_id, ARRAY['sub_admin']) THEN p_role IN ('teacher', 'parent')
    ELSE FALSE
  END;
$$;

DROP POLICY IF EXISTS memberships_insert_admin ON public.school_memberships;
CREATE POLICY memberships_insert_admin ON public.school_memberships FOR INSERT
  WITH CHECK (public.can_manage_membership_role(school_id, role));

DROP POLICY IF EXISTS memberships_update_admin ON public.school_memberships;
CREATE POLICY memberships_update_admin ON public.school_memberships FOR UPDATE
  USING (user_id <> auth.uid() AND public.can_manage_membership_role(school_id, role))
  WITH CHECK (public.can_manage_membership_role(school_id, role));

DROP POLICY IF EXISTS memberships_delete_admin ON public.school_memberships;
CREATE POLICY memberships_delete_admin ON public.school_memberships FOR DELETE
  USING (user_id <> auth.uid() AND public.can_manage_membership_role(school_id, role));

-- ---------------------------------------------------------------------------
-- 4. Notifications: recipients must belong to the school; sub-admins may send too
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_user_in_school(p_school_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.school_memberships sm
    WHERE sm.school_id = p_school_id AND sm.user_id = p_user_id
  );
$$;

DROP POLICY IF EXISTS notifications_insert ON public.notifications;
CREATE POLICY notifications_insert ON public.notifications FOR INSERT
  WITH CHECK (
    (public.is_school_admin(school_id) OR public.has_school_role(school_id, ARRAY['teacher']))
    AND public.is_user_in_school(school_id, user_id)
  );

-- ---------------------------------------------------------------------------
-- 5. Payments are write-protected: only the audited RPCs / edge function may change them
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS payments_manage_admin ON public.payments;
-- payments_select (admins + linked parents) from 0002 stays in place.
-- With no INSERT/UPDATE/DELETE policy, direct API writes are denied.
-- record_manual_payment() and apply_online_payment() are SECURITY DEFINER and still work.

CREATE OR REPLACE FUNCTION public.guard_student_fee_payment_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.amount_paid <> 0 OR NEW.status IN ('paid', 'partial') THEN
        RAISE EXCEPTION 'Payments can only be recorded through the payment functions.';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.amount_paid IS DISTINCT FROM OLD.amount_paid THEN
        RAISE EXCEPTION 'amount_paid can only change through recorded payments.';
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('paid', 'partial') THEN
        RAISE EXCEPTION 'Fee status is set automatically from recorded payments.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_student_fee_payment_fields ON public.student_fees;
CREATE TRIGGER trg_guard_student_fee_payment_fields
  BEFORE INSERT OR UPDATE ON public.student_fees
  FOR EACH ROW EXECUTE FUNCTION public.guard_student_fee_payment_fields();

-- ---------------------------------------------------------------------------
-- 6. Atomic application of a Flutterwave-verified payment (called only by the edge function)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_online_payment(
  p_school_id UUID,
  p_student_fee_id UUID,
  p_amount NUMERIC,
  p_reference TEXT,
  p_gateway_transaction_id TEXT,
  p_paid_by_name TEXT,
  p_paid_by_user UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_fee RECORD;
  v_existing RECORD;
  v_payment_id UUID;
  v_receipt TEXT;
  v_new_paid NUMERIC;
  v_overpaid NUMERIC;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid payment amount';
  END IF;

  SELECT * INTO v_fee
  FROM public.student_fees
  WHERE id = p_student_fee_id AND school_id = p_school_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student fee record not found';
  END IF;

  -- Idempotency check AFTER taking the row lock, so concurrent retries cannot double-credit
  SELECT id, receipt_number, amount, student_fee_id INTO v_existing
  FROM public.payments WHERE reference = p_reference AND school_id = p_school_id;

  IF FOUND THEN
    IF v_existing.student_fee_id <> p_student_fee_id THEN
      RAISE EXCEPTION 'This payment reference has already been used for a different invoice.';
    END IF;
    RETURN jsonb_build_object(
      'duplicate', TRUE,
      'payment_id', v_existing.id,
      'receipt_number', v_existing.receipt_number,
      'amount', v_existing.amount
    );
  END IF;

  v_receipt := 'EDB-FLW-' || to_char(NOW(), 'YYMMDD') || '-' || upper(substr(gen_random_uuid()::text, 1, 6));
  v_overpaid := GREATEST(0, v_fee.amount_paid + p_amount - v_fee.amount_due);

  INSERT INTO public.payments (
    school_id, student_fee_id, student_id, amount, currency, payment_method,
    reference, gateway_transaction_id, receipt_number, verification_status,
    paid_by_name, notes, recorded_by, paid_at, verified_at
  ) VALUES (
    p_school_id, p_student_fee_id, v_fee.student_id, p_amount, 'NGN', 'flutterwave',
    p_reference, p_gateway_transaction_id, v_receipt, 'verified',
    p_paid_by_name,
    CASE WHEN v_overpaid > 0
      THEN 'Overpayment of NGN ' || to_char(v_overpaid, 'FM999,999,990.00') || ' - refund or credit required.'
      ELSE NULL END,
    p_paid_by_user, NOW(), NOW()
  )
  RETURNING id INTO v_payment_id;

  v_new_paid := LEAST(v_fee.amount_due, v_fee.amount_paid + p_amount);

  UPDATE public.student_fees
  SET amount_paid = v_new_paid,
      status = CASE WHEN v_new_paid >= v_fee.amount_due THEN 'paid' ELSE 'partial' END
  WHERE id = p_student_fee_id;

  -- Notify the payer and every linked parent account
  INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
  SELECT p_school_id, uid, 'fee', 'Online Fee Payment Verified',
    'Your Flutterwave payment of NGN ' || to_char(p_amount, 'FM999,999,990.00') || ' is verified. Receipt: ' || v_receipt || '.',
    '/fees'
  FROM (
    SELECT p_paid_by_user AS uid WHERE p_paid_by_user IS NOT NULL
    UNION
    SELECT p.user_id
    FROM public.student_guardians sg
    JOIN public.parents p ON p.id = sg.parent_id
    WHERE sg.student_id = v_fee.student_id AND p.user_id IS NOT NULL
  ) recipients
  WHERE uid IS NOT NULL;

  RETURN jsonb_build_object(
    'duplicate', FALSE,
    'payment_id', v_payment_id,
    'receipt_number', v_receipt,
    'amount', p_amount,
    'overpaid', v_overpaid
  );
END;
$$;

REVOKE ALL ON FUNCTION public.apply_online_payment(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_online_payment(UUID, UUID, NUMERIC, TEXT, TEXT, TEXT, UUID) TO service_role;

-- ---------------------------------------------------------------------------
-- 7. Storage: lock down homework submissions, let Sub-Admins upload lesson materials
--    Submission path convention: <school_id>/<student_id>/<file>
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS storage_submissions_access ON storage.objects;
DROP POLICY IF EXISTS storage_submissions_read ON storage.objects;
DROP POLICY IF EXISTS storage_submissions_write ON storage.objects;
DROP POLICY IF EXISTS storage_submissions_update ON storage.objects;
DROP POLICY IF EXISTS storage_submissions_delete ON storage.objects;

DROP POLICY IF EXISTS storage_submissions_read ON storage.objects;
CREATE POLICY storage_submissions_read ON storage.objects FOR SELECT
  USING (
    bucket_id = 'assignment-submissions'
    AND (
      public.is_school_admin((string_to_array(name, '/'))[1]::uuid)
      OR public.has_school_role((string_to_array(name, '/'))[1]::uuid, ARRAY['teacher'])
      OR public.is_parent_of_student((string_to_array(name, '/'))[1]::uuid, (string_to_array(name, '/'))[2]::uuid)
    )
  );

DROP POLICY IF EXISTS storage_submissions_write ON storage.objects;
CREATE POLICY storage_submissions_write ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'assignment-submissions'
    AND (
      public.is_school_admin((string_to_array(name, '/'))[1]::uuid)
      OR public.is_parent_of_student((string_to_array(name, '/'))[1]::uuid, (string_to_array(name, '/'))[2]::uuid)
    )
  );

DROP POLICY IF EXISTS storage_submissions_update ON storage.objects;
CREATE POLICY storage_submissions_update ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'assignment-submissions'
    AND (
      public.is_school_admin((string_to_array(name, '/'))[1]::uuid)
      OR public.is_parent_of_student((string_to_array(name, '/'))[1]::uuid, (string_to_array(name, '/'))[2]::uuid)
    )
  );

DROP POLICY IF EXISTS storage_submissions_delete ON storage.objects;
CREATE POLICY storage_submissions_delete ON storage.objects FOR DELETE
  USING (
    bucket_id = 'assignment-submissions'
    AND (
      public.is_school_admin((string_to_array(name, '/'))[1]::uuid)
      OR public.is_parent_of_student((string_to_array(name, '/'))[1]::uuid, (string_to_array(name, '/'))[2]::uuid)
    )
  );

DROP POLICY IF EXISTS storage_lesson_materials_write ON storage.objects;
CREATE POLICY storage_lesson_materials_write ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'lesson-materials'
    AND (
      public.is_school_admin((string_to_array(name, '/'))[1]::uuid)
      OR public.has_school_role((string_to_array(name, '/'))[1]::uuid, ARRAY['teacher'])
    )
  );

-- ---------------------------------------------------------------------------
-- AFTER RUNNING THIS MIGRATION (SQL Editor), allow the owner to create the school:
--   INSERT INTO public.bootstrap_admin_emails (email) VALUES (lower('owner@yourdomain.com'));
-- Skip this if the school workspace already exists.
-- ---------------------------------------------------------------------------


-- ---------------------------------------------------------------------------
-- PART: 0006_messaging_fixes
-- ---------------------------------------------------------------------------
-- 0006: make direct messaging work for every role
--
-- Problems fixed:
--   1. Parents and teachers could not see anyone to message: school_memberships is only readable by
--      admins (and by yourself), so the recipient list was empty for them.
--   2. A message from a parent never notified the recipient: notifications_insert only allows admins/teachers.
--   3. Any member could message any other member. Now the recipient must be an allowed contact.
--   4. A recipient could rewrite the subject/body of a message they received.
--
-- Who can message whom (enforced by the single public.message_contacts definition under
-- "UPDATE: Timetable clash guard, scoped message_contacts" below):
--   admins   -> any active member
--   teachers -> school admins, and parents of active pupils in classes where they are form teacher
--   parents  -> school admins, and the form teacher of each linked active child's current class
--
-- (Older duplicate message_contacts definition removed so only one remains.
--  messages_insert policy and can_view_profile are placed directly after message_contacts below
--  so a fresh top-to-bottom run of this file succeeds.)

-- Notify the recipient from the database, so it works for parents too
CREATE OR REPLACE FUNCTION public.notify_message_recipient()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
  VALUES (
    NEW.school_id, NEW.recipient_id, 'message',
    'New Message: ' || left(NEW.subject, 80),
    left(NEW.body, 140),
    '/communication'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_message_recipient ON public.messages;
CREATE TRIGGER trg_notify_message_recipient
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.notify_message_recipient();

-- A recipient may only mark a message as read
CREATE OR REPLACE FUNCTION public.guard_message_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF NEW.school_id IS DISTINCT FROM OLD.school_id
       OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
       OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
       OR NEW.subject IS DISTINCT FROM OLD.subject
       OR NEW.body IS DISTINCT FROM OLD.body THEN
      RAISE EXCEPTION 'Only the read status of a message can be changed.';
    END IF;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_message_update ON public.messages;
CREATE TRIGGER trg_guard_message_update
  BEFORE UPDATE ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.guard_message_update();

-- ---------------------------------------------------------------------------
-- Profiles: parents and teachers could only read their own profile, so the names on received
-- messages came back blank. Allow reading the profiles of people you may message, people you have
-- exchanged messages with, and (for admins) everyone in their school. Other parents stay hidden.
-- ---------------------------------------------------------------------------
-- (can_view_profile and profiles_select are placed directly after public.message_contacts below.)


-- ---------------------------------------------------------------------------
-- PART: 0007_provision_hardening
-- ---------------------------------------------------------------------------
-- 0007: Provisioning hardening
--   1. Allow parents.phone to be nullable (removes dummy 08000000000 fallback).
--   2. Add provision_audit table for per-admin hourly rate limiting in provision-school-user.

ALTER TABLE public.parents
  ALTER COLUMN phone DROP NOT NULL;

CREATE TABLE IF NOT EXISTS public.provision_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  admin_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  target_email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('teacher', 'parent')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_provision_audit_admin_recent
  ON public.provision_audit (admin_user_id, created_at DESC);

ALTER TABLE public.provision_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.provision_audit FROM anon, authenticated;


-- ---------------------------------------------------------------------------
-- PART: 0008_web_push
-- ---------------------------------------------------------------------------
-- 0008: Web push notifications
--   1. push_subscriptions: one row per device (browser endpoint) per user.
--   2. register_push_subscription RPC: saves/reassigns a device to the signed-in user.
--   3. push_config + trigger: every INSERT into public.notifications (from the app, RPCs or
--      edge functions) is forwarded to the send-push edge function, which delivers the push.

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- 1. Subscriptions
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON public.push_subscriptions(user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_subscriptions FROM anon, authenticated;
GRANT SELECT, DELETE ON public.push_subscriptions TO authenticated;

DROP POLICY IF EXISTS push_subscriptions_select_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_select_own ON public.push_subscriptions FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS push_subscriptions_delete_own ON public.push_subscriptions;
CREATE POLICY push_subscriptions_delete_own ON public.push_subscriptions FOR DELETE
  USING (user_id = auth.uid());

-- 2. Register a device. SECURITY DEFINER so a shared phone can move from one user to the next.
CREATE OR REPLACE FUNCTION public.register_push_subscription(
  p_endpoint TEXT,
  p_p256dh TEXT,
  p_auth TEXT,
  p_user_agent TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_endpoint IS NULL OR p_endpoint !~ '^https://' OR length(p_endpoint) > 1500
     OR coalesce(length(p_p256dh), 0) = 0 OR coalesce(length(p_auth), 0) = 0 THEN
    RAISE EXCEPTION 'Invalid push subscription';
  END IF;

  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  VALUES (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 250))
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = auth.uid(),
        p256dh = EXCLUDED.p256dh,
        auth = EXCLUDED.auth,
        user_agent = EXCLUDED.user_agent,
        last_seen_at = NOW();

  -- Keep only the 10 most recent devices per user.
  DELETE FROM public.push_subscriptions
  WHERE user_id = auth.uid()
    AND id NOT IN (
      SELECT id FROM public.push_subscriptions
      WHERE user_id = auth.uid()
      ORDER BY last_seen_at DESC
      LIMIT 10
    );
END;
$$;

REVOKE ALL ON FUNCTION public.register_push_subscription(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_push_subscription(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 3. Server-side config for the trigger (single row, no client access)
CREATE TABLE IF NOT EXISTS public.push_config (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  function_url TEXT,
  webhook_secret TEXT
);

ALTER TABLE public.push_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_config FROM anon, authenticated;

-- One call per INSERT statement (so a 500-recipient announcement is a single request).
-- A push failure can never block or roll back the notification itself.
CREATE OR REPLACE FUNCTION public.push_after_notifications_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  cfg public.push_config%ROWTYPE;
  payload JSONB;
BEGIN
  SELECT * INTO cfg FROM public.push_config WHERE id = TRUE;
  IF NOT FOUND OR cfg.function_url IS NULL OR cfg.webhook_secret IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', n.id,
           'user_id', n.user_id,
           'category', n.category,
           'title', left(n.title, 120),
           'message', left(n.message, 180),
           'link_path', n.link_path
         )), '[]'::jsonb)
    INTO payload
    FROM (SELECT * FROM new_rows LIMIT 1000) n;

  IF jsonb_array_length(payload) = 0 THEN
    RETURN NULL;
  END IF;

  PERFORM net.http_post(
    url := cfg.function_url,
    body := jsonb_build_object('notifications', payload),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', cfg.webhook_secret),
    timeout_milliseconds := 5000
  );
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'push dispatch skipped: %', SQLERRM;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.push_after_notifications_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_push_after_notifications_insert ON public.notifications;
CREATE TRIGGER trg_push_after_notifications_insert
  AFTER INSERT ON public.notifications
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.push_after_notifications_insert();

-- AFTER APPLYING THIS MIGRATION, run once (replace both values; do NOT commit real secrets):
--   INSERT INTO public.push_config (id, function_url, webhook_secret)
--   VALUES (TRUE, 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/send-push', 'A_LONG_RANDOM_STRING')
--   ON CONFLICT (id) DO UPDATE SET function_url = EXCLUDED.function_url, webhook_secret = EXCLUDED.webhook_secret;


-- ---------------------------------------------------------------------------
-- PART: 0009_admissions_workflow
-- ---------------------------------------------------------------------------
-- Migration 0009: Admission Applications Workflow & Portal Self-Signup Lock
-- Parents submit admission queries from the public website, visit the school to complete
-- enrollment, and receive a parent portal account only after administrator approval.

CREATE TABLE IF NOT EXISTS public.admission_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  reference_code TEXT NOT NULL UNIQUE,
  parent_name TEXT NOT NULL,
  parent_email TEXT NOT NULL,
  parent_phone TEXT NOT NULL,
  relationship TEXT NOT NULL DEFAULT 'Parent',
  occupation TEXT,
  address TEXT,
  children JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'visit_scheduled', 'approved', 'rejected')),
  admin_notes TEXT,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admission_apps_school_status
  ON public.admission_applications(school_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admission_apps_email
  ON public.admission_applications(lower(parent_email));

DROP TRIGGER IF EXISTS trg_admission_applications_updated_at ON public.admission_applications;
CREATE TRIGGER trg_admission_applications_updated_at
  BEFORE UPDATE ON public.admission_applications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.admission_applications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admission_applications FROM anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON public.admission_applications TO authenticated;

DROP POLICY IF EXISTS admissions_admin_select ON public.admission_applications;
CREATE POLICY admissions_admin_select ON public.admission_applications FOR SELECT
  USING (public.is_school_admin(school_id));

DROP POLICY IF EXISTS admissions_admin_update ON public.admission_applications;
CREATE POLICY admissions_admin_update ON public.admission_applications FOR UPDATE
  USING (public.is_school_admin(school_id))
  WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS admissions_admin_delete ON public.admission_applications;
CREATE POLICY admissions_admin_delete ON public.admission_applications FOR DELETE
  USING (public.is_school_admin(school_id));

-- Public-safe class list for the admission application form (exposes only class level names, no PII)
CREATE OR REPLACE FUNCTION public.get_public_admission_classes()
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    ARRAY(
      SELECT sub.name
      FROM (
        SELECT c.name, MIN(c.level_order) AS sort_order
        FROM public.classes c
        WHERE c.school_id = (SELECT id FROM public.schools ORDER BY created_at ASC LIMIT 1)
        GROUP BY c.name
        ORDER BY sort_order ASC, c.name ASC
      ) sub
    ),
    ARRAY[]::TEXT[]
  );
$$;

REVOKE ALL ON FUNCTION public.get_public_admission_classes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_admission_classes() TO anon, authenticated;

-- Public-safe RPC for parents to submit an admission query (one or more children)
CREATE OR REPLACE FUNCTION public.submit_admission_application(
  p_parent_name TEXT,
  p_parent_email TEXT,
  p_parent_phone TEXT,
  p_relationship TEXT DEFAULT 'Parent',
  p_occupation TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL,
  p_children JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school RECORD;
  v_email TEXT;
  v_parent_name TEXT;
  v_parent_phone TEXT;
  v_child JSONB;
  v_clean_children JSONB := '[]'::jsonb;
  v_child_count INTEGER;
  v_recent_count INTEGER;
  v_pending_count INTEGER;
  v_ref TEXT;
  v_app_id UUID;
BEGIN
  SELECT id, name INTO v_school FROM public.schools ORDER BY created_at ASC LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The school has not opened admissions on this portal yet.';
  END IF;

  v_parent_name := left(trim(COALESCE(p_parent_name, '')), 120);
  v_email := lower(left(trim(COALESCE(p_parent_email, '')), 254));
  v_parent_phone := left(trim(COALESCE(p_parent_phone, '')), 30);

  IF length(v_parent_name) < 2 THEN
    RAISE EXCEPTION 'Please enter the parent or guardian full name.';
  END IF;

  IF v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' THEN
    RAISE EXCEPTION 'Please enter a valid email address.';
  END IF;

  IF length(regexp_replace(v_parent_phone, '\D', '', 'g')) < 7 THEN
    RAISE EXCEPTION 'Please enter a valid phone number.';
  END IF;

  IF p_children IS NULL OR jsonb_typeof(p_children) <> 'array' THEN
    RAISE EXCEPTION 'Please include at least one child in your admission query.';
  END IF;

  v_child_count := jsonb_array_length(p_children);
  IF v_child_count < 1 OR v_child_count > 10 THEN
    RAISE EXCEPTION 'You can apply for between 1 and 10 children in one submission.';
  END IF;

  FOR v_child IN SELECT * FROM jsonb_array_elements(p_children) LOOP
    IF length(trim(COALESCE(v_child->>'first_name', ''))) < 1
       OR length(trim(COALESCE(v_child->>'last_name', ''))) < 1
       OR COALESCE(v_child->>'gender', '') NOT IN ('male', 'female')
       OR length(trim(COALESCE(v_child->>'desired_class', ''))) < 1 THEN
      RAISE EXCEPTION 'Each child must include first name, last name, gender, and desired class.';
    END IF;

    v_clean_children := v_clean_children || jsonb_build_array(
      jsonb_build_object(
        'first_name', left(trim(v_child->>'first_name'), 80),
        'last_name', left(trim(v_child->>'last_name'), 80),
        'gender', v_child->>'gender',
        'date_of_birth', NULLIF(left(trim(COALESCE(v_child->>'date_of_birth', '')), 20), ''),
        'desired_class', left(trim(v_child->>'desired_class'), 60),
        'previous_school', NULLIF(left(trim(COALESCE(v_child->>'previous_school', '')), 120), ''),
        'notes', NULLIF(left(trim(COALESCE(v_child->>'notes', '')), 400), '')
      )
    );
  END LOOP;

  -- Abuse & duplicate-submit guard
  SELECT COUNT(*) INTO v_recent_count
  FROM public.admission_applications
  WHERE lower(parent_email) = v_email
    AND created_at > NOW() - INTERVAL '60 seconds';
  IF v_recent_count > 0 THEN
    RAISE EXCEPTION 'An admission query from this email was just submitted. Please wait a moment before submitting again.';
  END IF;

  SELECT COUNT(*) INTO v_pending_count
  FROM public.admission_applications
  WHERE lower(parent_email) = v_email
    AND status IN ('pending', 'visit_scheduled');
  IF v_pending_count >= 5 THEN
    RAISE EXCEPTION 'You already have pending admission queries under review. Please visit the school office for assistance.';
  END IF;

  v_ref := 'ADM-' || to_char(NOW(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  INSERT INTO public.admission_applications (
    school_id, reference_code, parent_name, parent_email, parent_phone,
    relationship, occupation, address, children, status
  ) VALUES (
    v_school.id,
    v_ref,
    v_parent_name,
    v_email,
    v_parent_phone,
    COALESCE(NULLIF(left(trim(COALESCE(p_relationship, '')), 40), ''), 'Parent'),
    NULLIF(left(trim(COALESCE(p_occupation, '')), 120), ''),
    NULLIF(left(trim(COALESCE(p_address, '')), 300), ''),
    v_clean_children,
    'pending'
  )
  RETURNING id INTO v_app_id;

  -- Notify active school admins
  INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
  SELECT v_school.id, sm.user_id, 'announcement', 'New Admission Query Received',
    v_parent_name || ' applied for ' || v_child_count || ' child' || CASE WHEN v_child_count = 1 THEN '' ELSE 'ren' END || ' (' || v_ref || ').',
    '/admissions'
  FROM public.school_memberships sm
  WHERE sm.school_id = v_school.id
    AND sm.status = 'active'
    AND sm.role IN ('super_admin', 'school_admin', 'sub_admin');

  RETURN jsonb_build_object(
    'id', v_app_id,
    'reference_code', v_ref,
    'school_name', v_school.name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_admission_application(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_admission_application(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO anon, authenticated;

-- Disable public self-signup membership requests after school creation.
-- New parent accounts are created only by administrators upon admission approval.
CREATE OR REPLACE FUNCTION public.request_school_membership(p_role TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'New accounts cannot be created from the portal. Please submit an admission query and visit the school office to complete enrollment.';
END;
$$;

REVOKE ALL ON FUNCTION public.request_school_membership(TEXT) FROM PUBLIC, anon, authenticated;


-- ---------------------------------------------------------------------------
-- PART: 0002_multi_school_sites (merged into single setup SQL)
-- ---------------------------------------------------------------------------
ALTER TABLE public.bootstrap_admin_emails ADD COLUMN IF NOT EXISTS school_slug TEXT;
ALTER TABLE public.bootstrap_admin_emails DROP CONSTRAINT IF EXISTS bootstrap_admin_emails_school_slug_format;
ALTER TABLE public.bootstrap_admin_emails ADD CONSTRAINT bootstrap_admin_emails_school_slug_format
  CHECK (school_slug IS NULL OR school_slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$');

DROP FUNCTION IF EXISTS public.register_school_workspace(TEXT, TEXT, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.register_school_workspace(
  p_school_name TEXT,
  p_school_type TEXT DEFAULT 'combined',
  p_state TEXT DEFAULT 'Lagos',
  p_phone TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL,
  p_slug TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_auth_email TEXT;
  v_confirmed BOOLEAN;
  v_school_id UUID;
  v_session_id UUID;
  v_slug TEXT;
  v_levels TEXT[];
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to register a school';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('register_school_workspace'));

  v_slug := COALESCE(
    NULLIF(lower(trim(COALESCE(p_slug, ''))), ''),
    NULLIF(trim(both '-' from lower(regexp_replace(trim(p_school_name), '[^a-zA-Z0-9]+', '-', 'g'))), '') || '-' || substr(gen_random_uuid()::text, 1, 6)
  );

  IF length(v_slug) < 3 THEN
    v_slug := 'school-' || substr(gen_random_uuid()::text, 1, 6);
  END IF;

  IF v_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' THEN
    RAISE EXCEPTION 'The school site code must be 3-40 characters: lowercase letters, numbers and hyphens only.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.schools s WHERE s.slug = v_slug) THEN
    RAISE EXCEPTION 'This school has already been created. New users must be added by the school administrator.';
  END IF;

  SELECT lower(u.email), (u.email_confirmed_at IS NOT NULL)
    INTO v_auth_email, v_confirmed
  FROM auth.users u
  WHERE u.id = v_user_id;

  IF v_auth_email IS NULL OR NOT COALESCE(v_confirmed, FALSE) THEN
    RAISE EXCEPTION 'Please confirm your email address before creating the school workspace.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.bootstrap_admin_emails b
    WHERE b.email = v_auth_email AND (b.school_slug IS NULL OR b.school_slug = v_slug)
  ) THEN
    RAISE EXCEPTION 'This account is not authorised to create this school. Ask the platform owner to add your email to the setup allowlist for this school.';
  END IF;

  v_levels := CASE COALESCE(p_school_type, 'combined')
    WHEN 'primary' THEN ARRAY['primary']::TEXT[]
    WHEN 'secondary' THEN ARRAY['jss','sss']::TEXT[]
    ELSE ARRAY['primary','jss','sss']::TEXT[]
  END;

  INSERT INTO public.schools (name, short_name, slug, school_type, state, phone, address, email, levels, onboarding_completed)
  VALUES (trim(p_school_name), trim(p_school_name), v_slug, COALESCE(p_school_type, 'combined'), COALESCE(p_state, 'Lagos'), p_phone, p_address, v_auth_email, v_levels, FALSE)
  RETURNING id INTO v_school_id;

  INSERT INTO public.school_memberships (school_id, user_id, role, status)
  VALUES (v_school_id, v_user_id, 'super_admin', 'active');

  INSERT INTO public.school_settings (school_id) VALUES (v_school_id);

  INSERT INTO public.academic_sessions (school_id, name, start_date, end_date, is_current)
  VALUES (v_school_id, to_char(CURRENT_DATE, 'YYYY') || '/' || to_char(CURRENT_DATE + INTERVAL '1 year', 'YYYY'), CURRENT_DATE, CURRENT_DATE + INTERVAL '10 months', TRUE)
  RETURNING id INTO v_session_id;

  INSERT INTO public.terms (school_id, session_id, name, term_order, start_date, end_date, is_current)
  VALUES
    (v_school_id, v_session_id, 'First Term', 1, CURRENT_DATE, CURRENT_DATE + INTERVAL '3 months', TRUE),
    (v_school_id, v_session_id, 'Second Term', 2, CURRENT_DATE + INTERVAL '4 months', CURRENT_DATE + INTERVAL '7 months', FALSE),
    (v_school_id, v_session_id, 'Third Term', 3, CURRENT_DATE + INTERVAL '8 months', CURRENT_DATE + INTERVAL '10 months', FALSE);

  IF p_school_type IN ('primary', 'combined') THEN
    INSERT INTO public.classes (school_id, name, level_category, level_order, arm)
    VALUES
      (v_school_id, 'Primary 1', 'primary', 1, 'A'),
      (v_school_id, 'Primary 2', 'primary', 2, 'A'),
      (v_school_id, 'Primary 3', 'primary', 3, 'A'),
      (v_school_id, 'Primary 4', 'primary', 4, 'A'),
      (v_school_id, 'Primary 5', 'primary', 5, 'A'),
      (v_school_id, 'Primary 6', 'primary', 6, 'A');
  END IF;

  IF p_school_type IN ('secondary', 'combined') THEN
    INSERT INTO public.classes (school_id, name, level_category, level_order, arm)
    VALUES
      (v_school_id, 'JSS 1', 'jss', 7, 'A'),
      (v_school_id, 'JSS 2', 'jss', 8, 'A'),
      (v_school_id, 'JSS 3', 'jss', 9, 'A'),
      (v_school_id, 'SSS 1', 'sss', 10, 'A'),
      (v_school_id, 'SSS 2', 'sss', 11, 'A'),
      (v_school_id, 'SSS 3', 'sss', 12, 'A');
  END IF;

  INSERT INTO public.subjects (school_id, name, code, level_category, is_core)
  VALUES
    (v_school_id, 'English Language', 'ENG', 'all', TRUE),
    (v_school_id, 'Mathematics', 'MTH', 'all', TRUE),
    (v_school_id, 'Basic Science', 'BSC', 'primary', TRUE),
    (v_school_id, 'Civic Education', 'CIV', 'all', TRUE),
    (v_school_id, 'Computer Studies', 'ICT', 'all', FALSE);

  INSERT INTO public.fee_categories (school_id, name, description, default_amount, is_mandatory)
  VALUES
    (v_school_id, 'Tuition Fee', 'Standard termly tuition fee', 65000, TRUE),
    (v_school_id, 'Development Levy', 'Campus maintenance & ICT levy', 15000, TRUE),
    (v_school_id, 'Uniform & Books', 'Termly textbooks and school kit', 22000, FALSE);

  RETURN v_school_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.register_school_workspace(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

DROP POLICY IF EXISTS schools_select ON public.schools;
CREATE POLICY schools_select ON public.schools FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.school_memberships sm
      WHERE sm.school_id = schools.id AND sm.user_id = auth.uid()
    )
  );

CREATE TABLE IF NOT EXISTS public.school_payment_settings (
  school_id UUID PRIMARY KEY REFERENCES public.schools(id) ON DELETE CASCADE,
  flutterwave_public_key TEXT,
  secret_key_last4 TEXT,
  secret_key_set BOOLEAN NOT NULL DEFAULT FALSE,
  webhook_hash_set BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.school_payment_secrets (
  school_id UUID PRIMARY KEY REFERENCES public.schools(id) ON DELETE CASCADE,
  secret_key_enc TEXT,
  webhook_hash_enc TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.school_payment_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_payment_secrets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS school_payment_settings_select ON public.school_payment_settings;
CREATE POLICY school_payment_settings_select ON public.school_payment_settings FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.school_memberships sm
      WHERE sm.school_id = school_payment_settings.school_id
        AND sm.user_id = auth.uid()
        AND sm.status = 'active'
        AND sm.role IN ('super_admin', 'school_admin', 'sub_admin')
    )
  );

REVOKE ALL ON public.school_payment_settings FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.school_payment_settings FROM authenticated;
REVOKE ALL ON public.school_payment_secrets FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_payment_public_config(p_school_id UUID)
RETURNS TABLE(flutterwave_public_key TEXT, secret_key_set BOOLEAN)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT sps.flutterwave_public_key, sps.secret_key_set
  FROM public.school_payment_settings sps
  WHERE sps.school_id = p_school_id
    AND EXISTS (
      SELECT 1 FROM public.school_memberships sm
      WHERE sm.school_id = p_school_id
        AND sm.user_id = auth.uid()
        AND sm.status = 'active'
    )
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_payment_public_config(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_payment_public_config(UUID) TO authenticated;


-- ---------------------------------------------------------------------------
-- PART: 0003_themes_and_tools (merged into single setup SQL)
-- ---------------------------------------------------------------------------
ALTER TABLE public.school_settings
  ADD COLUMN IF NOT EXISTS theme_preset TEXT NOT NULL DEFAULT 'navy-gold',
  ADD COLUMN IF NOT EXISTS brand_primary TEXT NOT NULL DEFAULT '#0F2547',
  ADD COLUMN IF NOT EXISTS brand_accent TEXT NOT NULL DEFAULT '#C9A24B',
  ADD COLUMN IF NOT EXISTS font_pairing TEXT NOT NULL DEFAULT 'geometric',
  ADD COLUMN IF NOT EXISTS corner_style TEXT NOT NULL DEFAULT 'balanced',
  ADD COLUMN IF NOT EXISTS online_payments_enabled BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.school_settings s
   SET online_payments_enabled = TRUE
  FROM public.school_payment_settings p
 WHERE p.school_id = s.school_id
   AND p.secret_key_set = TRUE
   AND p.flutterwave_public_key IS NOT NULL
   AND s.online_payments_enabled = FALSE;

ALTER TABLE public.school_settings DROP CONSTRAINT IF EXISTS school_settings_brand_primary_hex;
ALTER TABLE public.school_settings ADD CONSTRAINT school_settings_brand_primary_hex
  CHECK (brand_primary ~ '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$');

ALTER TABLE public.school_settings DROP CONSTRAINT IF EXISTS school_settings_brand_accent_hex;
ALTER TABLE public.school_settings ADD CONSTRAINT school_settings_brand_accent_hex
  CHECK (brand_accent ~ '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$');

ALTER TABLE public.school_settings DROP CONSTRAINT IF EXISTS school_settings_font_pairing_chk;
ALTER TABLE public.school_settings ADD CONSTRAINT school_settings_font_pairing_chk
  CHECK (font_pairing IN ('geometric', 'editorial', 'modern'));

ALTER TABLE public.school_settings DROP CONSTRAINT IF EXISTS school_settings_corner_style_chk;
ALTER TABLE public.school_settings ADD CONSTRAINT school_settings_corner_style_chk
  CHECK (corner_style IN ('sharp', 'balanced', 'soft'));

CREATE TABLE IF NOT EXISTS public.timetable_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  teacher_id UUID REFERENCES public.teachers(id) ON DELETE SET NULL,
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 5),
  period_index INTEGER NOT NULL CHECK (period_index BETWEEN 1 AND 12),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  room TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (class_id, day_of_week, period_index)
);

CREATE INDEX IF NOT EXISTS idx_timetable_slots_school_class
  ON public.timetable_slots (school_id, class_id, day_of_week, period_index);

CREATE INDEX IF NOT EXISTS idx_timetable_slots_teacher
  ON public.timetable_slots (school_id, teacher_id, day_of_week, period_index);

DROP TRIGGER IF EXISTS trg_timetable_slots_updated_at ON public.timetable_slots;
CREATE TRIGGER trg_timetable_slots_updated_at
  BEFORE UPDATE ON public.timetable_slots
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.timetable_slots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS timetable_slots_select ON public.timetable_slots;
CREATE POLICY timetable_slots_select ON public.timetable_slots FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.school_memberships sm
      WHERE sm.school_id = timetable_slots.school_id
        AND sm.user_id = auth.uid()
        AND sm.status = 'active'
    )
  );

DROP POLICY IF EXISTS timetable_slots_admin_write ON public.timetable_slots;
CREATE POLICY timetable_slots_admin_write ON public.timetable_slots FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.school_memberships sm
      WHERE sm.school_id = timetable_slots.school_id
        AND sm.user_id = auth.uid()
        AND sm.status = 'active'
        AND sm.role IN ('super_admin', 'school_admin', 'sub_admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.school_memberships sm
      WHERE sm.school_id = timetable_slots.school_id
        AND sm.user_id = auth.uid()
        AND sm.status = 'active'
        AND sm.role IN ('super_admin', 'school_admin', 'sub_admin')
    )
  );

ALTER TABLE public.student_fees
  ADD COLUMN IF NOT EXISTS last_reminded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reminder_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.fee_reminder_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_fee_id UUID NOT NULL REFERENCES public.student_fees(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('in_app', 'whatsapp', 'both')),
  sent_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fee_reminder_logs_school
  ON public.fee_reminder_logs (school_id, student_fee_id, created_at DESC);

ALTER TABLE public.fee_reminder_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fee_reminder_logs_admin ON public.fee_reminder_logs;
CREATE POLICY fee_reminder_logs_admin ON public.fee_reminder_logs FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.school_memberships sm
      WHERE sm.school_id = fee_reminder_logs.school_id
        AND sm.user_id = auth.uid()
        AND sm.status = 'active'
        AND sm.role IN ('super_admin', 'school_admin', 'sub_admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.school_memberships sm
      WHERE sm.school_id = fee_reminder_logs.school_id
        AND sm.user_id = auth.uid()
        AND sm.status = 'active'
        AND sm.role IN ('super_admin', 'school_admin', 'sub_admin')
    )
  );


-- ---------------------------------------------------------------------------
-- PART: 0010_in_app_school_identity (DB-first identity, hostname resolution & setup health)
-- ---------------------------------------------------------------------------
ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS short_name TEXT,
  ADD COLUMN IF NOT EXISTS whatsapp TEXT,
  ADD COLUMN IF NOT EXISTS domain TEXT,
  ADD COLUMN IF NOT EXISTS levels TEXT[] NOT NULL DEFAULT ARRAY['primary','jss','sss']::TEXT[],
  ADD COLUMN IF NOT EXISTS exam_names TEXT DEFAULT 'WAEC and NECO',
  ADD COLUMN IF NOT EXISTS term_count INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.schools DROP CONSTRAINT IF EXISTS schools_term_count_chk;
ALTER TABLE public.schools ADD CONSTRAINT schools_term_count_chk
  CHECK (term_count BETWEEN 1 AND 3);

CREATE UNIQUE INDEX IF NOT EXISTS idx_schools_domain_unique
  ON public.schools (lower(trim(domain)))
  WHERE domain IS NOT NULL AND trim(domain) <> '';

-- Internal school resolution: (1) hostname matching schools.domain, (2) fallback slug, (3) single configured school
CREATE OR REPLACE FUNCTION public.resolve_school_id(
  p_slug TEXT DEFAULT NULL,
  p_hostname TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_host TEXT := NULLIF(lower(trim(COALESCE(p_hostname, ''))), '');
  v_alt_host TEXT;
  v_slug TEXT := NULLIF(lower(trim(COALESCE(p_slug, ''))), '');
  v_count INTEGER;
BEGIN
  IF v_host IS NOT NULL THEN
    IF v_host LIKE 'ais-pre-%' THEN
      v_alt_host := 'ais-dev-' || substring(v_host FROM 9);
    ELSIF v_host LIKE 'ais-dev-%' THEN
      v_alt_host := 'ais-pre-' || substring(v_host FROM 9);
    END IF;

    SELECT s.id INTO v_id
    FROM public.schools s
    WHERE s.domain IS NOT NULL
      AND trim(s.domain) <> ''
      AND (
        lower(trim(s.domain)) = v_host
        OR (v_alt_host IS NOT NULL AND lower(trim(s.domain)) = v_alt_host)
      )
    ORDER BY s.created_at ASC
    LIMIT 1;
    IF v_id IS NOT NULL THEN
      RETURN v_id;
    END IF;
  END IF;

  IF v_slug IS NOT NULL THEN
    SELECT s.id INTO v_id
    FROM public.schools s
    WHERE s.slug = v_slug
    ORDER BY s.created_at ASC
    LIMIT 1;
    IF v_id IS NOT NULL THEN
      RETURN v_id;
    END IF;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.schools;
  IF v_count = 1 THEN
    SELECT s.id INTO v_id FROM public.schools s LIMIT 1;
    RETURN v_id;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.schools WHERE is_active = TRUE;
  IF v_count = 1 THEN
    SELECT s.id INTO v_id FROM public.schools s WHERE s.is_active = TRUE LIMIT 1;
    RETURN v_id;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.schools WHERE is_active = TRUE AND onboarding_completed = TRUE;
  IF v_count = 1 THEN
    SELECT s.id INTO v_id FROM public.schools s WHERE s.is_active = TRUE AND s.onboarding_completed = TRUE LIMIT 1;
    RETURN v_id;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_school_id(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Public, read-only bootstrap RPC returning safe public school fields & theme (zero PII)
DROP FUNCTION IF EXISTS public.get_school_bootstrap_status();
DROP FUNCTION IF EXISTS public.get_school_bootstrap_status(TEXT);
DROP FUNCTION IF EXISTS public.get_school_bootstrap_status(TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.get_school_bootstrap_status(
  p_slug TEXT DEFAULT NULL,
  p_hostname TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school_id UUID;
  v_school_count INTEGER;
  v_row JSONB;
BEGIN
  SELECT COUNT(*) INTO v_school_count FROM public.schools;
  v_school_id := public.resolve_school_id(p_slug, p_hostname);

  IF v_school_id IS NULL THEN
    RETURN jsonb_build_object(
      'has_school', FALSE,
      'school_count', v_school_count,
      'resolution_failed', (v_school_count > 0),
      'school_id', NULL,
      'school_name', NULL,
      'slug', NULL,
      'domain', NULL,
      'onboarding_completed', FALSE,
      'school', NULL,
      'theme', NULL
    );
  END IF;

  SELECT jsonb_build_object(
    'has_school', TRUE,
    'school_count', v_school_count,
    'resolution_failed', FALSE,
    'school_id', s.id,
    'school_name', s.name,
    'slug', s.slug,
    'domain', s.domain,
    'onboarding_completed', s.onboarding_completed,
    'school', jsonb_build_object(
      'id', s.id,
      'slug', s.slug,
      'domain', s.domain,
      'name', s.name,
      'short_name', COALESCE(NULLIF(trim(s.short_name), ''), s.name),
      'motto', s.motto,
      'address', s.address,
      'phone', s.phone,
      'whatsapp', s.whatsapp,
      'email', s.email,
      'logo_url', s.logo_url,
      'hero_image_url', s.hero_image_url,
      'site_config', s.site_config,
      'state', s.state,
      'school_type', s.school_type,
      'levels', COALESCE(to_jsonb(s.levels), '["primary","jss","sss"]'::jsonb),
      'exam_names', s.exam_names,
      'term_count', COALESCE(s.term_count, 3),
      'onboarding_completed', s.onboarding_completed
    ),
    'theme', jsonb_build_object(
      'theme_preset', COALESCE(ss.theme_preset, 'navy-gold'),
      'brand_primary', COALESCE(ss.brand_primary, '#0F2547'),
      'brand_accent', COALESCE(ss.brand_accent, '#C9A24B'),
      'font_pairing', COALESCE(ss.font_pairing, 'geometric'),
      'corner_style', COALESCE(ss.corner_style, 'balanced')
    )
  ) INTO v_row
  FROM public.schools s
  LEFT JOIN public.school_settings ss ON ss.school_id = s.id
  WHERE s.id = v_school_id;

  RETURN COALESCE(v_row, jsonb_build_object('has_school', FALSE, 'school_count', v_school_count, 'resolution_failed', FALSE));
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_school_bootstrap_status(TEXT, TEXT) TO anon, authenticated;

-- Public-safe class list using resolve_school_id
DROP FUNCTION IF EXISTS public.get_public_admission_classes();
DROP FUNCTION IF EXISTS public.get_public_admission_classes(TEXT);
DROP FUNCTION IF EXISTS public.get_public_admission_classes(TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.get_public_admission_classes(
  p_slug TEXT DEFAULT NULL,
  p_hostname TEXT DEFAULT NULL
)
RETURNS TEXT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    ARRAY(
      SELECT sub.name
      FROM (
        SELECT c.name, MIN(c.level_order) AS sort_order
        FROM public.classes c
        WHERE c.school_id = public.resolve_school_id(p_slug, p_hostname)
        GROUP BY c.name
        ORDER BY sort_order ASC, c.name ASC
      ) sub
    ),
    ARRAY[]::TEXT[]
  );
$$;

REVOKE ALL ON FUNCTION public.get_public_admission_classes(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_admission_classes(TEXT, TEXT) TO anon, authenticated;

-- Public admission form using resolve_school_id
DROP FUNCTION IF EXISTS public.submit_admission_application(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB);
DROP FUNCTION IF EXISTS public.submit_admission_application(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT);
DROP FUNCTION IF EXISTS public.submit_admission_application(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.submit_admission_application(
  p_parent_name TEXT,
  p_parent_email TEXT,
  p_parent_phone TEXT,
  p_relationship TEXT DEFAULT 'Parent',
  p_occupation TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL,
  p_children JSONB DEFAULT '[]'::jsonb,
  p_slug TEXT DEFAULT NULL,
  p_hostname TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school RECORD;
  v_school_id UUID;
  v_email TEXT;
  v_parent_name TEXT;
  v_parent_phone TEXT;
  v_child JSONB;
  v_clean_children JSONB := '[]'::jsonb;
  v_child_count INTEGER;
  v_recent_count INTEGER;
  v_pending_count INTEGER;
  v_ref TEXT;
  v_app_id UUID;
BEGIN
  v_school_id := public.resolve_school_id(p_slug, p_hostname);
  IF v_school_id IS NOT NULL THEN
    SELECT id, name INTO v_school FROM public.schools WHERE id = v_school_id;
  END IF;
  IF v_school.id IS NULL THEN
    RAISE EXCEPTION 'The school has not opened admissions on this portal yet.';
  END IF;
  -- The school can close admissions from its Website page.
  IF EXISTS (
    SELECT 1 FROM public.schools
    WHERE id = v_school.id AND site_config #>> '{admissions,open}' = 'false'
  ) THEN
    RAISE EXCEPTION 'Admissions are closed at the moment. Please contact the school office.';
  END IF;

  v_parent_name := left(trim(COALESCE(p_parent_name, '')), 120);
  v_email := lower(left(trim(COALESCE(p_parent_email, '')), 254));
  v_parent_phone := left(trim(COALESCE(p_parent_phone, '')), 30);

  IF length(v_parent_name) < 2 THEN
    RAISE EXCEPTION 'Please enter the parent or guardian full name.';
  END IF;

  IF v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' THEN
    RAISE EXCEPTION 'Please enter a valid email address.';
  END IF;

  IF length(regexp_replace(v_parent_phone, '\D', '', 'g')) < 7 THEN
    RAISE EXCEPTION 'Please enter a valid phone number.';
  END IF;

  IF p_children IS NULL OR jsonb_typeof(p_children) <> 'array' THEN
    RAISE EXCEPTION 'Please include at least one child in your admission query.';
  END IF;

  v_child_count := jsonb_array_length(p_children);
  IF v_child_count < 1 OR v_child_count > 10 THEN
    RAISE EXCEPTION 'You can apply for between 1 and 10 children in one submission.';
  END IF;

  FOR v_child IN SELECT * FROM jsonb_array_elements(p_children) LOOP
    IF length(trim(COALESCE(v_child->>'first_name', ''))) < 1
       OR length(trim(COALESCE(v_child->>'last_name', ''))) < 1
       OR COALESCE(v_child->>'gender', '') NOT IN ('male', 'female')
       OR length(trim(COALESCE(v_child->>'desired_class', ''))) < 1 THEN
      RAISE EXCEPTION 'Each child must include first name, last name, gender, and desired class.';
    END IF;

    v_clean_children := v_clean_children || jsonb_build_array(
      jsonb_build_object(
        'first_name', left(trim(v_child->>'first_name'), 80),
        'last_name', left(trim(v_child->>'last_name'), 80),
        'gender', v_child->>'gender',
        'date_of_birth', NULLIF(left(trim(COALESCE(v_child->>'date_of_birth', '')), 20), ''),
        'desired_class', left(trim(v_child->>'desired_class'), 60),
        'previous_school', NULLIF(left(trim(COALESCE(v_child->>'previous_school', '')), 120), ''),
        'notes', NULLIF(left(trim(COALESCE(v_child->>'notes', '')), 400), '')
      )
    );
  END LOOP;

  SELECT COUNT(*) INTO v_recent_count
  FROM public.admission_applications
  WHERE school_id = v_school.id
    AND lower(parent_email) = v_email
    AND created_at > NOW() - INTERVAL '60 seconds';
  IF v_recent_count > 0 THEN
    RAISE EXCEPTION 'An admission query from this email was just submitted. Please wait a moment before submitting again.';
  END IF;

  SELECT COUNT(*) INTO v_pending_count
  FROM public.admission_applications
  WHERE school_id = v_school.id
    AND lower(parent_email) = v_email
    AND status IN ('pending', 'visit_scheduled');
  IF v_pending_count >= 5 THEN
    RAISE EXCEPTION 'You already have pending admission queries under review. Please visit the school office for assistance.';
  END IF;

  v_ref := 'ADM-' || to_char(NOW(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  INSERT INTO public.admission_applications (
    school_id, reference_code, parent_name, parent_email, parent_phone,
    relationship, occupation, address, children, status
  ) VALUES (
    v_school.id,
    v_ref,
    v_parent_name,
    v_email,
    v_parent_phone,
    COALESCE(NULLIF(left(trim(COALESCE(p_relationship, '')), 40), ''), 'Parent'),
    NULLIF(left(trim(COALESCE(p_occupation, '')), 120), ''),
    NULLIF(left(trim(COALESCE(p_address, '')), 300), ''),
    v_clean_children,
    'pending'
  )
  RETURNING id INTO v_app_id;

  INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
  SELECT v_school.id, sm.user_id, 'announcement', 'New Admission Query Received',
    v_parent_name || ' applied for ' || v_child_count || ' child' || CASE WHEN v_child_count = 1 THEN '' ELSE 'ren' END || ' (' || v_ref || ').',
    '/admissions'
  FROM public.school_memberships sm
  WHERE sm.school_id = v_school.id
    AND sm.status = 'active'
    AND sm.role IN ('super_admin', 'school_admin', 'sub_admin');

  RETURN jsonb_build_object(
    'id', v_app_id,
    'reference_code', v_ref,
    'school_name', v_school.name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_admission_application(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_admission_application(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT) TO anon, authenticated;

-- Privacy-preserving Public Admission Status Lookup RPC using resolve_school_id
DROP FUNCTION IF EXISTS public.lookup_admission_status(TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.lookup_admission_status(TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.lookup_admission_status(
  p_reference_code TEXT,
  p_contact TEXT,
  p_slug TEXT DEFAULT NULL,
  p_hostname TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_school RECORD;
  v_school_id UUID;
  v_ref TEXT;
  v_contact TEXT;
  v_digits TEXT;
  v_app RECORD;
  v_children JSONB := '[]'::jsonb;
BEGIN
  v_ref := upper(trim(COALESCE(p_reference_code, '')));
  v_contact := lower(trim(COALESCE(p_contact, '')));
  v_digits := regexp_replace(v_contact, '\D', '', 'g');

  IF length(v_ref) < 6 OR length(v_contact) < 5 THEN
    RETURN jsonb_build_object('found', FALSE, 'message', 'Enter your reference code and the guardian email or phone used on the form.');
  END IF;

  v_school_id := public.resolve_school_id(p_slug, p_hostname);
  IF v_school_id IS NOT NULL THEN
    SELECT id, name, address, phone INTO v_school FROM public.schools WHERE id = v_school_id;
  END IF;

  IF v_school.id IS NULL THEN
    RETURN jsonb_build_object('found', FALSE, 'message', 'Admissions portal is not active yet.');
  END IF;

  SELECT * INTO v_app
  FROM public.admission_applications a
  WHERE a.school_id = v_school.id
    AND upper(a.reference_code) = v_ref
    AND (
      lower(a.parent_email) = v_contact
      OR (
        length(v_digits) >= 7
        AND right(regexp_replace(COALESCE(a.parent_phone, ''), '\D', '', 'g'), 7) = right(v_digits, 7)
      )
    )
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', FALSE, 'message', 'No matching application found. Check your reference code and guardian email or phone.');
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'first_name', COALESCE(elem->>'first_name', 'Applicant'),
        'desired_class', COALESCE(elem->>'desired_class', '')
      )
    ),
    '[]'::jsonb
  ) INTO v_children
  FROM jsonb_array_elements(COALESCE(v_app.children, '[]'::jsonb)) elem;

  RETURN jsonb_build_object(
    'found', TRUE,
    'reference_code', v_app.reference_code,
    'status', v_app.status,
    'school_name', v_school.name,
    'school_address', v_school.address,
    'school_phone', v_school.phone,
    'submitted_at', v_app.created_at,
    'updated_at', v_app.updated_at,
    'admin_notes', v_app.admin_notes,
    'children', v_children
  );
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_admission_status(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_admission_status(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- Public-safe setup health summary (tables, storage buckets, school count - zero PII)
CREATE OR REPLACE FUNCTION public.get_setup_health()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_buckets TEXT[];
  v_school_count INTEGER := 0;
  v_tables_ready BOOLEAN := FALSE;
BEGIN
  SELECT COUNT(*) INTO v_school_count FROM public.schools;
  SELECT COALESCE(ARRAY(SELECT id FROM storage.buckets), ARRAY[]::TEXT[]) INTO v_buckets;
  v_tables_ready := (
    to_regclass('public.schools') IS NOT NULL
    AND to_regclass('public.school_settings') IS NOT NULL
    AND to_regclass('public.timetable_slots') IS NOT NULL
    AND to_regclass('public.admission_applications') IS NOT NULL
    AND to_regclass('public.school_payment_settings') IS NOT NULL
  );

  RETURN jsonb_build_object(
    'tables_ready', v_tables_ready,
    'school_count', v_school_count,
    'storage_buckets', COALESCE(to_jsonb(v_buckets), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_setup_health() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_setup_health() TO anon, authenticated;

-- ============================================================================
-- PER-SCHOOL SUBSCRIPTION ACCESS CONTROL, 30-DAY TRIAL & PLATFORM ADMIN
-- Idempotent & safe to re-run. Suspension only blocks access; never deletes data.
-- ============================================================================

-- 1. Platform Admins (only these users can read/write subscriptions across schools)
CREATE TABLE IF NOT EXISTS public.platform_admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  email TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_platform_admins_user_id ON public.platform_admins(user_id);
CREATE INDEX IF NOT EXISTS idx_platform_admins_lower_email ON public.platform_admins(lower(email));

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE (pa.user_id IS NOT NULL AND pa.user_id = auth.uid())
       OR lower(pa.email) = lower(COALESCE((SELECT u.email FROM auth.users u WHERE u.id = auth.uid()), ''))
  );
$$;

REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO anon, authenticated;

-- 2. Platform Settings (single-row config editable only by platform admins)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
  trial_days INTEGER NOT NULL DEFAULT 30 CHECK (trial_days >= 1 AND trial_days <= 365),
  default_amount_ngn NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (default_amount_ngn >= 0),
  support_whatsapp TEXT NOT NULL DEFAULT '',
  bank_details TEXT NOT NULL DEFAULT '',
  renewal_message TEXT NOT NULL DEFAULT 'Hello! We would like to renew our Edubridge school subscription.',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS default_amount_ngn NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (default_amount_ngn >= 0);

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS hero_image_url TEXT;

INSERT INTO public.platform_settings (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING;

-- 3. School Subscriptions
CREATE TABLE IF NOT EXISTS public.school_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL UNIQUE REFERENCES public.schools(id) ON DELETE CASCADE,
  plan_name TEXT NOT NULL DEFAULT 'Standard',
  plan_status TEXT NOT NULL DEFAULT 'trial' CHECK (plan_status IN ('trial', 'paid')),
  amount_ngn NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (amount_ngn >= 0),
  trial_started_at TIMESTAMPTZ,
  trial_ends_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  grace_days INTEGER NOT NULL DEFAULT 7 CHECK (grace_days >= 0 AND grace_days <= 90),
  manual_override TEXT CHECK (manual_override IN ('active', 'suspended')),
  manual_note TEXT,
  last_payment_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_school_subscriptions_status ON public.school_subscriptions(plan_status);
CREATE INDEX IF NOT EXISTS idx_school_subscriptions_trial_ends ON public.school_subscriptions(trial_ends_at);
CREATE INDEX IF NOT EXISTS idx_school_subscriptions_expires_at ON public.school_subscriptions(expires_at);

-- 4. Subscription Payments
CREATE TABLE IF NOT EXISTS public.subscription_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  amount_ngn NUMERIC(12, 2) NOT NULL CHECK (amount_ngn > 0),
  paid_on DATE NOT NULL DEFAULT CURRENT_DATE,
  method TEXT NOT NULL CHECK (method IN ('bank_transfer', 'cash', 'flutterwave')),
  reference TEXT NOT NULL UNIQUE,
  months INTEGER NOT NULL DEFAULT 1 CHECK (months >= 1 AND months <= 60),
  extended_until TIMESTAMPTZ NOT NULL,
  recorded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscription_payments_school ON public.subscription_payments(school_id, created_at DESC);

-- 5. Subscription Audit Log
CREATE TABLE IF NOT EXISTS public.subscription_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  note TEXT,
  actor UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_email TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscription_audit_school ON public.subscription_audit(school_id, created_at DESC);

-- 6. Reminder deduplication log (so scheduled reminders never repeat)
CREATE TABLE IF NOT EXISTS public.subscription_reminder_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  reminder_key TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (school_id, reminder_key)
);

-- Enable RLS on all subscription & platform tables
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_reminder_log ENABLE ROW LEVEL SECURITY;

-- Policies: platform_admins (self-read or platform admin; prevent self-lockout via trigger below)
DROP POLICY IF EXISTS platform_admins_select ON public.platform_admins;
CREATE POLICY platform_admins_select ON public.platform_admins FOR SELECT
  USING (
    public.is_platform_admin()
    OR (auth.uid() IS NOT NULL AND user_id = auth.uid())
  );
DROP POLICY IF EXISTS platform_admins_manage ON public.platform_admins;
CREATE POLICY platform_admins_manage ON public.platform_admins FOR ALL
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- Prevent removing the last platform admin or deleting yourself
CREATE OR REPLACE FUNCTION public.prevent_platform_admin_lockout()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_remaining INTEGER;
  v_caller_email TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT lower(email) INTO v_caller_email FROM auth.users WHERE id = auth.uid();
    IF (OLD.user_id IS NOT NULL AND OLD.user_id = auth.uid())
       OR (v_caller_email IS NOT NULL AND lower(OLD.email) = v_caller_email) THEN
      RAISE EXCEPTION 'Platform admins cannot remove their own access.';
    END IF;
    SELECT COUNT(*) INTO v_remaining FROM public.platform_admins WHERE id <> OLD.id;
    IF v_remaining = 0 THEN
      RAISE EXCEPTION 'At least one platform admin must remain.';
    END IF;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_platform_admin_lockout ON public.platform_admins;
CREATE TRIGGER trg_prevent_platform_admin_lockout
  BEFORE DELETE ON public.platform_admins
  FOR EACH ROW EXECUTE FUNCTION public.prevent_platform_admin_lockout();

-- Policies: platform_settings (platform admins read/write; school admins read via RPC for renewal modal)
DROP POLICY IF EXISTS platform_settings_select ON public.platform_settings;
CREATE POLICY platform_settings_select ON public.platform_settings FOR SELECT
  USING (public.is_platform_admin());
DROP POLICY IF EXISTS platform_settings_manage ON public.platform_settings;
CREATE POLICY platform_settings_manage ON public.platform_settings FOR ALL
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- Policies: school_subscriptions (platform admins full access; school admin read-only own school; never write)
DROP POLICY IF EXISTS school_subscriptions_select ON public.school_subscriptions;
CREATE POLICY school_subscriptions_select ON public.school_subscriptions FOR SELECT
  USING (
    public.is_platform_admin()
    OR public.is_school_admin(school_id)
  );
DROP POLICY IF EXISTS school_subscriptions_manage ON public.school_subscriptions;
CREATE POLICY school_subscriptions_manage ON public.school_subscriptions FOR ALL
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- Policies: subscription_payments, subscription_audit, subscription_reminder_log (platform admins only)
DROP POLICY IF EXISTS subscription_payments_platform ON public.subscription_payments;
CREATE POLICY subscription_payments_platform ON public.subscription_payments FOR ALL
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS subscription_audit_platform ON public.subscription_audit;
CREATE POLICY subscription_audit_platform ON public.subscription_audit FOR ALL
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS subscription_reminder_log_platform ON public.subscription_reminder_log;
CREATE POLICY subscription_reminder_log_platform ON public.subscription_reminder_log FOR ALL
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- 7. Core SQL functions: subscription_status, school_has_access, school_can_write
CREATE OR REPLACE FUNCTION public.subscription_status(p_school_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub public.school_subscriptions%ROWTYPE;
  v_end TIMESTAMPTZ;
  v_grace_end TIMESTAMPTZ;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  IF p_school_id IS NULL THEN
    RETURN 'trial';
  END IF;

  SELECT * INTO v_sub FROM public.school_subscriptions WHERE school_id = p_school_id;

  -- A school with no subscription row yet counts as trial until first-run setup finishes.
  IF NOT FOUND THEN
    RETURN 'trial';
  END IF;

  -- Manual override always wins.
  IF v_sub.manual_override = 'suspended' THEN
    RETURN 'suspended';
  END IF;
  IF v_sub.manual_override = 'active' THEN
    RETURN 'active';
  END IF;

  IF v_sub.plan_status = 'trial' THEN
    v_end := COALESCE(v_sub.trial_ends_at, v_now + INTERVAL '30 days');
    v_grace_end := v_end + make_interval(days => GREATEST(COALESCE(v_sub.grace_days, 7), 0));
    IF v_now <= v_end THEN
      IF v_end - v_now <= INTERVAL '7 days' THEN
        RETURN 'trial_ending';
      END IF;
      RETURN 'trial';
    ELSIF v_now <= v_grace_end THEN
      RETURN 'grace';
    ELSE
      RETURN 'suspended';
    END IF;
  END IF;

  -- Paid plan
  IF v_sub.expires_at IS NULL THEN
    RETURN 'active';
  END IF;

  v_end := v_sub.expires_at;
  v_grace_end := v_end + make_interval(days => GREATEST(COALESCE(v_sub.grace_days, 7), 0));

  IF v_now <= v_end THEN
    IF v_end - v_now <= INTERVAL '7 days' THEN
      RETURN 'due_soon';
    END IF;
    RETURN 'active';
  ELSIF v_now <= v_grace_end THEN
    RETURN 'grace';
  ELSE
    RETURN 'suspended';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.school_has_access(p_school_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.subscription_status(p_school_id) IN ('trial', 'trial_ending', 'active', 'due_soon', 'grace');
$$;

CREATE OR REPLACE FUNCTION public.school_can_write(p_school_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.subscription_status(p_school_id) IN ('trial', 'trial_ending', 'active', 'due_soon');
$$;

REVOKE ALL ON FUNCTION public.subscription_status(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.school_has_access(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.school_can_write(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.subscription_status(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.school_has_access(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.school_can_write(UUID) TO authenticated, service_role;

-- 8. Auto-create trial row when first-run setup finishes (idempotent: never restarts trial!)
CREATE OR REPLACE FUNCTION public.ensure_trial_subscription_on_onboarding()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trial_days INTEGER := 30;
  v_inserted_id UUID;
BEGIN
  IF NEW.onboarding_completed = TRUE AND (TG_OP = 'INSERT' OR COALESCE(OLD.onboarding_completed, FALSE) = FALSE) THEN
    SELECT COALESCE(trial_days, 30) INTO v_trial_days FROM public.platform_settings WHERE id = TRUE;
    INSERT INTO public.school_subscriptions (
      school_id, plan_name, plan_status, amount_ngn,
      trial_started_at, trial_ends_at, grace_days, updated_at
    ) VALUES (
      NEW.id, 'Standard', 'trial', 0,
      NOW(), NOW() + make_interval(days => GREATEST(COALESCE(v_trial_days, 30), 1)), 7, NOW()
    )
    ON CONFLICT (school_id) DO NOTHING
    RETURNING id INTO v_inserted_id;

    IF v_inserted_id IS NOT NULL THEN
      INSERT INTO public.subscription_audit (school_id, action, note, actor, metadata)
      VALUES (
        NEW.id,
        'trial_started',
        'Automatic ' || COALESCE(v_trial_days, 30) || '-day free trial started on setup completion.',
        auth.uid(),
        jsonb_build_object('trial_days', COALESCE(v_trial_days, 30))
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_school_onboarding_subscription ON public.schools;
CREATE TRIGGER trg_school_onboarding_subscription
  AFTER INSERT OR UPDATE OF onboarding_completed ON public.schools
  FOR EACH ROW EXECUTE FUNCTION public.ensure_trial_subscription_on_onboarding();

-- 9. Safe summary RPC for AuthContext (admins get renewal contact details; teachers/parents get status only!)
CREATE OR REPLACE FUNCTION public.get_my_school_subscription(p_school_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin BOOLEAN;
  v_is_member BOOLEAN;
  v_status TEXT;
  v_sub public.school_subscriptions%ROWTYPE;
  v_settings public.platform_settings%ROWTYPE;
  v_days_left INTEGER := NULL;
  v_end TIMESTAMPTZ := NULL;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  v_is_admin := public.is_school_admin(p_school_id) OR public.is_platform_admin();
  v_is_member := v_is_admin OR public.is_school_member(p_school_id);
  IF NOT v_is_member THEN
    RETURN NULL;
  END IF;

  v_status := public.subscription_status(p_school_id);
  SELECT * INTO v_sub FROM public.school_subscriptions WHERE school_id = p_school_id;

  -- Teachers and parents receive only the access status — never billing details!
  IF NOT v_is_admin THEN
    RETURN jsonb_build_object(
      'school_id', p_school_id,
      'status', v_status,
      'has_access', v_status IN ('trial', 'trial_ending', 'active', 'due_soon', 'grace'),
      'can_write', v_status IN ('trial', 'trial_ending', 'active', 'due_soon')
    );
  END IF;

  SELECT * INTO v_settings FROM public.platform_settings WHERE id = TRUE;

  IF v_sub.id IS NOT NULL THEN
    v_end := CASE WHEN v_sub.plan_status = 'trial' THEN v_sub.trial_ends_at ELSE v_sub.expires_at END;
    IF v_end IS NOT NULL THEN
      v_days_left := CEIL(EXTRACT(EPOCH FROM (v_end - NOW())) / 86400.0)::INTEGER;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'school_id', p_school_id,
    'status', v_status,
    'has_access', v_status IN ('trial', 'trial_ending', 'active', 'due_soon', 'grace'),
    'can_write', v_status IN ('trial', 'trial_ending', 'active', 'due_soon'),
    'plan_name', COALESCE(v_sub.plan_name, 'Standard'),
    'plan_status', COALESCE(v_sub.plan_status, 'trial'),
    'amount_ngn', COALESCE(NULLIF(v_sub.amount_ngn, 0), COALESCE(v_settings.default_amount_ngn, 0)),
    'default_amount_ngn', COALESCE(v_settings.default_amount_ngn, 0),
    'trial_started_at', v_sub.trial_started_at,
    'trial_ends_at', v_sub.trial_ends_at,
    'expires_at', v_sub.expires_at,
    'grace_days', COALESCE(v_sub.grace_days, 7),
    'manual_override', v_sub.manual_override,
    'last_payment_at', v_sub.last_payment_at,
    'days_left', v_days_left,
    'has_subscription_row', v_sub.id IS NOT NULL,
    'support_whatsapp', COALESCE(v_settings.support_whatsapp, ''),
    'bank_details', COALESCE(v_settings.bank_details, ''),
    'renewal_message', COALESCE(v_settings.renewal_message, '')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_school_subscription(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_school_subscription(UUID) TO authenticated;

-- 10. Atomic payment recording helper (called by record-subscription-payment Edge Function or platform admins)
CREATE OR REPLACE FUNCTION public.record_subscription_payment_atomic(
  p_school_id UUID,
  p_amount_ngn NUMERIC,
  p_method TEXT,
  p_reference TEXT,
  p_months INTEGER DEFAULT 1,
  p_paid_on DATE DEFAULT CURRENT_DATE,
  p_notes TEXT DEFAULT NULL,
  p_actor_id UUID DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.subscription_payments%ROWTYPE;
  v_sub public.school_subscriptions%ROWTYPE;
  v_base TIMESTAMPTZ;
  v_new_expiry TIMESTAMPTZ;
  v_now TIMESTAMPTZ := NOW();
  v_clean_ref TEXT;
BEGIN
  -- Allow service_role (actor passed explicitly) or authenticated platform admins
  IF auth.uid() IS NOT NULL AND NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: platform admin permission required';
  END IF;

  IF p_amount_ngn IS NULL OR p_amount_ngn <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;
  IF p_method NOT IN ('bank_transfer', 'cash', 'flutterwave') THEN
    RAISE EXCEPTION 'Invalid payment method.';
  END IF;
  IF p_months IS NULL OR p_months < 1 OR p_months > 60 THEN
    RAISE EXCEPTION 'Subscription duration must be between 1 and 60 months.';
  END IF;
  v_clean_ref := trim(COALESCE(p_reference, ''));
  IF length(v_clean_ref) < 2 THEN
    RAISE EXCEPTION 'A unique payment reference is required.';
  END IF;

  -- Idempotency by reference (safe against double-submit!)
  SELECT * INTO v_existing FROM public.subscription_payments WHERE reference = v_clean_ref;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'duplicate', TRUE,
      'payment_id', v_existing.id,
      'school_id', v_existing.school_id,
      'extended_until', v_existing.extended_until,
      'status', public.subscription_status(v_existing.school_id)
    );
  END IF;

  -- Ensure subscription row exists
  INSERT INTO public.school_subscriptions (school_id, plan_name, plan_status, grace_days)
  VALUES (p_school_id, 'Standard', 'trial', 7)
  ON CONFLICT (school_id) DO NOTHING;

  SELECT * INTO v_sub FROM public.school_subscriptions WHERE school_id = p_school_id FOR UPDATE;

  -- Preserve remaining trial days (or existing paid expiry) when paying early!
  IF v_sub.plan_status = 'trial' THEN
    v_base := GREATEST(COALESCE(v_sub.trial_ends_at, v_now), v_now);
  ELSE
    v_base := GREATEST(COALESCE(v_sub.expires_at, v_now), v_now);
  END IF;

  v_new_expiry := v_base + make_interval(months => p_months);

  INSERT INTO public.subscription_payments (
    school_id, amount_ngn, paid_on, method, reference, months, extended_until, recorded_by, notes
  ) VALUES (
    p_school_id, p_amount_ngn, COALESCE(p_paid_on, CURRENT_DATE), p_method,
    v_clean_ref, p_months, v_new_expiry, COALESCE(p_actor_id, auth.uid()), NULLIF(trim(COALESCE(p_notes, '')), '')
  )
  RETURNING * INTO v_existing;

  UPDATE public.school_subscriptions
  SET plan_status = 'paid',
      amount_ngn = p_amount_ngn,
      expires_at = v_new_expiry,
      manual_override = NULL,
      manual_note = NULL,
      last_payment_at = v_now,
      updated_at = v_now
  WHERE school_id = p_school_id;

  INSERT INTO public.subscription_audit (school_id, action, note, actor, actor_email, metadata)
  VALUES (
    p_school_id,
    CASE WHEN v_sub.plan_status = 'trial' THEN 'payment_converted_trial' ELSE 'payment_recorded' END,
    COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), 'Payment recorded (' || p_method || ', ref ' || v_clean_ref || ') for ' || p_months || ' month(s).'),
    COALESCE(p_actor_id, auth.uid()),
    p_actor_email,
    jsonb_build_object('amount_ngn', p_amount_ngn, 'method', p_method, 'reference', v_clean_ref, 'months', p_months, 'extended_until', v_new_expiry)
  );

  RETURN jsonb_build_object(
    'duplicate', FALSE,
    'payment_id', v_existing.id,
    'school_id', p_school_id,
    'extended_until', v_new_expiry,
    'status', public.subscription_status(p_school_id)
  );
END;
$$;

-- Supabase grants EXECUTE to anon and authenticated by name, so revoking from PUBLIC alone is not enough.
REVOKE ALL ON FUNCTION public.record_subscription_payment_atomic(UUID, NUMERIC, TEXT, TEXT, INTEGER, DATE, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_subscription_payment_atomic(UUID, NUMERIC, TEXT, TEXT, INTEGER, DATE, TEXT, UUID, TEXT) TO service_role;

-- 11. Platform owner overview RPC (returns every school with computed status & days left)
CREATE OR REPLACE FUNCTION public.platform_list_schools()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(row_obj ORDER BY (row_obj->>'school_name') ASC)
    FROM (
      SELECT jsonb_build_object(
        'school_id', s.id,
        'school_name', s.name,
        'slug', s.slug,
        'domain', s.domain,
        'onboarding_completed', s.onboarding_completed,
        'created_at', s.created_at,
        'plan_name', COALESCE(sub.plan_name, 'Standard'),
        'plan_status', COALESCE(sub.plan_status, 'trial'),
        'amount_ngn', COALESCE(sub.amount_ngn, 0),
        'trial_started_at', sub.trial_started_at,
        'trial_ends_at', sub.trial_ends_at,
        'expires_at', sub.expires_at,
        'grace_days', COALESCE(sub.grace_days, 7),
        'manual_override', sub.manual_override,
        'manual_note', sub.manual_note,
        'last_payment_at', sub.last_payment_at,
        'status', public.subscription_status(s.id),
        'days_left', CASE
          WHEN sub.id IS NULL THEN NULL
          WHEN sub.plan_status = 'trial' AND sub.trial_ends_at IS NOT NULL THEN CEIL(EXTRACT(EPOCH FROM (sub.trial_ends_at - NOW())) / 86400.0)::INTEGER
          WHEN sub.plan_status = 'paid' AND sub.expires_at IS NOT NULL THEN CEIL(EXTRACT(EPOCH FROM (sub.expires_at - NOW())) / 86400.0)::INTEGER
          ELSE NULL
        END
      ) AS row_obj
      FROM public.schools s
      LEFT JOIN public.school_subscriptions sub ON sub.school_id = s.id
    ) t
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.platform_list_schools() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.platform_list_schools() TO authenticated;

-- 12. Platform admin management RPC (suspend, reactivate, extend_trial, edit_expiry, convert_to_paid)
CREATE OR REPLACE FUNCTION public.platform_manage_subscription(
  p_school_id UUID,
  p_action TEXT,
  p_note TEXT DEFAULT NULL,
  p_days INTEGER DEFAULT NULL,
  p_expires_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_sub public.school_subscriptions%ROWTYPE;
  v_actor_email TEXT;
  v_clean_note TEXT := NULLIF(trim(COALESCE(p_note, '')), '');
  v_new_trial_end TIMESTAMPTZ;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT email INTO v_actor_email FROM auth.users WHERE id = auth.uid();

  INSERT INTO public.school_subscriptions (school_id, plan_name, plan_status, grace_days)
  VALUES (p_school_id, 'Standard', 'trial', 7)
  ON CONFLICT (school_id) DO NOTHING;

  SELECT * INTO v_sub FROM public.school_subscriptions WHERE school_id = p_school_id FOR UPDATE;

  IF p_action = 'suspend' THEN
    IF v_clean_note IS NULL THEN RAISE EXCEPTION 'A note is required when suspending a school.'; END IF;
    UPDATE public.school_subscriptions
    SET manual_override = 'suspended', manual_note = v_clean_note, updated_at = NOW()
    WHERE school_id = p_school_id;
    INSERT INTO public.subscription_audit (school_id, action, note, actor, actor_email)
    VALUES (p_school_id, 'suspended', v_clean_note, auth.uid(), v_actor_email);

  ELSIF p_action = 'reactivate' THEN
    IF v_clean_note IS NULL THEN RAISE EXCEPTION 'A note is required when reactivating a school.'; END IF;
    UPDATE public.school_subscriptions
    SET manual_override = 'active', manual_note = v_clean_note, updated_at = NOW()
    WHERE school_id = p_school_id;
    INSERT INTO public.subscription_audit (school_id, action, note, actor, actor_email)
    VALUES (p_school_id, 'reactivated', v_clean_note, auth.uid(), v_actor_email);

  ELSIF p_action = 'extend_trial' THEN
    IF v_clean_note IS NULL THEN RAISE EXCEPTION 'A note is required when extending a trial.'; END IF;
    IF p_days IS NULL OR p_days < 1 OR p_days > 180 THEN RAISE EXCEPTION 'Trial extension must be between 1 and 180 days.'; END IF;
    v_new_trial_end := GREATEST(COALESCE(v_sub.trial_ends_at, NOW()), NOW()) + make_interval(days => p_days);
    UPDATE public.school_subscriptions
    SET plan_status = 'trial',
        trial_started_at = COALESCE(trial_started_at, NOW()),
        trial_ends_at = v_new_trial_end,
        manual_override = CASE WHEN manual_override = 'suspended' THEN NULL ELSE manual_override END,
        updated_at = NOW()
    WHERE school_id = p_school_id;
    INSERT INTO public.subscription_audit (school_id, action, note, actor, actor_email, metadata)
    VALUES (p_school_id, 'trial_extended', v_clean_note, auth.uid(), v_actor_email, jsonb_build_object('days', p_days, 'trial_ends_at', v_new_trial_end));

  ELSIF p_action = 'edit_expiry' THEN
    IF p_expires_at IS NULL THEN RAISE EXCEPTION 'Expiry date is required.'; END IF;
    UPDATE public.school_subscriptions
    SET expires_at = p_expires_at,
        plan_status = 'paid',
        updated_at = NOW()
    WHERE school_id = p_school_id;
    INSERT INTO public.subscription_audit (school_id, action, note, actor, actor_email, metadata)
    VALUES (p_school_id, 'expiry_edited', COALESCE(v_clean_note, 'Expiry date updated.'), auth.uid(), v_actor_email, jsonb_build_object('expires_at', p_expires_at));

  ELSIF p_action = 'convert_to_paid' THEN
    UPDATE public.school_subscriptions
    SET plan_status = 'paid',
        expires_at = COALESCE(p_expires_at, GREATEST(COALESCE(trial_ends_at, NOW()), NOW()) + INTERVAL '1 month'),
        manual_override = NULL,
        updated_at = NOW()
    WHERE school_id = p_school_id;
    INSERT INTO public.subscription_audit (school_id, action, note, actor, actor_email)
    VALUES (p_school_id, 'converted_to_paid', COALESCE(v_clean_note, 'Converted from trial to paid plan.'), auth.uid(), v_actor_email);

  ELSE
    RAISE EXCEPTION 'Unknown subscription action: %', p_action;
  END IF;

  RETURN jsonb_build_object('success', TRUE, 'status', public.subscription_status(p_school_id));
END;
$$;

REVOKE ALL ON FUNCTION public.platform_manage_subscription(UUID, TEXT, TEXT, INTEGER, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.platform_manage_subscription(UUID, TEXT, TEXT, INTEGER, TIMESTAMPTZ) TO authenticated;

-- 13. RESTRICTIVE RLS POLICIES ON ALL OPERATIONAL TABLES
--     * Grace: reads allowed (school_has_access = TRUE), writes blocked (school_can_write = FALSE)
--     * Suspended: BOTH reads and writes blocked (school_has_access = FALSE)
--     * Platform admins exempt. Public website tables (schools, school_settings) exempt.
DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY[
    'students', 'parents', 'student_guardians', 'teachers', 'classes', 'subjects',
    'teacher_assignments', 'class_enrolments', 'academic_sessions', 'terms',
    'attendance', 'assignments', 'assignment_submissions', 'examinations',
    'assessments', 'student_scores', 'report_cards', 'fee_categories',
    'student_fees', 'payments', 'announcements', 'messages', 'notifications',
    'school_events', 'lesson_notes', 'timetable_slots', 'fee_reminder_logs',
    'admission_applications'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass('public.' || v_table) IS NOT NULL THEN
      EXECUTE format('DROP POLICY IF EXISTS sub_read_gate ON public.%I', v_table);
      EXECUTE format('DROP POLICY IF EXISTS sub_insert_gate ON public.%I', v_table);
      EXECUTE format('DROP POLICY IF EXISTS sub_update_gate ON public.%I', v_table);
      EXECUTE format('DROP POLICY IF EXISTS sub_delete_gate ON public.%I', v_table);

      EXECUTE format(
        'CREATE POLICY sub_read_gate ON public.%I AS RESTRICTIVE FOR SELECT USING (public.is_platform_admin() OR public.school_has_access(school_id))',
        v_table
      );
      EXECUTE format(
        'CREATE POLICY sub_insert_gate ON public.%I AS RESTRICTIVE FOR INSERT WITH CHECK (public.is_platform_admin() OR public.school_can_write(school_id))',
        v_table
      );
      EXECUTE format(
        'CREATE POLICY sub_update_gate ON public.%I AS RESTRICTIVE FOR UPDATE USING (public.is_platform_admin() OR public.school_can_write(school_id)) WITH CHECK (public.is_platform_admin() OR public.school_can_write(school_id))',
        v_table
      );
      EXECUTE format(
        'CREATE POLICY sub_delete_gate ON public.%I AS RESTRICTIVE FOR DELETE USING (public.is_platform_admin() OR public.school_can_write(school_id))',
        v_table
      );
    END IF;
  END LOOP;
END $$;

-- 14. Scheduled Subscription Reminders (pg_cron when available, otherwise callable by cron/Edge Function)
--     Trial: day 20, day 27, end day, and suspension.
--     Paid: 7 days before expiry, on expiry, and suspension.
CREATE OR REPLACE FUNCTION public.run_subscription_reminders()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec RECORD;
  v_status TEXT;
  v_key TEXT;
  v_title TEXT;
  v_msg TEXT;
  v_days_since_start INTEGER;
  v_days_until_end INTEGER;
  v_sent INTEGER := 0;
BEGIN
  FOR v_rec IN
    SELECT s.id AS school_id, s.name AS school_name, sub.*
    FROM public.school_subscriptions sub
    JOIN public.schools s ON s.id = sub.school_id
    WHERE s.is_active = TRUE
  LOOP
    v_status := public.subscription_status(v_rec.school_id);
    v_key := NULL;
    v_title := NULL;
    v_msg := NULL;

    IF v_status = 'suspended' THEN
      v_key := 'suspended:' || COALESCE(v_rec.plan_status, 'trial') || ':' || to_char(COALESCE(v_rec.expires_at, v_rec.trial_ends_at, NOW()), 'YYYY-MM-DD');
      v_title := 'School portal paused';
      v_msg := 'Your Edubridge subscription has ended. Your school data is safe — renew to restore full access.';

    ELSIF v_rec.plan_status = 'trial' AND v_rec.trial_ends_at IS NOT NULL THEN
      v_days_until_end := CEIL(EXTRACT(EPOCH FROM (v_rec.trial_ends_at - NOW())) / 86400.0)::INTEGER;
      v_days_since_start := FLOOR(EXTRACT(EPOCH FROM (NOW() - COALESCE(v_rec.trial_started_at, NOW()))) / 86400.0)::INTEGER;

      IF v_days_until_end <= 0 THEN
        v_key := 'trial_end:' || to_char(v_rec.trial_ends_at, 'YYYY-MM-DD');
        v_title := 'Your free trial ends today';
        v_msg := 'Subscribe now to keep teachers and parents using Edubridge without interruption.';
      ELSIF v_days_until_end <= 3 OR v_days_since_start = 27 THEN
        v_key := 'trial_day27:' || to_char(v_rec.trial_ends_at, 'YYYY-MM-DD');
        v_title := '3 days left on your free trial';
        v_msg := 'Your free trial is almost over. Subscribe early so nothing is paused.';
      ELSIF v_days_since_start >= 20 AND v_days_since_start < 27 THEN
        v_key := 'trial_day20:' || to_char(v_rec.trial_ends_at, 'YYYY-MM-DD');
        v_title := '10 days left on your free trial';
        v_msg := 'We hope your school is enjoying Edubridge! Plan your subscription before your trial ends.';
      END IF;

    ELSIF v_rec.plan_status = 'paid' AND v_rec.expires_at IS NOT NULL THEN
      v_days_until_end := CEIL(EXTRACT(EPOCH FROM (v_rec.expires_at - NOW())) / 86400.0)::INTEGER;
      IF v_days_until_end <= 0 THEN
        v_key := 'paid_end:' || to_char(v_rec.expires_at, 'YYYY-MM-DD');
        v_title := 'Subscription due today';
        v_msg := 'Your Edubridge plan expires today. Renew soon to keep write access active.';
      ELSIF v_days_until_end <= 7 THEN
        v_key := 'paid_due7:' || to_char(v_rec.expires_at, 'YYYY-MM-DD');
        v_title := 'Subscription renewing soon';
        v_msg := 'Your Edubridge plan ends in ' || v_days_until_end || ' day(s). Renew early to avoid any pause.';
      END IF;
    END IF;

    IF v_key IS NOT NULL THEN
      INSERT INTO public.subscription_reminder_log (school_id, reminder_key)
      VALUES (v_rec.school_id, v_key)
      ON CONFLICT (school_id, reminder_key) DO NOTHING;

      IF FOUND THEN
        -- Inserts straight into notifications (fires existing Web Push trigger automatically).
        INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
        SELECT v_rec.school_id, sm.user_id, 'announcement', v_title, v_msg, '/'
        FROM public.school_memberships sm
        WHERE sm.school_id = v_rec.school_id
          AND sm.status = 'active'
          AND sm.role IN ('super_admin', 'school_admin');
        v_sent := v_sent + 1;
      END IF;
    END IF;
  END LOOP;

  RETURN v_sent;
END;
$$;

-- Supabase grants EXECUTE to anon and authenticated by name, so revoking from PUBLIC alone is not enough.
REVOKE ALL ON FUNCTION public.run_subscription_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_subscription_reminders() TO service_role;

-- Schedule daily check at 08:00 UTC if pg_cron is enabled on this Supabase project
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('edubridge-subscription-reminders')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'edubridge-subscription-reminders');

    PERFORM cron.schedule(
      'edubridge-subscription-reminders',
      '0 8 * * *',
      'SELECT public.run_subscription_reminders();'
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron not available (%), use the documented scheduled invocation instead.', SQLERRM;
END $$;

-- ============================================================================
-- AUTOMATIC PLATFORM OWNER BOOTSTRAP SAFETY NET
-- Idempotent & safe to re-run. Never stores passwords.
-- ============================================================================

-- Private single-row config holding the owner email (set by bootstrap-platform-owner).
-- RLS blocks every client role; only service_role can read or write it.
CREATE TABLE IF NOT EXISTS public.platform_owner_config (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id = TRUE),
  owner_email TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.platform_owner_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_owner_config FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.platform_owner_config TO service_role;

-- Private rate-limit log for bootstrap-platform-owner (stores SHA-256 hashes only, no raw IPs/emails).
CREATE TABLE IF NOT EXISTS public.platform_owner_bootstrap_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_hash TEXT NOT NULL,
  email_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_owner_bootstrap_ip_time
  ON public.platform_owner_bootstrap_attempts(ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_owner_bootstrap_email_time
  ON public.platform_owner_bootstrap_attempts(email_hash, created_at DESC);

ALTER TABLE public.platform_owner_bootstrap_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_owner_bootstrap_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.platform_owner_bootstrap_attempts TO service_role;

-- Trigger safety net: if a newly created auth.users row matches platform_owner_config.owner_email
-- (case-insensitively), grant platform_admins automatically.
CREATE OR REPLACE FUNCTION public.auto_grant_platform_owner_on_signup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_owner_email TEXT;
  v_new_email TEXT;
BEGIN
  v_new_email := lower(trim(COALESCE(NEW.email, '')));
  IF v_new_email = '' THEN
    RETURN NEW;
  END IF;

  SELECT lower(trim(owner_email))
    INTO v_owner_email
    FROM public.platform_owner_config
   WHERE id = TRUE
   LIMIT 1;

  IF v_owner_email IS NOT NULL AND v_owner_email <> '' AND v_new_email = v_owner_email THEN
    INSERT INTO public.platform_admins (user_id, email)
    VALUES (NEW.id, v_new_email)
    ON CONFLICT (email) DO UPDATE
      SET user_id = COALESCE(public.platform_admins.user_id, EXCLUDED.user_id);
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.auto_grant_platform_owner_on_signup() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_auto_grant_platform_owner ON auth.users;
CREATE TRIGGER trg_auto_grant_platform_owner
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.auto_grant_platform_owner_on_signup();

-- =============================================================================
-- 0009: Fee names, audience fee assignment, parent invitations & child link requests
-- Safe to run multiple times (idempotent).
-- =============================================================================

-- 1. Get or create a fee name inside fee_categories (admin only)
CREATE OR REPLACE FUNCTION public.get_or_create_fee_name(
  p_school_id UUID,
  p_name TEXT,
  p_default_amount NUMERIC DEFAULT 0
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_name TEXT;
  v_amount NUMERIC;
  v_id UUID;
BEGIN
  IF NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'Only school administrators can manage fee names';
  END IF;

  v_clean_name := regexp_replace(trim(COALESCE(p_name, '')), '\s+', ' ', 'g');
  IF length(v_clean_name) < 2 THEN
    RAISE EXCEPTION 'Enter what this fee is for (at least 2 characters)';
  END IF;

  v_amount := GREATEST(0, COALESCE(p_default_amount, 0));

  SELECT fc.id INTO v_id
  FROM public.fee_categories fc
  WHERE fc.school_id = p_school_id
    AND lower(trim(fc.name)) = lower(v_clean_name)
  LIMIT 1;

  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  INSERT INTO public.fee_categories (school_id, name, default_amount, is_mandatory)
  VALUES (p_school_id, v_clean_name, v_amount, TRUE)
  ON CONFLICT (school_id, name) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT fc.id INTO v_id
    FROM public.fee_categories fc
    WHERE fc.school_id = p_school_id
      AND lower(trim(fc.name)) = lower(v_clean_name)
    LIMIT 1;
  END IF;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_fee_name(UUID, TEXT, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_fee_name(UUID, TEXT, NUMERIC) TO authenticated;

-- 2. Assign a fee to an audience: all, nursery, primary, secondary (jss+sss), or class (admin only)
CREATE OR REPLACE FUNCTION public.assign_fee_to_audience(
  p_school_id UUID,
  p_audience TEXT,
  p_class_id UUID,
  p_term_id UUID,
  p_fee_category_id UUID,
  p_amount_due NUMERIC,
  p_due_date DATE DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER := 0;
  v_audience TEXT;
  v_fee_name TEXT;
BEGIN
  IF NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'Only school administrators can assign fees';
  END IF;

  v_audience := lower(trim(COALESCE(p_audience, '')));
  IF v_audience NOT IN ('all', 'nursery', 'primary', 'secondary', 'class') THEN
    RAISE EXCEPTION 'Invalid fee audience';
  END IF;

  IF p_amount_due IS NULL OR p_amount_due <= 0 THEN
    RAISE EXCEPTION 'Fee amount must be greater than zero';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.terms WHERE id = p_term_id AND school_id = p_school_id) THEN
    RAISE EXCEPTION 'Term does not belong to this school';
  END IF;

  SELECT fc.name INTO v_fee_name
  FROM public.fee_categories fc
  WHERE fc.id = p_fee_category_id AND fc.school_id = p_school_id;

  IF v_fee_name IS NULL THEN
    RAISE EXCEPTION 'Fee name does not belong to this school';
  END IF;

  IF v_audience = 'class' THEN
    IF p_class_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.classes WHERE id = p_class_id AND school_id = p_school_id) THEN
      RAISE EXCEPTION 'Select a valid class belonging to this school';
    END IF;
  END IF;

  WITH target_students AS (
    SELECT s.id AS student_id, s.current_class_id AS class_id
    FROM public.students s
    LEFT JOIN public.classes c ON c.id = s.current_class_id
    WHERE s.school_id = p_school_id
      AND s.status = 'active'
      AND (
        v_audience = 'all'
        OR (v_audience = 'nursery' AND c.level_category = 'nursery')
        OR (v_audience = 'primary' AND c.level_category = 'primary')
        OR (v_audience = 'secondary' AND c.level_category IN ('jss', 'sss'))
        OR (v_audience = 'class' AND s.current_class_id = p_class_id)
      )
  ),
  inserted_fees AS (
    INSERT INTO public.student_fees (school_id, student_id, class_id, term_id, fee_category_id, amount_due, due_date)
    SELECT p_school_id, ts.student_id, ts.class_id, p_term_id, p_fee_category_id, p_amount_due, p_due_date
    FROM target_students ts
    ON CONFLICT (student_id, term_id, fee_category_id) DO NOTHING
    RETURNING student_id
  ),
  notified AS (
    INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
    SELECT DISTINCT p_school_id, p.user_id, 'fee', 'New Fee Invoice Issued',
      'A fee invoice for ' || v_fee_name || ' (' || to_char(p_amount_due, 'FM999,999,990.00') || ') has been assigned for your child.',
      '/fees'
    FROM inserted_fees inf
    JOIN public.student_guardians sg ON sg.student_id = inf.student_id AND sg.school_id = p_school_id
    JOIN public.parents p ON p.id = sg.parent_id AND p.school_id = p_school_id
    WHERE p.user_id IS NOT NULL
  )
  SELECT COUNT(*)::INTEGER INTO v_count FROM inserted_fees;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_fee_to_audience(UUID, TEXT, UUID, UUID, UUID, NUMERIC, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_fee_to_audience(UUID, TEXT, UUID, UUID, UUID, NUMERIC, DATE) TO authenticated;

-- 3. Parent invitation links (one link works for many parents, e.g. WhatsApp group)
CREATE TABLE IF NOT EXISTS public.parent_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  max_uses INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
  use_count INTEGER NOT NULL DEFAULT 0 CHECK (use_count >= 0),
  revoked_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_parent_invitations_school_created
  ON public.parent_invitations (school_id, created_at DESC);

ALTER TABLE public.parent_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS parent_invitations_admin_all ON public.parent_invitations;
CREATE POLICY parent_invitations_admin_all ON public.parent_invitations
  FOR ALL
  USING (public.is_school_admin(school_id))
  WITH CHECK (public.is_school_admin(school_id));

DROP TRIGGER IF EXISTS trg_parent_invitations_updated_at ON public.parent_invitations;
CREATE TRIGGER trg_parent_invitations_updated_at
  BEFORE UPDATE ON public.parent_invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Parent invitation usage log (who joined via each link)
CREATE TABLE IF NOT EXISTS public.parent_invitation_uses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invitation_id UUID NOT NULL REFERENCES public.parent_invitations(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  parent_id UUID REFERENCES public.parents(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_parent_invitation_uses_invitation
  ON public.parent_invitation_uses (invitation_id, created_at DESC);

ALTER TABLE public.parent_invitation_uses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS parent_invitation_uses_admin_select ON public.parent_invitation_uses;
CREATE POLICY parent_invitation_uses_admin_select ON public.parent_invitation_uses
  FOR SELECT
  USING (public.is_school_admin(school_id));

-- 5. Parent-submitted child link requests (approved or rejected by admin)
CREATE TABLE IF NOT EXISTS public.guardian_link_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  parent_id UUID NOT NULL REFERENCES public.parents(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  admission_number TEXT NOT NULL,
  surname TEXT NOT NULL,
  relationship TEXT NOT NULL DEFAULT 'Parent',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_notes TEXT,
  decided_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.guardian_link_requests ADD COLUMN IF NOT EXISTS first_name TEXT;
ALTER TABLE public.guardian_link_requests ALTER COLUMN student_id DROP NOT NULL;
ALTER TABLE public.guardian_link_requests ADD COLUMN IF NOT EXISTS requested_class_id UUID REFERENCES public.classes(id) ON DELETE SET NULL;
ALTER TABLE public.guardian_link_requests ADD COLUMN IF NOT EXISTS requested_gender TEXT;
ALTER TABLE public.guardian_link_requests ADD COLUMN IF NOT EXISTS is_new_student BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_guardian_link_requests_school_status
  ON public.guardian_link_requests (school_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_guardian_link_requests_user
  ON public.guardian_link_requests (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_guardian_link_requests_pending_unique
  ON public.guardian_link_requests (parent_id, student_id)
  WHERE status = 'pending' AND student_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_guardian_link_requests_pending_new_unique
  ON public.guardian_link_requests (parent_id, lower(trim(COALESCE(first_name, ''))), lower(trim(surname)))
  WHERE status = 'pending' AND student_id IS NULL;

ALTER TABLE public.guardian_link_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS guardian_link_requests_select ON public.guardian_link_requests;
CREATE POLICY guardian_link_requests_select ON public.guardian_link_requests
  FOR SELECT
  USING (public.is_school_admin(school_id) OR user_id = auth.uid());

DROP POLICY IF EXISTS guardian_link_requests_admin_write ON public.guardian_link_requests;
CREATE POLICY guardian_link_requests_admin_write ON public.guardian_link_requests
  FOR UPDATE
  USING (public.is_school_admin(school_id))
  WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS guardian_link_requests_admin_delete ON public.guardian_link_requests;
CREATE POLICY guardian_link_requests_admin_delete ON public.guardian_link_requests
  FOR DELETE
  USING (public.is_school_admin(school_id));

DROP TRIGGER IF EXISTS trg_guardian_link_requests_updated_at ON public.guardian_link_requests;
CREATE TRIGGER trg_guardian_link_requests_updated_at
  BEFORE UPDATE ON public.guardian_link_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. RPC: create_parent_invitation (admin only)
CREATE OR REPLACE FUNCTION public.create_parent_invitation(
  p_school_id UUID,
  p_label TEXT,
  p_expiry_days INTEGER,
  p_max_uses INTEGER DEFAULT NULL
)
RETURNS public.parent_invitations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_label TEXT;
  v_token TEXT;
  v_row public.parent_invitations;
BEGIN
  IF NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'Only school administrators can create parent invitation links';
  END IF;

  v_label := trim(COALESCE(p_label, ''));
  IF length(v_label) < 2 OR length(v_label) > 120 THEN
    RAISE EXCEPTION 'Enter a short label (2 to 120 characters)';
  END IF;

  IF p_expiry_days NOT IN (7, 30, 90) THEN
    RAISE EXCEPTION 'Expiry must be 7, 30, or 90 days';
  END IF;

  IF p_max_uses IS NOT NULL AND p_max_uses < 1 THEN
    RAISE EXCEPTION 'Maximum number of people must be at least 1';
  END IF;

  v_token := encode(gen_random_bytes(24), 'hex');

  INSERT INTO public.parent_invitations (school_id, token, label, expires_at, max_uses, created_by)
  VALUES (p_school_id, v_token, v_label, NOW() + make_interval(days => p_expiry_days), p_max_uses, auth.uid())
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.create_parent_invitation(UUID, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_parent_invitation(UUID, TEXT, INTEGER, INTEGER) TO authenticated;

-- 7. RPC: revoke_parent_invitation (admin only)
CREATE OR REPLACE FUNCTION public.revoke_parent_invitation(
  p_school_id UUID,
  p_invitation_id UUID
)
RETURNS public.parent_invitations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.parent_invitations;
BEGIN
  IF NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'Only school administrators can revoke parent invitation links';
  END IF;

  UPDATE public.parent_invitations
  SET revoked_at = COALESCE(revoked_at, NOW())
  WHERE id = p_invitation_id
    AND school_id = p_school_id
  RETURNING * INTO v_row;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Invitation link not found';
  END IF;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_parent_invitation(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_parent_invitation(UUID, UUID) TO authenticated;

-- 8. RPC: request_child_link (active parent only)
-- Parents never type an admission number: the portal generates it, so the parent
-- identifies the child by first name + surname (+ class when two children share a name).
-- The matched student's admission number is copied onto the request for the admin to see.
DROP FUNCTION IF EXISTS public.request_child_link(UUID, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.request_child_link(UUID, TEXT, TEXT, TEXT, UUID);
DROP FUNCTION IF EXISTS public.request_child_link(UUID, TEXT, TEXT, TEXT, UUID, TEXT);
CREATE OR REPLACE FUNCTION public.request_child_link(
  p_school_id UUID,
  p_first_name TEXT,
  p_surname TEXT,
  p_relationship TEXT DEFAULT 'Parent',
  p_class_id UUID DEFAULT NULL,
  p_gender TEXT DEFAULT NULL
)
RETURNS public.guardian_link_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_profile public.profiles;
  v_parent public.parents;
  v_student public.students;
  v_first TEXT;
  v_surname TEXT;
  v_rel TEXT;
  v_gender TEXT;
  v_class_id UUID;
  v_matches INTEGER;
  v_use_middle BOOLEAN := FALSE;
  v_req public.guardian_link_requests;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.school_memberships m
    WHERE m.school_id = p_school_id
      AND m.user_id = v_uid
      AND m.role = 'parent'
      AND m.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Only active parent accounts can request to link a child';
  END IF;

  v_first := regexp_replace(trim(COALESCE(p_first_name, '')), '\s+', ' ', 'g');
  v_surname := regexp_replace(trim(COALESCE(p_surname, '')), '\s+', ' ', 'g');
  v_rel := trim(COALESCE(p_relationship, 'Parent'));
  v_gender := lower(trim(COALESCE(p_gender, '')));
  IF v_gender NOT IN ('male', 'female') THEN
    v_gender := NULL;
  END IF;
  v_class_id := p_class_id;

  IF v_class_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.classes c WHERE c.id = v_class_id AND c.school_id = p_school_id
  ) THEN
    v_class_id := NULL;
  END IF;

  IF v_first = '' OR v_surname = '' THEN
    RAISE EXCEPTION 'Enter your child''s first name and surname';
  END IF;
  IF v_rel = '' THEN
    v_rel := 'Parent';
  END IF;

  SELECT * INTO v_parent
  FROM public.parents p
  WHERE p.school_id = p_school_id AND p.user_id = v_uid
  LIMIT 1;

  -- Auto-link an unlinked parent record matching the signed-in email, or create one from profiles.
  IF v_parent.id IS NULL THEN
    SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid LIMIT 1;

    IF v_profile.email IS NOT NULL AND trim(v_profile.email) <> '' THEN
      UPDATE public.parents p
      SET user_id = v_uid,
          is_active = TRUE
      WHERE p.school_id = p_school_id
        AND p.user_id IS NULL
        AND lower(trim(p.email)) = lower(trim(v_profile.email))
      RETURNING * INTO v_parent;

      IF v_parent.id IS NULL THEN
        INSERT INTO public.parents (school_id, user_id, full_name, email, phone, is_active)
        VALUES (
          p_school_id,
          v_uid,
          COALESCE(NULLIF(trim(v_profile.full_name), ''), split_part(v_profile.email, '@', 1)),
          lower(trim(v_profile.email)),
          COALESCE(trim(v_profile.phone), ''),
          TRUE
        )
        ON CONFLICT (school_id, email) DO NOTHING
        RETURNING * INTO v_parent;

        IF v_parent.id IS NULL THEN
          SELECT * INTO v_parent
          FROM public.parents p
          WHERE p.school_id = p_school_id AND p.user_id = v_uid
          LIMIT 1;
        END IF;
      END IF;
    END IF;
  END IF;

  IF v_parent.id IS NULL THEN
    RAISE EXCEPTION 'Parent profile not found for this school. Please ask the School Office to check your email in the Parent Directory.';
  END IF;

  SELECT count(*) INTO v_matches
  FROM public.students s
  WHERE s.school_id = p_school_id
    AND s.status = 'active'
    AND lower(regexp_replace(trim(s.first_name), '\s+', ' ', 'g')) = lower(v_first)
    AND lower(regexp_replace(trim(s.last_name), '\s+', ' ', 'g')) = lower(v_surname)
    AND (v_class_id IS NULL OR s.current_class_id = v_class_id);

  IF v_matches = 0 THEN
    SELECT count(*) INTO v_matches
    FROM public.students s
    WHERE s.school_id = p_school_id
      AND s.status = 'active'
      AND s.middle_name IS NOT NULL
      AND trim(s.middle_name) <> ''
      AND lower(regexp_replace(trim(s.first_name || ' ' || s.middle_name), '\s+', ' ', 'g')) = lower(v_first)
      AND lower(regexp_replace(trim(s.last_name), '\s+', ' ', 'g')) = lower(v_surname)
      AND (v_class_id IS NULL OR s.current_class_id = v_class_id);
    IF v_matches > 0 THEN
      v_use_middle := TRUE;
    END IF;
  END IF;

  IF v_matches > 1 THEN
    RAISE EXCEPTION 'More than one student has that name. Choose your child''s class and try again.';
  END IF;

  IF v_matches = 1 THEN
    SELECT * INTO v_student
    FROM public.students s
    WHERE s.school_id = p_school_id
      AND s.status = 'active'
      AND (
        (NOT v_use_middle AND lower(regexp_replace(trim(s.first_name), '\s+', ' ', 'g')) = lower(v_first))
        OR (v_use_middle AND lower(regexp_replace(trim(s.first_name || ' ' || COALESCE(s.middle_name, '')), '\s+', ' ', 'g')) = lower(v_first))
      )
      AND lower(regexp_replace(trim(s.last_name), '\s+', ' ', 'g')) = lower(v_surname)
      AND (v_class_id IS NULL OR s.current_class_id = v_class_id)
    LIMIT 1;

    IF EXISTS (
      SELECT 1 FROM public.student_guardians sg
      WHERE sg.school_id = p_school_id
        AND sg.student_id = v_student.id
        AND sg.parent_id = v_parent.id
    ) THEN
      RAISE EXCEPTION 'This child is already linked to your account';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.guardian_link_requests r
      WHERE r.school_id = p_school_id
        AND r.parent_id = v_parent.id
        AND r.student_id = v_student.id
        AND r.status = 'pending'
    ) THEN
      RAISE EXCEPTION 'You already have a pending request for this child';
    END IF;

    INSERT INTO public.guardian_link_requests (
      school_id, parent_id, user_id, student_id, admission_number, first_name, surname,
      requested_class_id, requested_gender, is_new_student, relationship, status
    )
    VALUES (
      p_school_id, v_parent.id, v_uid, v_student.id, v_student.admission_number, v_student.first_name, v_student.last_name,
      COALESCE(v_class_id, v_student.current_class_id), COALESCE(v_gender, v_student.gender), FALSE, v_rel, 'pending'
    )
    RETURNING * INTO v_req;

    INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
    SELECT m.school_id, m.user_id, 'message',
      'New child link request',
      COALESCE(v_parent.full_name, 'A parent') || ' requested to link ' || COALESCE(v_student.first_name, '') || ' ' || COALESCE(v_student.last_name, '') || ' (' || COALESCE(v_student.admission_number, '') || ') as ' || v_rel || '.',
      '/parents'
    FROM public.school_memberships m
    WHERE m.school_id = p_school_id
      AND m.status = 'active'
      AND m.role IN ('super_admin', 'school_admin', 'sub_admin');

    RETURN v_req;
  END IF;

  -- Child is not yet in the database: create a pending request so the School Office can register & link in one step.
  IF EXISTS (
    SELECT 1 FROM public.guardian_link_requests r
    WHERE r.school_id = p_school_id
      AND r.parent_id = v_parent.id
      AND r.student_id IS NULL
      AND r.status = 'pending'
      AND lower(trim(COALESCE(r.first_name, ''))) = lower(v_first)
      AND lower(trim(r.surname)) = lower(v_surname)
  ) THEN
    RAISE EXCEPTION 'You already have a pending request for this child';
  END IF;

  INSERT INTO public.guardian_link_requests (
    school_id, parent_id, user_id, student_id, admission_number, first_name, surname,
    requested_class_id, requested_gender, is_new_student, relationship, status
  )
  VALUES (
    p_school_id, v_parent.id, v_uid, NULL, 'NEW', v_first, v_surname,
    v_class_id, v_gender, TRUE, v_rel, 'pending'
  )
  RETURNING * INTO v_req;

  INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
  SELECT m.school_id, m.user_id, 'message',
    'New child registration request',
    COALESCE(v_parent.full_name, 'A parent') || ' requested to add a new child: ' || v_first || ' ' || v_surname || ' (not yet registered) as ' || v_rel || '.',
    '/parents'
  FROM public.school_memberships m
  WHERE m.school_id = p_school_id
    AND m.status = 'active'
    AND m.role IN ('super_admin', 'school_admin', 'sub_admin');

  RETURN v_req;
END;
$$;

REVOKE ALL ON FUNCTION public.request_child_link(UUID, TEXT, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_child_link(UUID, TEXT, TEXT, TEXT, UUID, TEXT) TO authenticated;

-- 8b. RPC: update_child_link_request (parent updates their own pending request)
DROP FUNCTION IF EXISTS public.update_child_link_request(UUID, UUID, TEXT, TEXT, TEXT, UUID, TEXT);
CREATE OR REPLACE FUNCTION public.update_child_link_request(
  p_school_id UUID,
  p_request_id UUID,
  p_first_name TEXT,
  p_surname TEXT,
  p_relationship TEXT DEFAULT 'Parent',
  p_class_id UUID DEFAULT NULL,
  p_gender TEXT DEFAULT NULL
)
RETURNS public.guardian_link_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_req public.guardian_link_requests;
  v_student public.students;
  v_first TEXT;
  v_surname TEXT;
  v_rel TEXT;
  v_gender TEXT;
  v_class_id UUID;
  v_matches INTEGER;
  v_use_middle BOOLEAN := FALSE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in first';
  END IF;

  SELECT * INTO v_req
  FROM public.guardian_link_requests r
  WHERE r.id = p_request_id
    AND r.school_id = p_school_id
    AND r.user_id = v_uid
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Request not found';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending requests can be edited';
  END IF;

  v_first := regexp_replace(trim(COALESCE(p_first_name, '')), '\s+', ' ', 'g');
  v_surname := regexp_replace(trim(COALESCE(p_surname, '')), '\s+', ' ', 'g');
  v_rel := COALESCE(NULLIF(trim(COALESCE(p_relationship, '')), ''), 'Parent');
  v_gender := lower(trim(COALESCE(p_gender, '')));
  IF v_gender NOT IN ('male', 'female') THEN
    v_gender := NULL;
  END IF;
  v_class_id := p_class_id;
  IF v_class_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.classes c WHERE c.id = v_class_id AND c.school_id = p_school_id
  ) THEN
    v_class_id := NULL;
  END IF;

  IF v_first = '' OR v_surname = '' THEN
    RAISE EXCEPTION 'Enter your child''s first name and surname';
  END IF;

  SELECT count(*) INTO v_matches
  FROM public.students s
  WHERE s.school_id = p_school_id
    AND s.status = 'active'
    AND lower(regexp_replace(trim(s.first_name), '\s+', ' ', 'g')) = lower(v_first)
    AND lower(regexp_replace(trim(s.last_name), '\s+', ' ', 'g')) = lower(v_surname)
    AND (v_class_id IS NULL OR s.current_class_id = v_class_id);

  IF v_matches = 0 THEN
    SELECT count(*) INTO v_matches
    FROM public.students s
    WHERE s.school_id = p_school_id
      AND s.status = 'active'
      AND s.middle_name IS NOT NULL
      AND trim(s.middle_name) <> ''
      AND lower(regexp_replace(trim(s.first_name || ' ' || s.middle_name), '\s+', ' ', 'g')) = lower(v_first)
      AND lower(regexp_replace(trim(s.last_name), '\s+', ' ', 'g')) = lower(v_surname)
      AND (v_class_id IS NULL OR s.current_class_id = v_class_id);
    IF v_matches > 0 THEN
      v_use_middle := TRUE;
    END IF;
  END IF;

  IF v_matches > 1 THEN
    RAISE EXCEPTION 'More than one student has that name. Choose your child''s class and try again.';
  END IF;

  IF v_matches = 1 THEN
    SELECT * INTO v_student
    FROM public.students s
    WHERE s.school_id = p_school_id
      AND s.status = 'active'
      AND (
        (NOT v_use_middle AND lower(regexp_replace(trim(s.first_name), '\s+', ' ', 'g')) = lower(v_first))
        OR (v_use_middle AND lower(regexp_replace(trim(s.first_name || ' ' || COALESCE(s.middle_name, '')), '\s+', ' ', 'g')) = lower(v_first))
      )
      AND lower(regexp_replace(trim(s.last_name), '\s+', ' ', 'g')) = lower(v_surname)
      AND (v_class_id IS NULL OR s.current_class_id = v_class_id)
    LIMIT 1;

    UPDATE public.guardian_link_requests
    SET student_id = v_student.id,
        admission_number = v_student.admission_number,
        first_name = v_student.first_name,
        surname = v_student.last_name,
        relationship = v_rel,
        requested_class_id = COALESCE(v_class_id, v_student.current_class_id),
        requested_gender = COALESCE(v_gender, v_student.gender),
        is_new_student = FALSE,
        updated_at = NOW()
    WHERE id = v_req.id
    RETURNING * INTO v_req;
  ELSE
    UPDATE public.guardian_link_requests
    SET student_id = NULL,
        admission_number = 'NEW',
        first_name = v_first,
        surname = v_surname,
        relationship = v_rel,
        requested_class_id = v_class_id,
        requested_gender = v_gender,
        is_new_student = TRUE,
        updated_at = NOW()
    WHERE id = v_req.id
    RETURNING * INTO v_req;
  END IF;

  RETURN v_req;
END;
$$;

REVOKE ALL ON FUNCTION public.update_child_link_request(UUID, UUID, TEXT, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_child_link_request(UUID, UUID, TEXT, TEXT, TEXT, UUID, TEXT) TO authenticated;

-- 9. RPC: decide_child_link_request (admin only; auto-creates student if unregistered)
DROP FUNCTION IF EXISTS public.decide_child_link_request(UUID, UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.decide_child_link_request(UUID, UUID, TEXT, TEXT, UUID, TEXT);
CREATE OR REPLACE FUNCTION public.decide_child_link_request(
  p_school_id UUID,
  p_request_id UUID,
  p_decision TEXT,
  p_admin_notes TEXT DEFAULT NULL,
  p_class_id UUID DEFAULT NULL,
  p_gender TEXT DEFAULT NULL
)
RETURNS public.guardian_link_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decision TEXT;
  v_req public.guardian_link_requests;
  v_student public.students;
  v_parent public.parents;
  v_notes TEXT;
  v_gender TEXT;
  v_class_id UUID;
  v_adm_no TEXT;
  v_session_id UUID;
  v_display_name TEXT;
BEGIN
  IF NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'Only school administrators can review child link requests';
  END IF;

  v_decision := lower(trim(COALESCE(p_decision, '')));
  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be approved or rejected';
  END IF;

  SELECT * INTO v_req
  FROM public.guardian_link_requests r
  WHERE r.id = p_request_id
    AND r.school_id = p_school_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Child link request not found';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'This request has already been reviewed';
  END IF;

  v_notes := NULLIF(trim(COALESCE(p_admin_notes, '')), '');
  SELECT * INTO v_parent FROM public.parents WHERE id = v_req.parent_id;

  IF v_decision = 'approved' THEN
    IF v_req.student_id IS NULL THEN
      v_gender := lower(trim(COALESCE(p_gender, v_req.requested_gender, 'male')));
      IF v_gender NOT IN ('male', 'female') THEN
        v_gender := 'male';
      END IF;
      v_class_id := COALESCE(p_class_id, v_req.requested_class_id);
      IF v_class_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.classes c WHERE c.id = v_class_id AND c.school_id = p_school_id
      ) THEN
        v_class_id := NULL;
      END IF;

      v_adm_no := 'ADM-' || to_char(CURRENT_DATE, 'YYYY') || '-' || upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 6));

      INSERT INTO public.students (
        school_id, admission_number, first_name, last_name, gender,
        current_class_id, guardian_name, guardian_phone, guardian_email, status
      )
      VALUES (
        p_school_id,
        v_adm_no,
        COALESCE(NULLIF(trim(v_req.first_name), ''), trim(v_req.surname)),
        trim(v_req.surname),
        v_gender,
        v_class_id,
        v_parent.full_name,
        v_parent.phone,
        v_parent.email,
        'active'
      )
      RETURNING * INTO v_student;

      IF v_class_id IS NOT NULL THEN
        SELECT id INTO v_session_id
        FROM public.academic_sessions
        WHERE school_id = p_school_id AND is_current = TRUE
        LIMIT 1;

        IF v_session_id IS NOT NULL THEN
          INSERT INTO public.class_enrolments (school_id, student_id, class_id, session_id, status)
          VALUES (p_school_id, v_student.id, v_class_id, v_session_id, 'active')
          ON CONFLICT (student_id, session_id) DO NOTHING;
        END IF;
      END IF;

      UPDATE public.guardian_link_requests
      SET status = v_decision,
          student_id = v_student.id,
          admission_number = v_student.admission_number,
          requested_class_id = v_class_id,
          requested_gender = v_gender,
          admin_notes = v_notes,
          decided_by = auth.uid(),
          decided_at = NOW()
      WHERE id = v_req.id
      RETURNING * INTO v_req;
    ELSE
      UPDATE public.guardian_link_requests
      SET status = v_decision,
          admin_notes = v_notes,
          decided_by = auth.uid(),
          decided_at = NOW()
      WHERE id = v_req.id
      RETURNING * INTO v_req;

      SELECT * INTO v_student FROM public.students WHERE id = v_req.student_id;
    END IF;

    INSERT INTO public.student_guardians (school_id, student_id, parent_id, relationship, is_primary)
    VALUES (
      p_school_id,
      v_req.student_id,
      v_req.parent_id,
      v_req.relationship,
      NOT EXISTS (
        SELECT 1 FROM public.student_guardians sg
        WHERE sg.school_id = p_school_id AND sg.student_id = v_req.student_id
      )
    )
    ON CONFLICT (student_id, parent_id) DO NOTHING;

    v_display_name := COALESCE(NULLIF(trim(COALESCE(v_student.first_name, '') || ' ' || COALESCE(v_student.last_name, '')), ''), v_req.admission_number);

    INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
    VALUES (
      p_school_id,
      v_req.user_id,
      'message',
      'Child link request approved',
      'Your request to add ' || v_display_name || ' has been approved. You can now view their school updates.',
      '/overview'
    );

    INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
    SELECT m.school_id, m.user_id, 'message',
      'Child link approved',
      COALESCE(v_parent.full_name, 'Parent') || ' is now linked to ' || v_display_name || '.',
      '/parents'
    FROM public.school_memberships m
    WHERE m.school_id = p_school_id
      AND m.status = 'active'
      AND m.role IN ('super_admin', 'school_admin', 'sub_admin');
  ELSE
    UPDATE public.guardian_link_requests
    SET status = v_decision,
        admin_notes = v_notes,
        decided_by = auth.uid(),
        decided_at = NOW()
    WHERE id = v_req.id
    RETURNING * INTO v_req;

    IF v_req.student_id IS NOT NULL THEN
      SELECT * INTO v_student FROM public.students WHERE id = v_req.student_id;
    END IF;
    v_display_name := COALESCE(
      NULLIF(trim(COALESCE(v_student.first_name, v_req.first_name, '') || ' ' || COALESCE(v_student.last_name, v_req.surname, '')), ''),
      v_req.admission_number
    );

    INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
    VALUES (
      p_school_id,
      v_req.user_id,
      'message',
      'Child link request declined',
      'Your request to add ' || v_display_name || ' was declined.' || CASE WHEN v_notes IS NOT NULL THEN ' Note: ' || v_notes ELSE '' END,
      '/overview'
    );

    INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
    SELECT m.school_id, m.user_id, 'message',
      'Child link declined',
      'Request from ' || COALESCE(v_parent.full_name, 'Parent') || ' for ' || v_display_name || ' was declined.',
      '/parents'
    FROM public.school_memberships m
    WHERE m.school_id = p_school_id
      AND m.status = 'active'
      AND m.role IN ('super_admin', 'school_admin', 'sub_admin');
  END IF;

  RETURN v_req;
END;
$$;

REVOKE ALL ON FUNCTION public.decide_child_link_request(UUID, UUID, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_child_link_request(UUID, UUID, TEXT, TEXT, UUID, TEXT) TO authenticated;

-- 10. Internal atomic slot helpers used by accept-parent-invitation edge function (service_role only)
CREATE OR REPLACE FUNCTION public.claim_parent_invitation_slot(p_token TEXT)
RETURNS public.parent_invitations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.parent_invitations;
BEGIN
  UPDATE public.parent_invitations
  SET use_count = use_count + 1
  WHERE token = trim(COALESCE(p_token, ''))
    AND revoked_at IS NULL
    AND expires_at > NOW()
    AND (max_uses IS NULL OR use_count < max_uses)
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_parent_invitation_slot(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_parent_invitation_slot(TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.release_parent_invitation_slot(p_invitation_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.parent_invitations
  SET use_count = GREATEST(0, use_count - 1)
  WHERE id = p_invitation_id;
END;
$$;

REVOKE ALL ON FUNCTION public.release_parent_invitation_slot(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_parent_invitation_slot(UUID) TO service_role;

-- ============================================================================
-- UPDATE: Timetable clash guard, scoped message_contacts (incl. class teacher),
--         and class teacher report card remark RPC (safe to run twice)
-- ============================================================================

-- 1. Single canonical public.message_contacts (round 3 scoped rules: form teachers only)
CREATE OR REPLACE FUNCTION public.message_contacts(p_school_id UUID)
RETURNS TABLE (user_id UUID, full_name TEXT, email TEXT, role TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (
    SELECT sm.role
    FROM public.school_memberships sm
    WHERE sm.school_id = p_school_id AND sm.user_id = auth.uid() AND sm.status = 'active'
    LIMIT 1
  )
  SELECT sm.user_id, pr.full_name, pr.email, sm.role
  FROM me
  JOIN public.school_memberships sm
    ON sm.school_id = p_school_id AND sm.status = 'active' AND sm.user_id <> auth.uid()
  JOIN public.profiles pr ON pr.id = sm.user_id
  WHERE
    -- Admins may message any active member
    me.role IN ('super_admin', 'school_admin', 'sub_admin')
    -- Everyone may message school admins (School Office)
    OR sm.role IN ('super_admin', 'school_admin', 'sub_admin')
    -- Form teachers may message parents linked to ACTIVE students in classes where they are class_teacher_id
    OR (
      me.role = 'teacher' AND sm.role = 'parent' AND EXISTS (
        SELECT 1
        FROM public.parents pa
        JOIN public.student_guardians sg ON sg.parent_id = pa.id
        JOIN public.students s ON s.id = sg.student_id
        JOIN public.classes c ON c.id = s.current_class_id
        JOIN public.teachers t ON t.id = c.class_teacher_id
        WHERE pa.user_id = sm.user_id
          AND pa.school_id = p_school_id
          AND s.school_id = p_school_id
          AND s.status = 'active'
          AND c.school_id = p_school_id
          AND t.school_id = p_school_id
          AND t.user_id = auth.uid()
      )
    )
    -- Parents may message ONLY the form teacher (classes.class_teacher_id) of each linked ACTIVE child's current class
    OR (
      me.role = 'parent' AND sm.role = 'teacher' AND EXISTS (
        SELECT 1
        FROM public.teachers t
        JOIN public.classes c ON c.class_teacher_id = t.id
        JOIN public.students s ON s.current_class_id = c.id
        JOIN public.student_guardians sg ON sg.student_id = s.id
        JOIN public.parents pa ON pa.id = sg.parent_id
        WHERE t.user_id = sm.user_id
          AND t.school_id = p_school_id
          AND c.school_id = p_school_id
          AND s.school_id = p_school_id
          AND s.status = 'active'
          AND pa.school_id = p_school_id
          AND pa.user_id = auth.uid()
      )
    )
  ORDER BY pr.full_name, pr.email;
$$;

REVOKE ALL ON FUNCTION public.message_contacts(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.message_contacts(UUID) TO authenticated;

-- Recipient must be an allowed contact
DROP POLICY IF EXISTS messages_insert ON public.messages;
CREATE POLICY messages_insert ON public.messages FOR INSERT
  WITH CHECK (
    sender_id = auth.uid()
    AND public.is_school_member(school_id)
    AND EXISTS (SELECT 1 FROM public.message_contacts(school_id) c WHERE c.user_id = recipient_id)
  );

-- Allow reading profiles of permitted contacts, conversation peers, and (for admins) school members
CREATE OR REPLACE FUNCTION public.can_view_profile(p_profile_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_profile_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.school_memberships me
      WHERE me.user_id = auth.uid() AND me.status = 'active'
        AND (
          (me.role IN ('super_admin', 'school_admin', 'sub_admin')
            AND EXISTS (SELECT 1 FROM public.school_memberships o WHERE o.school_id = me.school_id AND o.user_id = p_profile_id))
          OR EXISTS (SELECT 1 FROM public.message_contacts(me.school_id) c WHERE c.user_id = p_profile_id)
        )
    )
    OR EXISTS (
      SELECT 1 FROM public.messages m
      WHERE (m.sender_id = p_profile_id AND m.recipient_id = auth.uid())
         OR (m.recipient_id = p_profile_id AND m.sender_id = auth.uid())
    );
$$;

REVOKE ALL ON FUNCTION public.can_view_profile(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_profile(UUID) TO authenticated;

DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT
  USING (public.can_view_profile(id));

-- 2. Allow assigned class teacher (or school admin) to save class_teacher_remark only
CREATE OR REPLACE FUNCTION public.update_class_teacher_remark(
  p_report_card_id UUID,
  p_remark TEXT
)
RETURNS public.report_cards
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rc public.report_cards;
  v_allowed BOOLEAN := FALSE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_rc
  FROM public.report_cards
  WHERE id = p_report_card_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report card not found';
  END IF;

  IF public.is_school_admin(v_rc.school_id) THEN
    v_allowed := TRUE;
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM public.classes c
      JOIN public.teachers t ON t.id = c.class_teacher_id
      WHERE c.id = v_rc.class_id
        AND c.school_id = v_rc.school_id
        AND t.user_id = auth.uid()
    ) INTO v_allowed;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Only the assigned class teacher or school administrator can update this remark';
  END IF;

  UPDATE public.report_cards
  SET class_teacher_remark = NULLIF(trim(COALESCE(p_remark, '')), ''),
      updated_at = NOW()
  WHERE id = p_report_card_id
  RETURNING * INTO v_rc;

  RETURN v_rc;
END;
$$;

REVOKE ALL ON FUNCTION public.update_class_teacher_remark(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_class_teacher_remark(UUID, TEXT) TO authenticated;

-- 3. Prevent cross-class teacher timetable clashes at the database level
CREATE OR REPLACE FUNCTION public.prevent_timetable_teacher_clash()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_new_start TEXT;
  v_new_end TEXT;
  v_clash RECORD;
BEGIN
  IF NEW.teacher_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_new_start := lpad(split_part(trim(COALESCE(NEW.start_time, '')), ':', 1), 2, '0')
    || ':' || lpad(split_part(trim(COALESCE(NEW.start_time, '')), ':', 2), 2, '0');
  v_new_end := lpad(split_part(trim(COALESCE(NEW.end_time, '')), ':', 1), 2, '0')
    || ':' || lpad(split_part(trim(COALESCE(NEW.end_time, '')), ':', 2), 2, '0');

  IF v_new_start >= v_new_end THEN
    RAISE EXCEPTION 'End time must be after start time';
  END IF;

  SELECT s.start_time, s.end_time, c.name AS class_name, c.arm AS class_arm
  INTO v_clash
  FROM public.timetable_slots s
  JOIN public.classes c ON c.id = s.class_id
  WHERE s.school_id = NEW.school_id
    AND s.teacher_id = NEW.teacher_id
    AND s.day_of_week = NEW.day_of_week
    AND s.class_id <> NEW.class_id
    AND s.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
    AND v_new_start < (
      lpad(split_part(trim(COALESCE(s.end_time, '')), ':', 1), 2, '0')
      || ':' || lpad(split_part(trim(COALESCE(s.end_time, '')), ':', 2), 2, '0')
    )
    AND (
      lpad(split_part(trim(COALESCE(s.start_time, '')), ':', 1), 2, '0')
      || ':' || lpad(split_part(trim(COALESCE(s.start_time, '')), ':', 2), 2, '0')
    ) < v_new_end
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Teacher timetable clash: already teaching % % (%–%)',
      v_clash.class_name, COALESCE(v_clash.class_arm, ''), v_clash.start_time, v_clash.end_time;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_timetable_teacher_clash ON public.timetable_slots;
CREATE TRIGGER trg_prevent_timetable_teacher_clash
  BEFORE INSERT OR UPDATE OF school_id, class_id, teacher_id, day_of_week, start_time, end_time
  ON public.timetable_slots
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_timetable_teacher_clash();

-- ============================================================================
-- UPDATE: round 3 (idempotent — safe to run twice)
-- ============================================================================

-- 1. Context labels for permitted message contacts
CREATE OR REPLACE FUNCTION public.message_contact_context(p_school_id UUID)
RETURNS TABLE (user_id UUID, context TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (
    SELECT sm.role
    FROM public.school_memberships sm
    WHERE sm.school_id = p_school_id AND sm.user_id = auth.uid() AND sm.status = 'active'
    LIMIT 1
  ),
  allowed AS (
    SELECT c.user_id, c.role
    FROM public.message_contacts(p_school_id) c
  )
  SELECT
    a.user_id,
    CASE
      WHEN a.role IN ('super_admin', 'school_admin', 'sub_admin') THEN 'School Office'
      WHEN me.role = 'parent' AND a.role = 'teacher' THEN COALESCE((
        SELECT 'Form teacher · ' || string_agg(
          DISTINCT (trim(c.name || ' ' || COALESCE(c.arm, '')) || ' (' || trim(s.first_name || ' ' || s.last_name) || ')'),
          ', '
        )
        FROM public.teachers t
        JOIN public.classes c ON c.class_teacher_id = t.id AND c.school_id = p_school_id
        JOIN public.students s ON s.current_class_id = c.id AND s.school_id = p_school_id AND s.status = 'active'
        JOIN public.student_guardians sg ON sg.student_id = s.id
        JOIN public.parents pa ON pa.id = sg.parent_id AND pa.school_id = p_school_id
        WHERE t.user_id = a.user_id
          AND t.school_id = p_school_id
          AND pa.user_id = auth.uid()
      ), 'Form teacher')
      WHEN me.role = 'teacher' AND a.role = 'parent' THEN COALESCE((
        SELECT 'Parent of ' || string_agg(
          DISTINCT (trim(s.first_name || ' ' || s.last_name) || ' · ' || trim(c.name || ' ' || COALESCE(c.arm, ''))),
          ', '
        )
        FROM public.parents pa
        JOIN public.student_guardians sg ON sg.parent_id = pa.id
        JOIN public.students s ON s.id = sg.student_id AND s.school_id = p_school_id AND s.status = 'active'
        JOIN public.classes c ON c.id = s.current_class_id AND c.school_id = p_school_id
        JOIN public.teachers t ON t.id = c.class_teacher_id AND t.school_id = p_school_id
        WHERE pa.user_id = a.user_id
          AND pa.school_id = p_school_id
          AND t.user_id = auth.uid()
      ), 'Parent')
      WHEN me.role IN ('super_admin', 'school_admin', 'sub_admin') AND a.role = 'teacher' THEN COALESCE((
        SELECT 'Form teacher · ' || string_agg(
          DISTINCT trim(c.name || ' ' || COALESCE(c.arm, '')),
          ', '
        )
        FROM public.teachers t
        JOIN public.classes c ON c.class_teacher_id = t.id AND c.school_id = p_school_id
        WHERE t.user_id = a.user_id
          AND t.school_id = p_school_id
      ), 'Teacher')
      WHEN me.role IN ('super_admin', 'school_admin', 'sub_admin') AND a.role = 'parent' THEN COALESCE((
        SELECT 'Parent of ' || string_agg(
          DISTINCT (
            trim(s.first_name || ' ' || s.last_name) ||
            CASE WHEN c.id IS NOT NULL THEN ' · ' || trim(c.name || ' ' || COALESCE(c.arm, '')) ELSE '' END
          ),
          ', '
        )
        FROM public.parents pa
        JOIN public.student_guardians sg ON sg.parent_id = pa.id
        JOIN public.students s ON s.id = sg.student_id AND s.school_id = p_school_id AND s.status = 'active'
        LEFT JOIN public.classes c ON c.id = s.current_class_id
        WHERE pa.user_id = a.user_id
          AND pa.school_id = p_school_id
      ), 'Parent')
      ELSE initcap(replace(a.role, '_', ' '))
    END AS context
  FROM me
  CROSS JOIN allowed a;
$$;

REVOKE ALL ON FUNCTION public.message_contact_context(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.message_contact_context(UUID) TO authenticated;

-- 2. Form-teacher results workflow table
CREATE TABLE IF NOT EXISTS public.class_result_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  examination_id UUID NOT NULL REFERENCES public.examinations(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'published')),
  submitted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  send_back_note TEXT,
  sent_back_at TIMESTAMPTZ,
  sent_back_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (examination_id, class_id)
);

ALTER TABLE public.class_result_submissions ADD COLUMN IF NOT EXISTS send_back_note TEXT;
ALTER TABLE public.class_result_submissions ADD COLUMN IF NOT EXISTS sent_back_at TIMESTAMPTZ;
ALTER TABLE public.class_result_submissions ADD COLUMN IF NOT EXISTS sent_back_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_class_result_submissions_school_exam
  ON public.class_result_submissions(school_id, examination_id);
CREATE INDEX IF NOT EXISTS idx_class_result_submissions_class
  ON public.class_result_submissions(class_id);

DROP TRIGGER IF EXISTS trg_class_result_submissions_updated_at ON public.class_result_submissions;
CREATE TRIGGER trg_class_result_submissions_updated_at
  BEFORE UPDATE ON public.class_result_submissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.class_result_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS class_result_submissions_admin_all ON public.class_result_submissions;
CREATE POLICY class_result_submissions_admin_all ON public.class_result_submissions FOR ALL
  USING (public.is_school_admin(school_id))
  WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS class_result_submissions_form_teacher_select ON public.class_result_submissions;
CREATE POLICY class_result_submissions_form_teacher_select ON public.class_result_submissions FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.classes c
      JOIN public.teachers t ON t.id = c.class_teacher_id
      WHERE c.id = class_result_submissions.class_id
        AND c.school_id = class_result_submissions.school_id
        AND t.user_id = auth.uid()
    )
  );

-- 3. Shared grading & ranking helper (internal only; never overwrites remarks)
CREATE OR REPLACE FUNCTION public._recompute_class_report_cards(
  p_school_id UUID,
  p_examination_id UUID,
  p_class_id UUID,
  p_publish BOOLEAN DEFAULT FALSE
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exam RECORD;
  v_settings RECORD;
  v_count INTEGER := 0;
BEGIN
  SELECT * INTO v_exam
  FROM public.examinations
  WHERE id = p_examination_id AND school_id = p_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Examination not found';
  END IF;

  SELECT * INTO v_settings
  FROM public.school_settings
  WHERE school_id = p_school_id;
  IF NOT FOUND
     OR v_settings.grading_scale IS NULL
     OR jsonb_typeof(v_settings.grading_scale) <> 'array'
     OR jsonb_array_length(v_settings.grading_scale) = 0 THEN
    RAISE EXCEPTION 'School grading scale is not configured';
  END IF;

  -- Recompute grades & remarks on scores for this class and exam
  UPDATE public.student_scores ss
  SET
    grade = COALESCE((
      SELECT elem->>'grade'
      FROM jsonb_array_elements(v_settings.grading_scale) AS elem
      WHERE ss.total_score >= (elem->>'min')::numeric
      ORDER BY (elem->>'min')::numeric DESC
      LIMIT 1
    ), 'F9'),
    remark = COALESCE((
      SELECT elem->>'remark'
      FROM jsonb_array_elements(v_settings.grading_scale) AS elem
      WHERE ss.total_score >= (elem->>'min')::numeric
      ORDER BY (elem->>'min')::numeric DESC
      LIMIT 1
    ), 'Needs Improvement'),
    is_submitted = CASE WHEN p_publish THEN TRUE ELSE ss.is_submitted END
  WHERE ss.school_id = p_school_id
    AND ss.examination_id = p_examination_id
    AND ss.class_id = p_class_id;

  -- Upsert report cards for ACTIVE students of this class; never touch remarks
  WITH student_totals AS (
    SELECT
      ss.student_id,
      ss.class_id,
      SUM(ss.total_score) AS total_obtained,
      ROUND(AVG(ss.total_score), 2) AS average_score,
      COUNT(*) OVER (PARTITION BY ss.class_id) AS class_size,
      DENSE_RANK() OVER (PARTITION BY ss.class_id ORDER BY AVG(ss.total_score) DESC) AS pos
    FROM public.student_scores ss
    JOIN public.students s
      ON s.id = ss.student_id
     AND s.school_id = p_school_id
     AND s.current_class_id = p_class_id
     AND s.status = 'active'
    WHERE ss.school_id = p_school_id
      AND ss.examination_id = p_examination_id
      AND ss.class_id = p_class_id
    GROUP BY ss.student_id, ss.class_id
  )
  INSERT INTO public.report_cards (
    school_id, examination_id, student_id, class_id, term_id,
    total_obtained, average_score, class_position, total_students_in_class,
    is_published, published_at
  )
  SELECT
    p_school_id,
    p_examination_id,
    st.student_id,
    st.class_id,
    v_exam.term_id,
    st.total_obtained,
    st.average_score,
    CASE WHEN COALESCE(v_settings.show_class_rankings, TRUE) THEN st.pos::integer ELSE NULL END,
    st.class_size::integer,
    p_publish,
    CASE WHEN p_publish THEN NOW() ELSE NULL END
  FROM student_totals st
  ON CONFLICT (examination_id, student_id) DO UPDATE
    SET class_id = EXCLUDED.class_id,
        term_id = EXCLUDED.term_id,
        total_obtained = EXCLUDED.total_obtained,
        average_score = EXCLUDED.average_score,
        class_position = EXCLUDED.class_position,
        total_students_in_class = EXCLUDED.total_students_in_class,
        is_published = CASE WHEN p_publish THEN TRUE ELSE public.report_cards.is_published END,
        published_at = CASE WHEN p_publish THEN COALESCE(public.report_cards.published_at, NOW()) ELSE public.report_cards.published_at END,
        updated_at = NOW();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public._recompute_class_report_cards(UUID, UUID, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- 4. Compile draft class results (form teacher of class, or admin only if class has NO form teacher)
CREATE OR REPLACE FUNCTION public.compile_class_results(
  p_school_id UUID,
  p_examination_id UUID,
  p_class_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_class RECORD;
  v_sub RECORD;
  v_is_form_teacher BOOLEAN := FALSE;
  v_count INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_class
  FROM public.classes
  WHERE id = p_class_id AND school_id = p_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Class not found';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.teachers t
    WHERE t.id = v_class.class_teacher_id
      AND t.school_id = p_school_id
      AND t.user_id = auth.uid()
  ) INTO v_is_form_teacher;

  IF NOT v_is_form_teacher THEN
    IF NOT (public.is_school_admin(p_school_id) AND v_class.class_teacher_id IS NULL) THEN
      RAISE EXCEPTION 'Only the form teacher for this class can compile its results (admins may only compile classes with no form teacher assigned)';
    END IF;
  END IF;

  SELECT * INTO v_sub
  FROM public.class_result_submissions
  WHERE examination_id = p_examination_id AND class_id = p_class_id;

  IF FOUND AND v_sub.status IN ('submitted', 'published') THEN
    RAISE EXCEPTION 'Class results are % and cannot be recompiled', v_sub.status;
  END IF;

  v_count := public._recompute_class_report_cards(p_school_id, p_examination_id, p_class_id, FALSE);

  INSERT INTO public.class_result_submissions (school_id, examination_id, class_id, status)
  VALUES (p_school_id, p_examination_id, p_class_id, 'draft')
  ON CONFLICT (examination_id, class_id) DO NOTHING;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.compile_class_results(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compile_class_results(UUID, UUID, UUID) TO authenticated;

-- 5. Form teacher submits compiled results to admin
CREATE OR REPLACE FUNCTION public.submit_class_results(
  p_school_id UUID,
  p_examination_id UUID,
  p_class_id UUID
)
RETURNS public.class_result_submissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_class RECORD;
  v_exam RECORD;
  v_sub public.class_result_submissions;
  v_is_form_teacher BOOLEAN := FALSE;
  v_card_count INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_class
  FROM public.classes
  WHERE id = p_class_id AND school_id = p_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Class not found';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.teachers t
    WHERE t.id = v_class.class_teacher_id
      AND t.school_id = p_school_id
      AND t.user_id = auth.uid()
  ) INTO v_is_form_teacher;

  IF NOT v_is_form_teacher THEN
    RAISE EXCEPTION 'Only the assigned form teacher can submit class results';
  END IF;

  SELECT * INTO v_exam
  FROM public.examinations
  WHERE id = p_examination_id AND school_id = p_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Examination not found';
  END IF;

  SELECT * INTO v_sub
  FROM public.class_result_submissions
  WHERE examination_id = p_examination_id AND class_id = p_class_id;

  IF FOUND AND v_sub.status IN ('submitted', 'published') THEN
    RAISE EXCEPTION 'Results for this class have already been %', v_sub.status;
  END IF;

  SELECT COUNT(*) INTO v_card_count
  FROM public.report_cards
  WHERE school_id = p_school_id
    AND examination_id = p_examination_id
    AND class_id = p_class_id;

  IF v_card_count = 0 THEN
    RAISE EXCEPTION 'Compile results first before submitting to admin';
  END IF;

  INSERT INTO public.class_result_submissions (
    school_id, examination_id, class_id, status, submitted_by, submitted_at,
    send_back_note, sent_back_at, sent_back_by
  )
  VALUES (
    p_school_id, p_examination_id, p_class_id, 'submitted', auth.uid(), NOW(),
    NULL, NULL, NULL
  )
  ON CONFLICT (examination_id, class_id) DO UPDATE
    SET status = 'submitted',
        submitted_by = auth.uid(),
        submitted_at = NOW(),
        send_back_note = NULL,
        sent_back_at = NULL,
        sent_back_by = NULL,
        updated_at = NOW()
  RETURNING * INTO v_sub;

  -- Notify active school admins
  INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
  SELECT
    p_school_id,
    sm.user_id,
    'result',
    'Class Results Submitted',
    trim(v_class.name || ' ' || COALESCE(v_class.arm, '')) || ' results for ' || v_exam.title || ' are ready for review and publishing.',
    '/academics'
  FROM public.school_memberships sm
  WHERE sm.school_id = p_school_id
    AND sm.status = 'active'
    AND sm.role IN ('super_admin', 'school_admin', 'sub_admin');

  RETURN v_sub;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_class_results(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_class_results(UUID, UUID, UUID) TO authenticated;

-- 6. Admin sends submitted results back to form teacher with a note
CREATE OR REPLACE FUNCTION public.send_back_class_results(
  p_school_id UUID,
  p_examination_id UUID,
  p_class_id UUID,
  p_note TEXT
)
RETURNS public.class_result_submissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_class RECORD;
  v_exam RECORD;
  v_sub public.class_result_submissions;
  v_teacher_user_id UUID;
  v_clean_note TEXT;
BEGIN
  IF NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'Only school administrators can send back class results';
  END IF;

  SELECT * INTO v_class
  FROM public.classes
  WHERE id = p_class_id AND school_id = p_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Class not found';
  END IF;

  SELECT * INTO v_exam
  FROM public.examinations
  WHERE id = p_examination_id AND school_id = p_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Examination not found';
  END IF;

  SELECT * INTO v_sub
  FROM public.class_result_submissions
  WHERE examination_id = p_examination_id AND class_id = p_class_id;

  IF FOUND AND v_sub.status = 'published' THEN
    RAISE EXCEPTION 'Published class results cannot be sent back';
  END IF;

  v_clean_note := NULLIF(trim(COALESCE(p_note, '')), '');

  INSERT INTO public.class_result_submissions (
    school_id, examination_id, class_id, status, send_back_note, sent_back_at, sent_back_by
  )
  VALUES (
    p_school_id, p_examination_id, p_class_id, 'draft', v_clean_note, NOW(), auth.uid()
  )
  ON CONFLICT (examination_id, class_id) DO UPDATE
    SET status = 'draft',
        send_back_note = v_clean_note,
        sent_back_at = NOW(),
        sent_back_by = auth.uid(),
        updated_at = NOW()
  RETURNING * INTO v_sub;

  SELECT t.user_id INTO v_teacher_user_id
  FROM public.teachers t
  WHERE t.id = v_class.class_teacher_id AND t.school_id = p_school_id;

  IF v_teacher_user_id IS NOT NULL THEN
    INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
    VALUES (
      p_school_id,
      v_teacher_user_id,
      'result',
      'Results Sent Back for Changes',
      trim(v_class.name || ' ' || COALESCE(v_class.arm, '')) || ' (' || v_exam.title || '): ' ||
        COALESCE(v_clean_note, 'Please review and resubmit your class results.'),
      '/class-results'
    );
  END IF;

  RETURN v_sub;
END;
$$;

REVOKE ALL ON FUNCTION public.send_back_class_results(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_back_class_results(UUID, UUID, UUID, TEXT) TO authenticated;

-- 7. Internal helper to publish one eligible class without overwriting remarks
CREATE OR REPLACE FUNCTION public._publish_single_class(
  p_school_id UUID,
  p_examination_id UUID,
  p_class_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_class RECORD;
  v_exam RECORD;
  v_settings RECORD;
  v_sub RECORD;
  v_count INTEGER := 0;
BEGIN
  SELECT * INTO v_class
  FROM public.classes
  WHERE id = p_class_id AND school_id = p_school_id;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  SELECT * INTO v_exam
  FROM public.examinations
  WHERE id = p_examination_id AND school_id = p_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Examination not found';
  END IF;

  SELECT * INTO v_settings
  FROM public.school_settings
  WHERE school_id = p_school_id;

  SELECT * INTO v_sub
  FROM public.class_result_submissions
  WHERE examination_id = p_examination_id AND class_id = p_class_id;

  -- Only publish submitted classes, or classes with no form teacher assigned
  IF v_class.class_teacher_id IS NOT NULL THEN
    IF NOT FOUND OR v_sub.status <> 'submitted' THEN
      RETURN 0;
    END IF;

    UPDATE public.student_scores
    SET is_submitted = TRUE
    WHERE school_id = p_school_id
      AND examination_id = p_examination_id
      AND class_id = p_class_id;

    UPDATE public.report_cards
    SET is_published = TRUE,
        published_at = COALESCE(published_at, NOW()),
        updated_at = NOW()
    WHERE school_id = p_school_id
      AND examination_id = p_examination_id
      AND class_id = p_class_id;

    GET DIAGNOSTICS v_count = ROW_COUNT;
  ELSE
    -- Class has no form teacher: admin compiles & publishes directly (remarks preserved)
    v_count := public._recompute_class_report_cards(p_school_id, p_examination_id, p_class_id, TRUE);
    IF v_count = 0 THEN
      RETURN 0;
    END IF;
  END IF;

  INSERT INTO public.class_result_submissions (
    school_id, examination_id, class_id, status, published_at
  )
  VALUES (
    p_school_id, p_examination_id, p_class_id, 'published', NOW()
  )
  ON CONFLICT (examination_id, class_id) DO UPDATE
    SET status = 'published',
        published_at = NOW(),
        updated_at = NOW();

  IF COALESCE(v_settings.auto_notify_results, TRUE) THEN
    INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
    SELECT DISTINCT
      p_school_id,
      p.user_id,
      'result',
      'Examination Results Published',
      v_exam.title || ' report cards for ' || trim(v_class.name || ' ' || COALESCE(v_class.arm, '')) || ' are now available to view and download.',
      '/academics'
    FROM public.report_cards rc
    JOIN public.student_guardians sg ON sg.student_id = rc.student_id
    JOIN public.parents p ON p.id = sg.parent_id
    WHERE rc.school_id = p_school_id
      AND rc.examination_id = p_examination_id
      AND rc.class_id = p_class_id
      AND rc.is_published = TRUE
      AND p.user_id IS NOT NULL;
  END IF;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public._publish_single_class(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;

-- 8. Per-class publish RPC for admin
CREATE OR REPLACE FUNCTION public.publish_class_results(
  p_school_id UUID,
  p_examination_id UUID,
  p_class_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_class RECORD;
  v_sub RECORD;
  v_count INTEGER := 0;
BEGIN
  IF NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'Only school administrators can publish class results';
  END IF;

  SELECT * INTO v_class
  FROM public.classes
  WHERE id = p_class_id AND school_id = p_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Class not found';
  END IF;

  SELECT * INTO v_sub
  FROM public.class_result_submissions
  WHERE examination_id = p_examination_id AND class_id = p_class_id;

  IF v_class.class_teacher_id IS NOT NULL AND (NOT FOUND OR v_sub.status <> 'submitted') THEN
    RAISE EXCEPTION 'Cannot publish: waiting for the form teacher to submit results for this class';
  END IF;

  v_count := public._publish_single_class(p_school_id, p_examination_id, p_class_id);

  IF v_count > 0 THEN
    UPDATE public.examinations
    SET status = 'published', results_published = TRUE
    WHERE id = p_examination_id AND school_id = p_school_id;
  END IF;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.publish_class_results(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_class_results(UUID, UUID, UUID) TO authenticated;

-- 9. Publish all submitted classes (and classes with no form teacher); keep exact 2-arg signature
CREATE OR REPLACE FUNCTION public.publish_examination_results(
  p_school_id UUID,
  p_examination_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exam RECORD;
  v_class_id UUID;
  v_class_count INTEGER := 0;
  v_total_cards INTEGER := 0;
  v_classes_published INTEGER := 0;
BEGIN
  IF NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'Only school administrators can publish examination results';
  END IF;

  SELECT * INTO v_exam
  FROM public.examinations
  WHERE id = p_examination_id AND school_id = p_school_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Examination not found';
  END IF;

  -- Eligible classes: submitted by form teacher, OR no form teacher assigned (and not yet published)
  FOR v_class_id IN
    SELECT DISTINCT c.id
    FROM public.classes c
    LEFT JOIN public.class_result_submissions sub
      ON sub.class_id = c.id AND sub.examination_id = p_examination_id
    WHERE c.school_id = p_school_id
      AND (
        sub.status = 'submitted'
        OR (
          c.class_teacher_id IS NULL
          AND COALESCE(sub.status, 'draft') <> 'published'
          AND EXISTS (
            SELECT 1
            FROM public.student_scores ss
            JOIN public.students s
              ON s.id = ss.student_id
             AND s.school_id = p_school_id
             AND s.current_class_id = c.id
             AND s.status = 'active'
            WHERE ss.school_id = p_school_id
              AND ss.examination_id = p_examination_id
              AND ss.class_id = c.id
          )
        )
      )
  LOOP
    v_class_count := public._publish_single_class(p_school_id, p_examination_id, v_class_id);
    IF v_class_count > 0 THEN
      v_total_cards := v_total_cards + v_class_count;
      v_classes_published := v_classes_published + 1;
    END IF;
  END LOOP;

  IF v_classes_published > 0 THEN
    UPDATE public.examinations
    SET status = 'published', results_published = TRUE
    WHERE id = p_examination_id AND school_id = p_school_id;
  END IF;

  RETURN v_total_cards;
END;
$$;

REVOKE ALL ON FUNCTION public.publish_examination_results(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_examination_results(UUID, UUID) TO authenticated;

-- 10. Restrict form teacher remark edits to draft (or no submission row); admin always allowed
CREATE OR REPLACE FUNCTION public.update_class_teacher_remark(
  p_report_card_id UUID,
  p_remark TEXT
)
RETURNS public.report_cards
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rc public.report_cards;
  v_is_form_teacher BOOLEAN := FALSE;
  v_sub_status TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_rc
  FROM public.report_cards
  WHERE id = p_report_card_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report card not found';
  END IF;

  IF NOT public.is_school_admin(v_rc.school_id) THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.classes c
      JOIN public.teachers t ON t.id = c.class_teacher_id
      WHERE c.id = v_rc.class_id
        AND c.school_id = v_rc.school_id
        AND t.user_id = auth.uid()
    ) INTO v_is_form_teacher;

    IF NOT v_is_form_teacher THEN
      RAISE EXCEPTION 'Only the assigned form teacher or school administrator can update this remark';
    END IF;

    SELECT status INTO v_sub_status
    FROM public.class_result_submissions
    WHERE examination_id = v_rc.examination_id AND class_id = v_rc.class_id;

    IF v_sub_status IS NOT NULL AND v_sub_status <> 'draft' THEN
      RAISE EXCEPTION 'Remarks are locked because this class result is already %', v_sub_status;
    END IF;
  END IF;

  UPDATE public.report_cards
  SET class_teacher_remark = NULLIF(trim(COALESCE(p_remark, '')), ''),
      updated_at = NOW()
  WHERE id = p_report_card_id
  RETURNING * INTO v_rc;

  RETURN v_rc;
END;
$$;

REVOKE ALL ON FUNCTION public.update_class_teacher_remark(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_class_teacher_remark(UUID, TEXT) TO authenticated;

-- ============================================================================
-- UPDATE: round 4 (onboarding) (idempotent — safe to run twice)
-- ============================================================================

-- 1. Persist admin setup guide state (confirmed_steps, skipped_steps, dismissed_at, completed_at)
--    Inherits existing school_settings RLS policies (admins write).
ALTER TABLE public.school_settings
  ADD COLUMN IF NOT EXISTS setup_progress JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 2. Track per-user, per-school guided tour status ('completed' | 'skipped')
CREATE TABLE IF NOT EXISTS public.user_tours (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  tour_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('completed', 'skipped')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, school_id, tour_key)
);

CREATE INDEX IF NOT EXISTS idx_user_tours_school_user
  ON public.user_tours(school_id, user_id);

DROP TRIGGER IF EXISTS trg_user_tours_updated_at ON public.user_tours;
CREATE TRIGGER trg_user_tours_updated_at
  BEFORE UPDATE ON public.user_tours
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.user_tours ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_tours_select_own ON public.user_tours;
CREATE POLICY user_tours_select_own ON public.user_tours FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS user_tours_insert_own ON public.user_tours;
CREATE POLICY user_tours_insert_own ON public.user_tours FOR INSERT
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS user_tours_update_own ON public.user_tours;
CREATE POLICY user_tours_update_own ON public.user_tours FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS user_tours_delete_own ON public.user_tours;
CREATE POLICY user_tours_delete_own ON public.user_tours FOR DELETE
  USING (user_id = auth.uid());

-- ============================================================================
-- UPDATE: round 5 (bank transfer proofs, excused attendance, timetable config, lesson plan drafts/AI)
-- Idempotent — safe to run twice.
-- ============================================================================

-- 1. Parent bank transfer payment proofs + private storage bucket & RLS
CREATE TABLE IF NOT EXISTS public.payment_proofs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_fee_id UUID NOT NULL REFERENCES public.student_fees(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES public.parents(id) ON DELETE SET NULL,
  submitted_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reference TEXT NOT NULL,
  amount_claimed NUMERIC(12,2) NOT NULL CHECK (amount_claimed > 0),
  amount_recorded NUMERIC(12,2),
  proof_path TEXT NOT NULL,
  proof_file_name TEXT,
  proof_mime_type TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  rejection_reason TEXT,
  payment_id UUID REFERENCES public.payments(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_proofs_school_status
  ON public.payment_proofs(school_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_proofs_fee
  ON public.payment_proofs(student_fee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_proofs_submitted_by
  ON public.payment_proofs(submitted_by);

DROP TRIGGER IF EXISTS trg_payment_proofs_updated_at ON public.payment_proofs;
CREATE TRIGGER trg_payment_proofs_updated_at
  BEFORE UPDATE ON public.payment_proofs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.payment_proofs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payment_proofs_select ON public.payment_proofs;
CREATE POLICY payment_proofs_select ON public.payment_proofs FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR submitted_by = auth.uid()
    OR public.is_parent_of_student(school_id, student_id)
  );

DROP POLICY IF EXISTS payment_proofs_insert_parent ON public.payment_proofs;
CREATE POLICY payment_proofs_insert_parent ON public.payment_proofs FOR INSERT
  WITH CHECK (
    submitted_by = auth.uid()
    AND (
      public.is_parent_of_student(school_id, student_id)
      OR public.is_school_admin(school_id)
    )
  );

DROP POLICY IF EXISTS payment_proofs_admin_update ON public.payment_proofs;
CREATE POLICY payment_proofs_admin_update ON public.payment_proofs FOR UPDATE
  USING (public.is_school_admin(school_id))
  WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS payment_proofs_admin_delete ON public.payment_proofs;
CREATE POLICY payment_proofs_admin_delete ON public.payment_proofs FOR DELETE
  USING (public.is_school_admin(school_id));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-proofs',
  'payment-proofs',
  FALSE,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
  SET public = FALSE,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS storage_payment_proofs_select ON storage.objects;
CREATE POLICY storage_payment_proofs_select ON storage.objects FOR SELECT
  USING (
    bucket_id = 'payment-proofs'
    AND (
      public.is_school_admin((string_to_array(name, '/'))[1]::uuid)
      OR (string_to_array(name, '/'))[2] = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS storage_payment_proofs_insert ON storage.objects;
CREATE POLICY storage_payment_proofs_insert ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'payment-proofs'
    AND public.is_school_member((string_to_array(name, '/'))[1]::uuid)
    AND (
      public.is_school_admin((string_to_array(name, '/'))[1]::uuid)
      OR (string_to_array(name, '/'))[2] = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS storage_payment_proofs_delete ON storage.objects;
CREATE POLICY storage_payment_proofs_delete ON storage.objects FOR DELETE
  USING (
    bucket_id = 'payment-proofs'
    AND public.is_school_admin((string_to_array(name, '/'))[1]::uuid)
  );

-- 2. Notify active school admins when a bank transfer proof arrives
CREATE OR REPLACE FUNCTION public.notify_admins_payment_proof()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_name TEXT;
BEGIN
  SELECT trim(first_name || ' ' || last_name) INTO v_student_name
  FROM public.students
  WHERE id = NEW.student_id;

  INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
  SELECT
    NEW.school_id,
    sm.user_id,
    'fee',
    'New bank transfer proof',
    COALESCE(v_student_name, 'A student') || ' — NGN ' || to_char(NEW.amount_claimed, 'FM999,999,990.00') || ' (' || NEW.reference || ') awaiting confirmation.',
    '/fees'
  FROM public.school_memberships sm
  WHERE sm.school_id = NEW.school_id
    AND sm.status = 'active'
    AND sm.role IN ('super_admin', 'school_admin', 'sub_admin')
    AND sm.user_id <> NEW.submitted_by;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_admins_payment_proof ON public.payment_proofs;
CREATE TRIGGER trg_notify_admins_payment_proof
  AFTER INSERT ON public.payment_proofs
  FOR EACH ROW EXECUTE FUNCTION public.notify_admins_payment_proof();

-- 3. Attendance: add 'excused' status and optional period_label metadata
ALTER TABLE public.attendance DROP CONSTRAINT IF EXISTS attendance_status_check;
ALTER TABLE public.attendance ADD CONSTRAINT attendance_status_check
  CHECK (status IN ('present', 'absent', 'late', 'excused'));

ALTER TABLE public.attendance
  ADD COLUMN IF NOT EXISTS period_label TEXT;

-- 4. Timetable: persisted school-wide schedule/fixed-slots config + draft/published slot status
ALTER TABLE public.school_settings
  ADD COLUMN IF NOT EXISTS timetable_config JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.timetable_slots
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published';

ALTER TABLE public.timetable_slots DROP CONSTRAINT IF EXISTS timetable_slots_status_check;
ALTER TABLE public.timetable_slots ADD CONSTRAINT timetable_slots_status_check
  CHECK (status IN ('draft', 'published'));

CREATE INDEX IF NOT EXISTS idx_timetable_slots_school_status
  ON public.timetable_slots (school_id, status);

-- 5. Lesson Plans (existing lesson_notes table): drafts, review workflow, timetable link & AI metadata
ALTER TABLE public.lesson_notes
  ADD COLUMN IF NOT EXISTS duration_minutes INTEGER NOT NULL DEFAULT 40,
  ADD COLUMN IF NOT EXISTS resources TEXT,
  ADD COLUMN IF NOT EXISTS assessment TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ai_reviewed BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS reviewer_comment TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS timetable_slot_id UUID REFERENCES public.timetable_slots(id) ON DELETE SET NULL;

ALTER TABLE public.lesson_notes DROP CONSTRAINT IF EXISTS lesson_notes_status_check;
ALTER TABLE public.lesson_notes ADD CONSTRAINT lesson_notes_status_check
  CHECK (status IN ('draft', 'submitted', 'approved'));

CREATE INDEX IF NOT EXISTS idx_lesson_notes_status
  ON public.lesson_notes(school_id, status, week_number);
CREATE INDEX IF NOT EXISTS idx_lesson_notes_timetable_slot
  ON public.lesson_notes(timetable_slot_id)
  WHERE timetable_slot_id IS NOT NULL;

-- Refine lesson_notes RLS: parents see approved plans only; form teachers can view & review plans for their form class
DROP POLICY IF EXISTS lesson_notes_select ON public.lesson_notes;
CREATE POLICY lesson_notes_select ON public.lesson_notes FOR SELECT
  USING (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
    OR EXISTS (
      SELECT 1
      FROM public.classes c
      JOIN public.teachers t ON t.id = c.class_teacher_id
      WHERE c.id = lesson_notes.class_id
        AND c.school_id = lesson_notes.school_id
        AND t.user_id = auth.uid()
    )
    OR (
      status = 'approved'
      AND EXISTS (
        SELECT 1 FROM public.students s
        WHERE s.current_class_id = lesson_notes.class_id
          AND public.is_parent_of_student(lesson_notes.school_id, s.id)
      )
    )
  );

DROP POLICY IF EXISTS lesson_notes_manage ON public.lesson_notes;
CREATE POLICY lesson_notes_manage ON public.lesson_notes FOR ALL
  USING (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
    OR EXISTS (
      SELECT 1
      FROM public.classes c
      JOIN public.teachers t ON t.id = c.class_teacher_id
      WHERE c.id = lesson_notes.class_id
        AND c.school_id = lesson_notes.school_id
        AND t.user_id = auth.uid()
    )
  )
  WITH CHECK (
    public.is_school_admin(school_id)
    OR public.is_teacher_assigned_class(school_id, class_id)
    OR EXISTS (
      SELECT 1
      FROM public.classes c
      JOIN public.teachers t ON t.id = c.class_teacher_id
      WHERE c.id = lesson_notes.class_id
        AND c.school_id = lesson_notes.school_id
        AND t.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- PART: School Subscription Payment Proofs (never gated by school_can_write /
-- school_has_access so grace and suspended schools can always submit proof)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_proofs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  submitted_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount_ngn NUMERIC(12, 2) NOT NULL CHECK (amount_ngn > 0),
  months INTEGER NOT NULL CHECK (months >= 1 AND months <= 60),
  bank_reference TEXT,
  transfer_date DATE NOT NULL DEFAULT CURRENT_DATE,
  note TEXT,
  proof_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  rejection_reason TEXT,
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- At most one pending proof per school at a time.
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscription_proofs_one_pending_per_school
  ON public.subscription_proofs (school_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_subscription_proofs_status_created
  ON public.subscription_proofs (status, created_at DESC);

ALTER TABLE public.subscription_proofs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS subscription_proofs_select ON public.subscription_proofs;
CREATE POLICY subscription_proofs_select ON public.subscription_proofs FOR SELECT
  USING (
    public.is_platform_admin()
    OR public.is_school_admin(school_id)
  );

DROP POLICY IF EXISTS subscription_proofs_insert ON public.subscription_proofs;
CREATE POLICY subscription_proofs_insert ON public.subscription_proofs FOR INSERT
  WITH CHECK (
    public.is_school_admin(school_id)
    AND status = 'pending'
    AND submitted_by = auth.uid()
  );

-- Private bucket for school subscription transfer receipts (10 MB; JPG, PNG, WebP, PDF).
-- Path format: <school_id>/<user_id>/<filename>
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'subscription-proofs',
  'subscription-proofs',
  FALSE,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
  SET public = FALSE,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS storage_subscription_proofs_select ON storage.objects;
CREATE POLICY storage_subscription_proofs_select ON storage.objects FOR SELECT
  USING (
    bucket_id = 'subscription-proofs'
    AND (
      public.is_platform_admin()
      OR CASE
        WHEN (string_to_array(name, '/'))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.is_school_admin(((string_to_array(name, '/'))[1])::uuid)
        ELSE FALSE
      END
    )
  );

DROP POLICY IF EXISTS storage_subscription_proofs_insert ON storage.objects;
CREATE POLICY storage_subscription_proofs_insert ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'subscription-proofs'
    AND CASE
      WHEN (string_to_array(name, '/'))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN public.is_school_admin(((string_to_array(name, '/'))[1])::uuid)
        AND (string_to_array(name, '/'))[2] = auth.uid()::text
      ELSE FALSE
    END
  );

DROP POLICY IF EXISTS storage_subscription_proofs_delete ON storage.objects;
CREATE POLICY storage_subscription_proofs_delete ON storage.objects FOR DELETE
  USING (
    bucket_id = 'subscription-proofs'
    AND (
      public.is_platform_admin()
      OR CASE
        WHEN (string_to_array(name, '/'))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN public.is_school_admin(((string_to_array(name, '/'))[1])::uuid)
          AND (string_to_array(name, '/'))[2] = auth.uid()::text
        ELSE FALSE
      END
    )
  );

-- Approve a pending school subscription payment proof atomically.
CREATE OR REPLACE FUNCTION public.approve_subscription_proof(
  p_proof_id UUID,
  p_months INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_proof public.subscription_proofs%ROWTYPE;
  v_months INTEGER;
  v_payment JSONB;
  v_actor_email TEXT;
  v_note TEXT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: platform admin permission required';
  END IF;

  SELECT * INTO v_proof
  FROM public.subscription_proofs
  WHERE id = p_proof_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment proof not found.';
  END IF;

  IF v_proof.status <> 'pending' THEN
    RAISE EXCEPTION 'This payment proof has already been reviewed.';
  END IF;

  v_months := COALESCE(p_months, v_proof.months);
  IF v_months < 1 OR v_months > 60 THEN
    RAISE EXCEPTION 'Subscription duration must be between 1 and 60 months.';
  END IF;

  SELECT email INTO v_actor_email FROM auth.users WHERE id = auth.uid();

  v_note := NULLIF(
    trim(
      concat_ws(
        ' · ',
        NULLIF(trim(COALESCE(v_proof.bank_reference, '')), ''),
        NULLIF(trim(COALESCE(v_proof.note, '')), '')
      )
    ),
    ''
  );

  v_payment := public.record_subscription_payment_atomic(
    p_school_id => v_proof.school_id,
    p_amount_ngn => v_proof.amount_ngn,
    p_method => 'bank_transfer',
    p_reference => 'PROOF-' || v_proof.id::text,
    p_months => v_months,
    p_paid_on => v_proof.transfer_date,
    p_notes => v_note,
    p_actor_id => auth.uid(),
    p_actor_email => v_actor_email
  );

  UPDATE public.subscription_proofs
  SET status = 'approved',
      months = v_months,
      reviewed_by = auth.uid(),
      reviewed_at = NOW()
  WHERE id = v_proof.id;

  INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
  SELECT
    v_proof.school_id,
    sm.user_id,
    'fee',
    'Subscription payment approved',
    'Your bank transfer of NGN ' || to_char(v_proof.amount_ngn, 'FM999,999,990.00') || ' for ' || v_months || ' month(s) was approved. Full portal access is active.',
    '/dashboard'
  FROM public.school_memberships sm
  WHERE sm.school_id = v_proof.school_id
    AND sm.status = 'active'
    AND sm.role IN ('super_admin', 'school_admin', 'sub_admin');

  RETURN jsonb_build_object(
    'proof_id', v_proof.id,
    'school_id', v_proof.school_id,
    'status', 'approved',
    'months', v_months,
    'payment', v_payment
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_subscription_proof(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_subscription_proof(UUID, INTEGER) TO authenticated;

-- Reject a pending school subscription payment proof with a reason.
CREATE OR REPLACE FUNCTION public.reject_subscription_proof(
  p_proof_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_proof public.subscription_proofs%ROWTYPE;
  v_reason TEXT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: platform admin permission required';
  END IF;

  v_reason := trim(COALESCE(p_reason, ''));
  IF length(v_reason) < 2 THEN
    RAISE EXCEPTION 'A rejection reason is required.';
  END IF;

  SELECT * INTO v_proof
  FROM public.subscription_proofs
  WHERE id = p_proof_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment proof not found.';
  END IF;

  IF v_proof.status <> 'pending' THEN
    RAISE EXCEPTION 'This payment proof has already been reviewed.';
  END IF;

  UPDATE public.subscription_proofs
  SET status = 'rejected',
      rejection_reason = v_reason,
      reviewed_by = auth.uid(),
      reviewed_at = NOW()
  WHERE id = v_proof.id;

  INSERT INTO public.notifications (school_id, user_id, category, title, message, link_path)
  SELECT
    v_proof.school_id,
    sm.user_id,
    'fee',
    'Subscription payment proof declined',
    'Your submitted payment proof of NGN ' || to_char(v_proof.amount_ngn, 'FM999,999,990.00') || ' was declined: ' || v_reason || '. Please review and resubmit.',
    '/dashboard'
  FROM public.school_memberships sm
  WHERE sm.school_id = v_proof.school_id
    AND sm.status = 'active'
    AND sm.role IN ('super_admin', 'school_admin', 'sub_admin');

  RETURN jsonb_build_object(
    'proof_id', v_proof.id,
    'school_id', v_proof.school_id,
    'status', 'rejected',
    'rejection_reason', v_reason
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reject_subscription_proof(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_subscription_proof(UUID, TEXT) TO authenticated;

-- =====================================================================
-- Multi-deployment isolation: each Vercel project / custom link resolves
-- strictly to its own school or starts the setup wizard (never falls back
-- to another school's domain or an unmatched explicit VITE_SCHOOL_SLUG).
-- =====================================================================

CREATE OR REPLACE FUNCTION public.resolve_school_id(
  p_slug TEXT DEFAULT NULL,
  p_hostname TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_host TEXT := NULLIF(regexp_replace(lower(trim(COALESCE(p_hostname, ''))), '\.$', ''), '');
  v_alt_host TEXT;
  v_slug TEXT := NULLIF(lower(trim(COALESCE(p_slug, ''))), '');
  v_is_ephemeral BOOLEAN;
  v_count INTEGER;
BEGIN
  IF v_host IS NOT NULL THEN
    IF v_host LIKE 'ais-pre-%' THEN
      v_alt_host := 'ais-dev-' || substring(v_host FROM 9);
    ELSIF v_host LIKE 'ais-dev-%' THEN
      v_alt_host := 'ais-pre-' || substring(v_host FROM 9);
    END IF;

    SELECT s.id INTO v_id
    FROM public.schools s
    WHERE s.domain IS NOT NULL
      AND trim(s.domain) <> ''
      AND (
        lower(trim(s.domain)) = v_host
        OR (v_alt_host IS NOT NULL AND lower(trim(s.domain)) = v_alt_host)
      )
    ORDER BY s.created_at ASC
    LIMIT 1;
    IF v_id IS NOT NULL THEN
      RETURN v_id;
    END IF;
  END IF;

  IF v_slug IS NOT NULL THEN
    SELECT s.id INTO v_id
    FROM public.schools s
    WHERE s.slug = v_slug
    ORDER BY s.created_at ASC
    LIMIT 1;
    -- Explicit slug requested: return match or NULL (never leak another school).
    RETURN v_id;
  END IF;

  v_is_ephemeral := (
    v_host IS NULL
    OR v_host IN ('localhost', '127.0.0.1')
    OR v_host LIKE '%.local'
    OR v_host LIKE 'ais-dev-%'
    OR v_host LIKE 'ais-pre-%'
  );

  -- A real custom/Vercel link must match a school's domain or slug (handled above).
  -- Never guess: an unlinked address starts school setup instead.
  IF NOT v_is_ephemeral THEN
    RETURN NULL;
  END IF;

  -- Single-school fallback for local and preview hosts only.
  SELECT COUNT(*) INTO v_count FROM public.schools;
  IF v_count = 1 THEN
    SELECT s.id INTO v_id FROM public.schools s LIMIT 1;
    RETURN v_id;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_school_id(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- Atomic school workspace registration with optional custom domain binding
DROP FUNCTION IF EXISTS public.register_school_workspace(TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.register_school_workspace(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.register_school_workspace(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.register_school_workspace(
  p_school_name TEXT,
  p_school_type TEXT DEFAULT 'combined',
  p_state TEXT DEFAULT 'Lagos',
  p_phone TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL,
  p_slug TEXT DEFAULT NULL,
  p_domain TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_auth_email TEXT;
  v_confirmed BOOLEAN;
  v_school_id UUID;
  v_session_id UUID;
  v_slug TEXT;
  v_domain TEXT;
  v_levels TEXT[];
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to register a school';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('register_school_workspace'));

  v_slug := COALESCE(
    NULLIF(lower(trim(COALESCE(p_slug, ''))), ''),
    NULLIF(trim(both '-' from lower(regexp_replace(trim(p_school_name), '[^a-zA-Z0-9]+', '-', 'g'))), '') || '-' || substr(gen_random_uuid()::text, 1, 6)
  );

  IF length(v_slug) < 3 THEN
    v_slug := 'school-' || substr(gen_random_uuid()::text, 1, 6);
  END IF;

  IF v_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' THEN
    RAISE EXCEPTION 'The school site code must be 3-40 characters: lowercase letters, numbers and hyphens only.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.schools s WHERE s.slug = v_slug) THEN
    RAISE EXCEPTION 'This school has already been created. New users must be added by the school administrator.';
  END IF;

  v_domain := NULLIF(
    regexp_replace(
      regexp_replace(lower(trim(COALESCE(p_domain, ''))), '^https?://', ''),
      '[/?#].*$',
      ''
    ),
    ''
  );
  v_domain := NULLIF(regexp_replace(COALESCE(v_domain, ''), '\.$', ''), '');

  IF v_domain IS NOT NULL THEN
    IF v_domain IN ('localhost', '127.0.0.1')
       OR v_domain LIKE '%.local'
       OR v_domain LIKE 'ais-dev-%'
       OR v_domain LIKE 'ais-pre-%' THEN
      v_domain := NULL;
    ELSIF v_domain !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$' THEN
      RAISE EXCEPTION 'Invalid domain format for this school site.';
    ELSIF EXISTS (SELECT 1 FROM public.schools s WHERE lower(trim(s.domain)) = v_domain) THEN
      RAISE EXCEPTION 'This website link is already connected to another school.';
    END IF;
  END IF;

  SELECT lower(u.email), (u.email_confirmed_at IS NOT NULL)
    INTO v_auth_email, v_confirmed
  FROM auth.users u
  WHERE u.id = v_user_id;

  IF v_auth_email IS NULL OR NOT COALESCE(v_confirmed, FALSE) THEN
    RAISE EXCEPTION 'Please confirm your email address before creating the school workspace.';
  END IF;

  v_levels := CASE COALESCE(p_school_type, 'combined')
    WHEN 'primary' THEN ARRAY['primary']::TEXT[]
    WHEN 'secondary' THEN ARRAY['jss','sss']::TEXT[]
    ELSE ARRAY['primary','jss','sss']::TEXT[]
  END;

  INSERT INTO public.schools (name, short_name, slug, domain, school_type, state, phone, address, email, levels, onboarding_completed)
  VALUES (trim(p_school_name), trim(p_school_name), v_slug, v_domain, COALESCE(p_school_type, 'combined'), COALESCE(p_state, 'Lagos'), p_phone, p_address, v_auth_email, v_levels, FALSE)
  RETURNING id INTO v_school_id;

  INSERT INTO public.school_memberships (school_id, user_id, role, status)
  VALUES (v_school_id, v_user_id, 'super_admin', 'active');

  INSERT INTO public.school_settings (school_id) VALUES (v_school_id);

  INSERT INTO public.academic_sessions (school_id, name, start_date, end_date, is_current)
  VALUES (v_school_id, to_char(CURRENT_DATE, 'YYYY') || '/' || to_char(CURRENT_DATE + INTERVAL '1 year', 'YYYY'), CURRENT_DATE, CURRENT_DATE + INTERVAL '10 months', TRUE)
  RETURNING id INTO v_session_id;

  INSERT INTO public.terms (school_id, session_id, name, term_order, start_date, end_date, is_current)
  VALUES
    (v_school_id, v_session_id, 'First Term', 1, CURRENT_DATE, CURRENT_DATE + INTERVAL '3 months', TRUE),
    (v_school_id, v_session_id, 'Second Term', 2, CURRENT_DATE + INTERVAL '4 months', CURRENT_DATE + INTERVAL '7 months', FALSE),
    (v_school_id, v_session_id, 'Third Term', 3, CURRENT_DATE + INTERVAL '8 months', CURRENT_DATE + INTERVAL '10 months', FALSE);

  IF p_school_type IN ('primary', 'combined') THEN
    INSERT INTO public.classes (school_id, name, level_category, level_order, arm)
    VALUES
      (v_school_id, 'Primary 1', 'primary', 1, 'A'),
      (v_school_id, 'Primary 2', 'primary', 2, 'A'),
      (v_school_id, 'Primary 3', 'primary', 3, 'A'),
      (v_school_id, 'Primary 4', 'primary', 4, 'A'),
      (v_school_id, 'Primary 5', 'primary', 5, 'A'),
      (v_school_id, 'Primary 6', 'primary', 6, 'A');
  END IF;

  IF p_school_type IN ('secondary', 'combined') THEN
    INSERT INTO public.classes (school_id, name, level_category, level_order, arm)
    VALUES
      (v_school_id, 'JSS 1', 'jss', 7, 'A'),
      (v_school_id, 'JSS 2', 'jss', 8, 'A'),
      (v_school_id, 'JSS 3', 'jss', 9, 'A'),
      (v_school_id, 'SSS 1', 'sss', 10, 'A'),
      (v_school_id, 'SSS 2', 'sss', 11, 'A'),
      (v_school_id, 'SSS 3', 'sss', 12, 'A');
  END IF;

  INSERT INTO public.subjects (school_id, name, code, level_category, is_core)
  VALUES
    (v_school_id, 'English Language', 'ENG', 'all', TRUE),
    (v_school_id, 'Mathematics', 'MTH', 'all', TRUE),
    (v_school_id, 'Basic Science', 'BSC', 'primary', TRUE),
    (v_school_id, 'Civic Education', 'CIV', 'all', TRUE),
    (v_school_id, 'Computer Studies', 'ICT', 'all', FALSE);

  INSERT INTO public.fee_categories (school_id, name, description, default_amount, is_mandatory)
  VALUES
    (v_school_id, 'Tuition Fee', 'Standard termly tuition fee', 65000, TRUE),
    (v_school_id, 'Development Levy', 'Campus maintenance & ICT levy', 15000, TRUE),
    (v_school_id, 'Uniform & Books', 'Termly textbooks and school kit', 22000, FALSE);

  RETURN v_school_id;
END;
$$;

REVOKE ALL ON FUNCTION public.register_school_workspace(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_school_workspace(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- Ensure schema cache picks up all newly added columns & functions immediately
NOTIFY pgrst, 'reload schema';

-- Schools can only be created at addresses listed by the platform owner.
-- The "Sync school URLs to Supabase" GitHub workflow fills this table.
CREATE TABLE IF NOT EXISTS public.allowed_school_domains (domain TEXT PRIMARY KEY);
ALTER TABLE public.allowed_school_domains ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.allowed_school_domains FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_allowed_school_domain()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_domain TEXT := lower(trim(COALESCE(NEW.domain, '')));
BEGIN
  -- SQL editor and service role have no signed-in user and are trusted.
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.domain IS NOT DISTINCT FROM OLD.domain THEN RETURN NEW; END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.allowed_school_domains a
    WHERE v_domain = a.domain
       OR (a.domain LIKE '*.%' AND v_domain ~ ('^[a-z0-9-]+' || replace(substr(a.domain, 2), '.', '\.') || '$'))
  ) THEN
    RAISE EXCEPTION 'This web address is not approved for a new school yet. Contact the platform owner.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.schools s WHERE lower(trim(s.domain)) = v_domain AND s.id <> NEW.id) THEN
    RAISE EXCEPTION 'A school already exists at this web address.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_allowed_school_domain ON public.schools;
CREATE TRIGGER trg_allowed_school_domain
  BEFORE INSERT OR UPDATE OF domain ON public.schools
  FOR EACH ROW EXECUTE FUNCTION public.enforce_allowed_school_domain();

-- Where sign-up and password emails may send someone: approved addresses and schools that already exist.
-- Answers yes or no only, so the list itself stays private.
CREATE OR REPLACE FUNCTION public.is_school_address(p_hostname TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.allowed_school_domains a
    WHERE lower(trim(p_hostname)) = a.domain
       OR (a.domain LIKE '*.%' AND lower(trim(p_hostname)) ~ ('^[a-z0-9-]+' || replace(substr(a.domain, 2), '.', '\.') || '$'))
  ) OR EXISTS (
    SELECT 1 FROM public.schools s
    WHERE trim(s.domain) <> '' AND lower(trim(s.domain)) = lower(trim(p_hostname))
  );
$$;
REVOKE ALL ON FUNCTION public.is_school_address(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_school_address(TEXT) TO anon, authenticated;

-- Subjects offered by each class (independent of which teacher takes them).
CREATE TABLE IF NOT EXISTS public.class_subjects (
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, subject_id)
);
ALTER TABLE public.class_subjects ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.class_subjects TO authenticated;
DROP POLICY IF EXISTS class_subjects_select ON public.class_subjects;
CREATE POLICY class_subjects_select ON public.class_subjects FOR SELECT
  USING (public.is_school_member(school_id));
DROP POLICY IF EXISTS class_subjects_manage ON public.class_subjects;
CREATE POLICY class_subjects_manage ON public.class_subjects FOR ALL
  USING (public.is_school_admin(school_id))
  WITH CHECK (
    public.is_school_admin(school_id)
    AND EXISTS (SELECT 1 FROM public.classes c WHERE c.id = class_id AND c.school_id = class_subjects.school_id)
    AND EXISTS (SELECT 1 FROM public.subjects s WHERE s.id = subject_id AND s.school_id = class_subjects.school_id)
  );
NOTIFY pgrst, 'reload schema';

-- Per-school usage for the platform owner dashboard.
CREATE OR REPLACE FUNCTION public.platform_school_usage()
RETURNS TABLE (school_id UUID, students BIGINT, teachers BIGINT, parents BIGINT, last_active TIMESTAMPTZ, paid_total NUMERIC)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  RETURN QUERY
  SELECT s.id,
    (SELECT COUNT(*) FROM public.students x WHERE x.school_id = s.id AND x.status = 'active'),
    (SELECT COUNT(*) FROM public.teachers x WHERE x.school_id = s.id AND x.is_active),
    (SELECT COUNT(*) FROM public.parents x WHERE x.school_id = s.id AND x.user_id IS NOT NULL),
    (SELECT MAX(u.last_sign_in_at) FROM public.school_memberships m JOIN auth.users u ON u.id = m.user_id WHERE m.school_id = s.id),
    (SELECT COALESCE(SUM(p.amount_ngn), 0) FROM public.subscription_payments p WHERE p.school_id = s.id)
  FROM public.schools s;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_school_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_school_usage() TO authenticated;
NOTIFY pgrst, 'reload schema';

-- Fees assigned to a group also apply to children who join that group later.
CREATE TABLE IF NOT EXISTS public.fee_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  term_id UUID NOT NULL REFERENCES public.terms(id) ON DELETE CASCADE,
  fee_category_id UUID NOT NULL REFERENCES public.fee_categories(id) ON DELETE CASCADE,
  audience TEXT NOT NULL CHECK (audience IN ('all', 'nursery', 'primary', 'secondary', 'class')),
  class_id UUID REFERENCES public.classes(id) ON DELETE CASCADE,
  amount_due NUMERIC(12,2) NOT NULL CHECK (amount_due > 0),
  due_date DATE
);
CREATE UNIQUE INDEX IF NOT EXISTS fee_rules_unique
  ON public.fee_rules (school_id, term_id, fee_category_id, audience, class_id) NULLS NOT DISTINCT;
ALTER TABLE public.fee_rules ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fee_rules TO authenticated;
DROP POLICY IF EXISTS fee_rules_admin ON public.fee_rules;
CREATE POLICY fee_rules_admin ON public.fee_rules FOR ALL
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));

CREATE OR REPLACE FUNCTION public.apply_fee_rules_to_student()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'active' THEN
    INSERT INTO public.student_fees (school_id, student_id, class_id, term_id, fee_category_id, amount_due, due_date)
    SELECT NEW.school_id, NEW.id, NEW.current_class_id, r.term_id, r.fee_category_id, r.amount_due, r.due_date
    FROM public.fee_rules r
    JOIN public.terms t ON t.id = r.term_id AND t.school_id = NEW.school_id AND t.is_current
    LEFT JOIN public.classes c ON c.id = NEW.current_class_id
    WHERE r.school_id = NEW.school_id
      AND (r.audience = 'all'
        OR (r.audience = 'class' AND r.class_id = NEW.current_class_id)
        OR r.audience = c.level_category
        OR (r.audience = 'secondary' AND c.level_category IN ('jss', 'sss')))
    ON CONFLICT (student_id, term_id, fee_category_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_apply_fee_rules ON public.students;
CREATE TRIGGER trg_apply_fee_rules
  AFTER INSERT OR UPDATE OF current_class_id, status ON public.students
  FOR EACH ROW EXECUTE FUNCTION public.apply_fee_rules_to_student();
NOTIFY pgrst, 'reload schema';

-- Every student inherits the current term's fees: new, approved, linked or already enrolled.
ALTER TABLE public.fee_rules ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;

CREATE OR REPLACE FUNCTION public.apply_fee_rules(p_student UUID)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.student_fees (school_id, student_id, class_id, term_id, fee_category_id, amount_due, due_date)
  SELECT s.school_id, s.id, s.current_class_id, r.term_id, r.fee_category_id, r.amount_due, r.due_date
  FROM public.students s
  JOIN public.fee_rules r ON r.school_id = s.school_id AND r.active
  JOIN public.terms t ON t.id = r.term_id AND t.school_id = s.school_id AND t.is_current
  LEFT JOIN public.classes c ON c.id = s.current_class_id
  WHERE s.id = p_student AND s.status = 'active'
    AND (r.audience = 'all'
      OR (r.audience = 'class' AND r.class_id = s.current_class_id)
      OR r.audience = c.level_category
      OR (r.audience = 'secondary' AND c.level_category IN ('jss', 'sss')))
  -- A class-specific amount wins over a general one.
  ORDER BY CASE r.audience WHEN 'class' THEN 0 WHEN 'all' THEN 2 ELSE 1 END
  ON CONFLICT (student_id, term_id, fee_category_id) DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.apply_fee_rules(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.apply_fee_rules_to_student()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.apply_fee_rules(NEW.id);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_fee_rules_to_guardian_link()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.apply_fee_rules(NEW.student_id);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_apply_fee_rules_on_link ON public.student_guardians;
CREATE TRIGGER trg_apply_fee_rules_on_link
  AFTER INSERT ON public.student_guardians
  FOR EACH ROW EXECUTE FUNCTION public.apply_fee_rules_to_guardian_link();

-- Fees assigned before fee rules existed: remember them per class, using the usual amount.
INSERT INTO public.fee_rules (school_id, term_id, fee_category_id, audience, class_id, amount_due, due_date)
SELECT f.school_id, f.term_id, f.fee_category_id, 'class', f.class_id,
  mode() WITHIN GROUP (ORDER BY f.amount_due), MAX(f.due_date)
FROM public.student_fees f
JOIN public.terms t ON t.id = f.term_id AND t.is_current
WHERE f.class_id IS NOT NULL AND f.amount_due > 0
  AND NOT EXISTS (
    SELECT 1 FROM public.fee_rules r WHERE r.term_id = f.term_id AND r.fee_category_id = f.fee_category_id
  )
GROUP BY f.school_id, f.term_id, f.fee_category_id, f.class_id
ON CONFLICT DO NOTHING;

-- Give children already enrolled any invoice they are missing.
SELECT public.apply_fee_rules(id) FROM public.students WHERE status = 'active';
NOTIFY pgrst, 'reload schema';

-- One bank transfer for several fees: approve every invoice on the same proof together.
CREATE OR REPLACE FUNCTION public.approve_proof_batch(p_school_id UUID, p_proof_path TEXT)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_proof RECORD;
  v_payment UUID;
  v_count INTEGER := 0;
BEGIN
  IF NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'Only school administrators can approve payments';
  END IF;
  FOR v_proof IN
    SELECT * FROM public.payment_proofs
    WHERE school_id = p_school_id AND proof_path = p_proof_path AND status = 'pending'
    ORDER BY id FOR UPDATE
  LOOP
    v_count := v_count + 1;
    v_payment := public.record_manual_payment(
      p_school_id, v_proof.student_fee_id, v_proof.amount_claimed, 'bank_transfer',
      v_proof.reference || '-' || v_count, NULL, 'Bank transfer proof verified (paid together)');
    UPDATE public.payment_proofs
    SET status = 'approved', amount_recorded = v_proof.amount_claimed, payment_id = v_payment,
        reviewed_by = auth.uid(), reviewed_at = NOW()
    WHERE id = v_proof.id;
  END LOOP;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.approve_proof_batch(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_proof_batch(UUID, TEXT) TO authenticated;

-- Changing the current term, or starting a session, happens in one step so a dropped
-- connection can never leave a school with no current term, or with two.
-- These run as the caller, so the existing admin-only policies on both tables still apply.
CREATE OR REPLACE FUNCTION public.set_current_term(p_term_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_term public.terms%ROWTYPE;
BEGIN
  SELECT * INTO v_term FROM public.terms WHERE id = p_term_id;
  IF NOT FOUND OR NOT public.is_school_admin(v_term.school_id) THEN
    RAISE EXCEPTION 'Only school administrators can change the current term';
  END IF;
  UPDATE public.academic_sessions SET is_current = (id = v_term.session_id)
  WHERE school_id = v_term.school_id AND is_current IS DISTINCT FROM (id = v_term.session_id);
  UPDATE public.terms SET is_current = (id = v_term.id)
  WHERE school_id = v_term.school_id AND is_current IS DISTINCT FROM (id = v_term.id);
  IF NOT EXISTS (SELECT 1 FROM public.terms WHERE id = v_term.id AND is_current) THEN
    RAISE EXCEPTION 'The current term could not be changed';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.set_current_term(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_current_term(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_academic_session(
  p_school_id UUID, p_name TEXT, p_start_date DATE, p_end_date DATE
)
RETURNS UUID LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_session UUID;
  v_first_term UUID;
BEGIN
  IF NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'Only school administrators can create a session';
  END IF;
  INSERT INTO public.academic_sessions (school_id, name, start_date, end_date)
  VALUES (p_school_id, trim(p_name), p_start_date, p_end_date)
  RETURNING id INTO v_session;
  INSERT INTO public.terms (school_id, session_id, name, term_order, start_date, end_date)
  VALUES
    (p_school_id, v_session, 'First Term', 1, p_start_date, p_end_date),
    (p_school_id, v_session, 'Second Term', 2, p_start_date, p_end_date),
    (p_school_id, v_session, 'Third Term', 3, p_start_date, p_end_date);
  SELECT id INTO v_first_term FROM public.terms WHERE session_id = v_session AND term_order = 1;
  PERFORM public.set_current_term(v_first_term);
  RETURN v_session;
END;
$$;
REVOKE ALL ON FUNCTION public.create_academic_session(UUID, TEXT, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_academic_session(UUID, TEXT, DATE, DATE) TO authenticated;
NOTIFY pgrst, 'reload schema';
