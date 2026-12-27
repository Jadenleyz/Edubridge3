-- ============================================================================
-- LARGE DEMO DATA for sales demos.
-- Run in the Supabase SQL editor of a DEMO project only (never a client's live project).
--
-- Prerequisite: 0001_complete_setup.sql applied. Nothing else is needed: if no school exists yet, this
-- file creates "Demo School" and a demo admin login. If you already created a school in the app, the
-- demo admin is added to it. Paste this whole file into the SQL editor and run it.
--
-- Safe to re-run: it first removes the previous DEMO data (DEMO/ students, DEMO-T teachers,
-- *@demo.test (or old *@demo.school) parents, demo exams and applications) and rebuilds it with dates relative to TODAY,
-- so charts always show the last few months. Real records you created yourself are not touched.
--
-- Creates (about 240 students, ~1,000 invoices, ~1,500 payments, ~9,000 attendance rows):
--   * Extra subjects, extra class arms, extra fee categories, school bank details
--   * 14 teachers with logins, subject/class assignments and class teachers
--   * 240 students (admitted over the past 6+ months) with parents, siblings, guardians
--   * Termly fees in 4-6 categories; paid / part-paid / unpaid; installments across months;
--     a few payments awaiting verification
--   * 45 days of weekday attendance
--   * A published First Term exam (scores, report cards, positions), a draft exam being graded,
--     and an upcoming exam
--   * Assignments with submissions and grades, lesson notes
--   * Announcements, calendar events, notifications, message threads, admission applications
--
-- Demo logins (password for all: demo1234):
--   admin@demo.test                   (school administrator: full access)
--   teacher1@demo.test ... teacher14@demo.test   (teacher1 teaches several classes)
--   parent1@demo.test ... parentN@demo.test   (parent1 has two children)
-- ============================================================================

-- One-off idempotent rename for already-seeded demo rows
DO $$
BEGIN
  IF to_regclass('public.assignments') IS NOT NULL THEN
    UPDATE public.assignments
    SET title = replace(title, 'Class project', 'Class homework'),
        instructions = 'Complete the exercises on the topic taught this week and submit before the deadline.'
    WHERE title LIKE 'Class project%';
  END IF;
END $$;

-- Helper: creates a confirmed email/password login and returns its id (NULL if this Supabase version rejects it)
CREATE OR REPLACE FUNCTION pg_temp.demo_user(p_email TEXT, p_name TEXT, p_phone TEXT)
RETURNS UUID
LANGUAGE plpgsql
AS $$
DECLARE
  v_id UUID;
  v_col TEXT;
BEGIN
  SELECT id INTO v_id FROM auth.users WHERE lower(email) = lower(p_email);

  IF v_id IS NULL THEN
    v_id := gen_random_uuid();
    INSERT INTO auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) VALUES (
      '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email,
      crypt('demo1234', gen_salt('bf')), NOW(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', p_name, 'phone', p_phone),
      NOW(), NOW()
    );
    INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    VALUES (gen_random_uuid(), v_id, jsonb_build_object('sub', v_id::text, 'email', p_email), 'email', v_id::text, NOW(), NOW(), NOW());
  END IF;

  -- Supabase Auth fails to sign in ("Database error querying schema") when these token columns are NULL
  -- instead of an empty string. Fix them for new users and for demo users created by an earlier run.
  FOREACH v_col IN ARRAY ARRAY['confirmation_token', 'recovery_token', 'email_change_token_new', 'email_change',
                               'email_change_token_current', 'phone_change', 'phone_change_token', 'reauthentication_token'] LOOP
    BEGIN
      EXECUTE format('UPDATE auth.users SET %I = '''' WHERE id = $1 AND %I IS NULL', v_col, v_col) USING v_id;
    EXCEPTION WHEN undefined_column THEN
      NULL;
    END;
  END LOOP;

  RETURN v_id;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Could not create demo login % (%). The record is created without a login.', p_email, SQLERRM;
  RETURN NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- PART 0: demo admin login, and the demo school itself when none exists yet
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_admin UUID;
  v_school UUID;
BEGIN
  v_admin := pg_temp.demo_user('admin@demo.test', 'Demo Admin', '08030000000');
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'Could not create the demo admin login. Check the notice above for the reason.';
  END IF;

  SELECT id INTO v_school FROM public.schools ORDER BY created_at LIMIT 1;

  IF v_school IS NULL THEN
    -- Fresh project: create "Demo School" with the demo admin as its Ultimate Admin
    INSERT INTO public.bootstrap_admin_emails (email) VALUES ('admin@demo.test') ON CONFLICT DO NOTHING;
    PERFORM set_config('request.jwt.claim.sub', v_admin::text, TRUE);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, TRUE);
    PERFORM public.register_school_workspace('Demo School', 'combined', 'Bayelsa', '08030000000', 'Yenagoa, Bayelsa');
  ELSE
    -- A school already exists (for example one you created in the app): add the demo admin to it
    INSERT INTO public.school_memberships (school_id, user_id, role, status)
    VALUES (v_school, v_admin, 'school_admin', 'active')
    ON CONFLICT (school_id, user_id) DO NOTHING;
  END IF;

  -- Ensure the demo school always has an active paid subscription.
  SELECT id INTO v_school FROM public.schools ORDER BY created_at LIMIT 1;
  IF v_school IS NOT NULL AND to_regclass('public.school_subscriptions') IS NOT NULL THEN
    INSERT INTO public.school_subscriptions (
      school_id, plan_name, plan_status, amount_ngn,
      trial_started_at, trial_ends_at, expires_at, grace_days,
      manual_override, manual_note, last_payment_at, updated_at
    ) VALUES (
      v_school, 'Demo Active', 'paid', 0,
      NOW() - INTERVAL '30 days', NOW(), NOW() + INTERVAL '365 days', 7,
      NULL, 'Demo school active subscription', NOW(), NOW()
    )
    ON CONFLICT (school_id) DO UPDATE SET
      plan_status = 'paid',
      expires_at = GREATEST(COALESCE(public.school_subscriptions.expires_at, NOW()), NOW() + INTERVAL '365 days'),
      manual_override = NULL,
      updated_at = NOW();
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- PART 1: reset previous demo data + reference data (subjects, class arms, fee categories)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_school UUID;
BEGIN
  SELECT id INTO v_school FROM public.schools ORDER BY created_at LIMIT 1;
  IF v_school IS NULL THEN RAISE EXCEPTION 'Create the school workspace in the app first.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.classes WHERE school_id = v_school) THEN
    RAISE EXCEPTION 'The school has no classes yet. Add classes in the app first.';
  END IF;

  -- Remove earlier demo data (cascades to fees, payments, attendance, scores, assignments, lesson notes ...)
  DELETE FROM public.examinations WHERE school_id = v_school AND title IN ('First Term Examination', 'Second Continuous Assessment', 'Third Term Examination');
  DELETE FROM public.students WHERE school_id = v_school AND admission_number LIKE 'DEMO/%';
  DELETE FROM public.teachers WHERE school_id = v_school AND staff_number LIKE 'DEMO-T%';
  DELETE FROM public.parents WHERE school_id = v_school AND (email LIKE '%@demo.test' OR email LIKE '%@demo.school');
  IF to_regclass('public.admission_applications') IS NOT NULL THEN
    DELETE FROM public.admission_applications WHERE school_id = v_school AND reference_code LIKE 'DEMO-%';
  END IF;
  DELETE FROM public.notifications WHERE school_id = v_school AND metadata->>'demo' = 'true';

  -- Extra subjects (only added when missing)
  INSERT INTO public.subjects (school_id, name, code, level_category, is_core) VALUES
    (v_school, 'Basic Science & Technology', 'BST', 'jss', TRUE),
    (v_school, 'Social Studies', 'SOS', 'all', TRUE),
    (v_school, 'Christian Religious Studies', 'CRS', 'all', TRUE),
    (v_school, 'Cultural & Creative Arts', 'CCA', 'primary', FALSE),
    (v_school, 'Physical & Health Education', 'PHE', 'all', FALSE),
    (v_school, 'Agricultural Science', 'AGR', 'jss', FALSE),
    (v_school, 'Biology', 'BIO', 'sss', TRUE),
    (v_school, 'Chemistry', 'CHM', 'sss', TRUE),
    (v_school, 'Physics', 'PHY', 'sss', TRUE),
    (v_school, 'Economics', 'ECO', 'sss', TRUE),
    (v_school, 'Government', 'GOV', 'sss', FALSE),
    (v_school, 'Literature in English', 'LIT', 'sss', FALSE)
  ON CONFLICT (school_id, code) DO NOTHING;

  -- Second arm (B) for the busiest entry classes
  INSERT INTO public.classes (school_id, name, level_category, level_order, arm, capacity)
  SELECT school_id, name, level_category, level_order, 'B', capacity
  FROM public.classes
  WHERE school_id = v_school AND arm = 'A' AND level_order IN (1, 2, 7, 10)
  ON CONFLICT (school_id, name, arm) DO NOTHING;

  -- Extra fee categories
  INSERT INTO public.fee_categories (school_id, name, description, default_amount, is_mandatory) VALUES
    (v_school, 'PTA Levy', 'Parent-Teacher Association termly levy', 5000, TRUE),
    (v_school, 'School Transport', 'Termly school bus service', 18000, FALSE),
    (v_school, 'Excursion', 'Educational trip', 8000, FALSE),
    (v_school, 'ICT & Laboratory Fee', 'Computer and science lab consumables', 12000, FALSE)
  ON CONFLICT (school_id, name) DO NOTHING;

  -- Bank details so the parent "pay by transfer" screen is populated
  UPDATE public.school_settings
  SET bank_name = COALESCE(bank_name, 'Zenith Bank'),
      bank_account_name = COALESCE(bank_account_name, (SELECT name FROM public.schools WHERE id = v_school)),
      bank_account_number = COALESCE(bank_account_number, '1012345678')
  WHERE school_id = v_school;
END $$;

-- ---------------------------------------------------------------------------
-- PART 2: teachers (with logins), class teachers and subject assignments
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_school UUID;
  v_first TEXT[] := ARRAY['Ada','Emmanuel','Funke','Ibrahim','Ngozi','Tamuno','Samuel','Blessing','Chinedu','Aisha','Peter','Grace','Ogheneovo','Yetunde'];
  v_last  TEXT[] := ARRAY['Okonkwo','Briggs','Adeleke','Musa','Eze','Alagoa','Ojo','Nwachukwu','Ibe','Bello','Dikio','Etete','Akpan','Lawal'];
  v_spec  TEXT[] := ARRAY['English Language','Mathematics','Basic Science','Social Studies','Civic Education','Computer Studies','Biology','Chemistry','Physics','Economics','Christian Religious Studies','Agricultural Science','Literature in English','Physical Education'];
  v_qual  TEXT[] := ARRAY['B.Ed','B.Sc, PGDE','M.Ed','B.A, PGDE','B.Sc','NCE, B.Ed'];
  v_i INT;
  v_uid UUID;
  v_email TEXT;
  v_tid UUID;
  v_n INT := 14;
BEGIN
  SELECT id INTO v_school FROM public.schools ORDER BY created_at LIMIT 1;

  FOR v_i IN 1..v_n LOOP
    v_email := 'teacher' || v_i || '@demo.test';
    v_uid := pg_temp.demo_user(v_email, v_first[v_i] || ' ' || v_last[v_i], '080123400' || lpad(v_i::text, 2, '0'));
    INSERT INTO public.teachers (school_id, user_id, staff_number, first_name, last_name, email, phone, qualification, specialization, employment_date)
    VALUES (v_school, v_uid, 'DEMO-T' || lpad(v_i::text, 2, '0'), v_first[v_i], v_last[v_i], v_email,
            '080123400' || lpad(v_i::text, 2, '0'), v_qual[((v_i - 1) % 6) + 1], v_spec[v_i],
            CURRENT_DATE - (200 + v_i * 97))
    ON CONFLICT (school_id, email) DO UPDATE SET user_id = COALESCE(public.teachers.user_id, EXCLUDED.user_id)
    RETURNING id INTO v_tid;
    IF v_uid IS NOT NULL THEN
      INSERT INTO public.school_memberships (school_id, user_id, role, status)
      VALUES (v_school, v_uid, 'teacher', 'active')
      ON CONFLICT (school_id, user_id) DO NOTHING;
    END IF;
  END LOOP;

  -- Subject assignments: every class gets each subject that applies to its level, teachers rotated
  INSERT INTO public.teacher_assignments (school_id, teacher_id, class_id, subject_id, is_class_teacher, schedule_summary)
  SELECT v_school, t.id, m.class_id, m.subject_id, FALSE,
         (ARRAY['Mon, Wed 8:00-9:00','Tue, Thu 9:00-10:00','Mon, Fri 10:30-11:30','Wed, Fri 12:00-1:00','Tue 8:00-9:30, Thu 11:00-12:00'])[(m.k % 5) + 1]
  FROM (
    SELECT c.id AS class_id, s.id AS subject_id,
           (dense_rank() OVER (ORDER BY c.level_order, c.arm) * 3
            + row_number() OVER (PARTITION BY c.id ORDER BY s.code))::INT AS k
    FROM public.classes c
    JOIN public.subjects s ON s.school_id = c.school_id AND (s.level_category = 'all' OR s.level_category = c.level_category)
    WHERE c.school_id = v_school
  ) m
  JOIN (
    SELECT id, (row_number() OVER (ORDER BY staff_number))::INT AS rn
    FROM public.teachers WHERE school_id = v_school AND staff_number LIKE 'DEMO-T%'
  ) t ON t.rn = (m.k % v_n) + 1
  ON CONFLICT DO NOTHING;

  -- teacher1@demo.test can also message every class's parents
  INSERT INTO public.teacher_assignments (school_id, teacher_id, class_id, subject_id, is_class_teacher)
  SELECT v_school, (SELECT id FROM public.teachers WHERE school_id = v_school AND staff_number = 'DEMO-T01'), c.id, NULL, FALSE
  FROM public.classes c
  WHERE c.school_id = v_school
    AND NOT EXISTS (
      SELECT 1 FROM public.teacher_assignments ta
      WHERE ta.class_id = c.id AND ta.subject_id IS NULL
        AND ta.teacher_id = (SELECT id FROM public.teachers WHERE school_id = v_school AND staff_number = 'DEMO-T01'));

  -- Class teachers (one per class, rotated), only where the class has none yet
  UPDATE public.classes c
  SET class_teacher_id = t.id
  FROM (
    SELECT c2.id AS class_id, (row_number() OVER (ORDER BY c2.level_order, c2.arm))::INT AS rn
    FROM public.classes c2 WHERE c2.school_id = v_school
  ) x
  JOIN (
    SELECT id, (row_number() OVER (ORDER BY staff_number))::INT AS rn
    FROM public.teachers WHERE school_id = v_school AND staff_number LIKE 'DEMO-T%'
  ) t ON t.rn = ((x.rn - 1) % v_n) + 1
  WHERE c.id = x.class_id AND c.class_teacher_id IS NULL;

  UPDATE public.teacher_assignments ta
  SET is_class_teacher = TRUE
  FROM public.classes c
  WHERE ta.class_id = c.id AND ta.teacher_id = c.class_teacher_id AND ta.subject_id IS NOT NULL
    AND ta.id = (SELECT MIN(x.id::text)::uuid FROM public.teacher_assignments x WHERE x.class_id = c.id AND x.teacher_id = c.class_teacher_id AND x.subject_id IS NOT NULL);
END $$;

-- ---------------------------------------------------------------------------
-- PART 3: students, parents, fees and payments
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_total CONSTANT INT := 240;
  v_school UUID;
  v_term UUID;
  v_admin UUID;
  v_class_ids UUID[];
  v_class_count INT;
  v_class UUID;
  v_cat_level TEXT;
  v_cat_order INT;
  v_student UUID;
  v_new BOOLEAN;
  v_parent UUID;
  v_parent_uid UUID;
  v_sf UUID;
  v_i INT;
  v_p INT;
  v_src INT;
  v_k INT;
  v_j INT;
  v_rcp INT := 0;
  v_pat INT;
  v_due NUMERIC;
  v_paid NUMERIC;
  v_n_pay INT;
  v_part NUMERIC;
  v_days INT;
  v_when TIMESTAMPTZ;
  v_status TEXT;
  v_fname TEXT;
  v_lname TEXT;
  v_gender TEXT;
  v_pemail TEXT;
  v_pname TEXT;
  v_pphone TEXT;
  v_admit DATE;
  v_cats UUID[];
  v_amts NUMERIC[];
  v_tuition NUMERIC;
  v_male TEXT[] := ARRAY['Emeka','Oluwaseun','Tari','Joshua','Ibrahim','Preye','Daniel','Kelechi','Timi','Ugonna','Ebi','Chukwuemeka','Tobi','Segun','Musa','Samuel','David','Victor','Michael','Ifeanyi','Gift','Ayo','Kingsley','Bright'];
  v_female TEXT[] := ARRAY['Ifeoma','Blessing','Ebiere','Amina','Favour','Grace','Esther','Hauwa','Miracle','Zainab','Faith','Chiamaka','Ngozi','Folake','Aisha','Precious','Ogechi','Bukola','Joy','Tamunoemi','Chidera','Omolara','Doris','Patience'];
  v_last TEXT[] := ARRAY['Okafor','Ibe','Eze','Alagoa','Adeyemi','Bello','Johnson','Okoro','Briggs','Nwosu','Ogbonna','Musa','Dikio','Etete','Ojo','Udoh','Sunday','Lawal','Peters','Amadi','Ekpo','Isah','Wariboko','Oyedele','Nnadi','Preowei','Ebikeme','Tunde','Okpara','Abubakar'];
  v_pfirst_m TEXT[] := ARRAY['Chidi','Emmanuel','Tonye','Bashir','Segun','Peter','Godwin','Bright','Ayodele','Nnamdi'];
  v_pfirst_f TEXT[] := ARRAY['Chioma','Funke','Ebiere','Hadiza','Ngozi','Blessing','Rita','Joy','Mercy','Patience'];
  v_areas TEXT[] := ARRAY['Ekeki, Yenagoa','Opolo, Yenagoa','Amarata, Yenagoa','Onopa, Yenagoa','Akenfa, Epie','Kpansia, Yenagoa','Etegwe, Yenagoa','Swali, Yenagoa'];
  v_states TEXT[] := ARRAY['Bayelsa','Bayelsa','Bayelsa','Delta','Rivers','Imo','Anambra','Edo','Kogi','Akwa Ibom'];
  v_blood TEXT[] := ARRAY['O+','A+','B+','O+','AB+','O-','A-','B-'];
  v_jobs TEXT[] := ARRAY['Trader','Civil servant','Teacher','Engineer','Nurse','Contractor','Banker','Farmer','Lawyer','Accountant'];
  v_methods TEXT[] := ARRAY['flutterwave','bank_transfer','cash','pos','paystack','bank_transfer','flutterwave'];
  v_cat_tuition UUID; v_cat_dev UUID; v_cat_books UUID; v_cat_pta UUID; v_cat_bus UUID; v_cat_trip UUID; v_cat_ict UUID;
BEGIN
  SELECT id INTO v_school FROM public.schools ORDER BY created_at LIMIT 1;
  SELECT id INTO v_term FROM public.terms WHERE school_id = v_school AND is_current LIMIT 1;
  SELECT user_id INTO v_admin FROM public.school_memberships
    WHERE school_id = v_school AND role IN ('school_admin', 'super_admin') AND status = 'active' ORDER BY created_at LIMIT 1;

  SELECT array_agg(id ORDER BY level_order, arm) INTO v_class_ids FROM public.classes WHERE school_id = v_school;
  v_class_count := array_length(v_class_ids, 1);

  SELECT id INTO v_cat_tuition FROM public.fee_categories WHERE school_id = v_school AND name = 'Tuition Fee';
  SELECT id INTO v_cat_dev FROM public.fee_categories WHERE school_id = v_school AND name = 'Development Levy';
  SELECT id INTO v_cat_books FROM public.fee_categories WHERE school_id = v_school AND name = 'Uniform & Books';
  SELECT id INTO v_cat_pta FROM public.fee_categories WHERE school_id = v_school AND name = 'PTA Levy';
  SELECT id INTO v_cat_bus FROM public.fee_categories WHERE school_id = v_school AND name = 'School Transport';
  SELECT id INTO v_cat_trip FROM public.fee_categories WHERE school_id = v_school AND name = 'Excursion';
  SELECT id INTO v_cat_ict FROM public.fee_categories WHERE school_id = v_school AND name = 'ICT & Laboratory Fee';

  FOR v_i IN 1..v_total LOOP
    -- Every 8th student is the younger sibling of the previous one (same parent, same surname)
    v_src := CASE WHEN v_i % 8 = 0 THEN v_i - 1 ELSE v_i END;
    v_p := v_src;
    v_gender := CASE WHEN v_i % 2 = 0 THEN 'female' ELSE 'male' END;
    v_fname := CASE WHEN v_gender = 'female' THEN v_female[((v_i * 7) % 24) + 1] ELSE v_male[((v_i * 5) % 24) + 1] END;
    v_lname := v_last[((v_src * 11 + v_src / 30) % 30) + 1];
    v_pemail := 'parent' || v_p || '@demo.test';
    v_pphone := '0803' || lpad((1000000 + v_p * 37)::text, 7, '0');
    v_pname := CASE WHEN v_p % 2 = 0 THEN 'Mrs. ' || v_pfirst_f[(v_p % 10) + 1] ELSE 'Mr. ' || v_pfirst_m[(v_p % 10) + 1] END || ' ' || v_lname;

    v_class := v_class_ids[((v_i - 1) % v_class_count) + 1];
    SELECT level_category, level_order INTO v_cat_level, v_cat_order FROM public.classes WHERE id = v_class;

    -- Admission dates: ~65% joined in the last 160 days (growing intake), the rest earlier
    v_admit := CASE WHEN v_i % 3 = 0 THEN CURRENT_DATE - (200 + (v_i * 13) % 520)
                    ELSE CURRENT_DATE - floor(160 * power(((v_i * 7) % 100) / 100.0, 0.8))::INT END;

    v_new := TRUE;
    INSERT INTO public.students (school_id, admission_number, first_name, last_name, gender, date_of_birth, blood_group, address,
                                 state_of_origin, current_class_id, guardian_name, guardian_phone, guardian_email, status, admission_date)
    VALUES (v_school, 'DEMO/' || lpad(v_i::text, 3, '0'), v_fname, v_lname, v_gender,
            CURRENT_DATE - ((v_cat_order + 5) * 365 + (v_i * 29) % 330),
            v_blood[(v_i % 8) + 1], (10 + (v_i % 60))::text || ' ' || v_areas[(v_i % 8) + 1],
            v_states[(v_i % 10) + 1], v_class, v_pname, v_pphone, v_pemail,
            CASE WHEN v_i IN (37, 111, 185) THEN 'transferred' WHEN v_i IN (74, 222) THEN 'archived' ELSE 'active' END,
            v_admit)
    ON CONFLICT (school_id, admission_number) DO NOTHING
    RETURNING id INTO v_student;

    IF v_student IS NULL THEN
      v_new := FALSE;
      SELECT id INTO v_student FROM public.students WHERE school_id = v_school AND admission_number = 'DEMO/' || lpad(v_i::text, 3, '0');
    END IF;

    -- Parent login + parent record + link
    v_parent_uid := pg_temp.demo_user(v_pemail, v_pname, v_pphone);
    IF v_parent_uid IS NOT NULL THEN
      INSERT INTO public.school_memberships (school_id, user_id, role, status)
      VALUES (v_school, v_parent_uid, 'parent', 'active')
      ON CONFLICT (school_id, user_id) DO NOTHING;
    END IF;
    INSERT INTO public.parents (school_id, user_id, full_name, email, phone, occupation, address)
    VALUES (v_school, v_parent_uid, v_pname, v_pemail, v_pphone, v_jobs[(v_p % 10) + 1], (10 + (v_p % 60))::text || ' ' || v_areas[(v_p % 8) + 1])
    ON CONFLICT (school_id, email) DO UPDATE SET user_id = COALESCE(public.parents.user_id, EXCLUDED.user_id)
    RETURNING id INTO v_parent;
    INSERT INTO public.student_guardians (school_id, student_id, parent_id, relationship, is_primary)
    VALUES (v_school, v_student, v_parent, CASE WHEN v_p % 2 = 0 THEN 'Mother' ELSE 'Father' END, TRUE)
    ON CONFLICT (student_id, parent_id) DO NOTHING;

    CONTINUE WHEN NOT v_new;

    IF v_term IS NOT NULL THEN
      INSERT INTO public.class_enrolments (school_id, student_id, class_id, session_id, status)
      SELECT v_school, v_student, v_class, t.session_id, 'active' FROM public.terms t WHERE t.id = v_term
      ON CONFLICT (student_id, session_id) DO NOTHING;
    END IF;

    -- ---- Fees: tuition scales with level; optional lines vary by student -------------------
    CONTINUE WHEN v_term IS NULL OR v_cat_tuition IS NULL;
    v_tuition := CASE v_cat_level WHEN 'nursery' THEN 45000 WHEN 'primary' THEN 55000 WHEN 'jss' THEN 70000 ELSE 85000 END;
    v_cats := ARRAY[v_cat_tuition]; v_amts := ARRAY[v_tuition];
    IF v_cat_dev IS NOT NULL THEN v_cats := v_cats || v_cat_dev; v_amts := v_amts || 15000::NUMERIC; END IF;
    IF v_cat_pta IS NOT NULL THEN v_cats := v_cats || v_cat_pta; v_amts := v_amts || 5000::NUMERIC; END IF;
    IF v_cat_books IS NOT NULL AND v_i % 5 <> 0 THEN v_cats := v_cats || v_cat_books; v_amts := v_amts || 22000::NUMERIC; END IF;
    IF v_cat_bus IS NOT NULL AND v_i % 4 = 0 THEN v_cats := v_cats || v_cat_bus; v_amts := v_amts || 18000::NUMERIC; END IF;
    IF v_cat_trip IS NOT NULL AND v_i % 5 IN (1, 2) THEN v_cats := v_cats || v_cat_trip; v_amts := v_amts || 8000::NUMERIC; END IF;
    IF v_cat_ict IS NOT NULL AND v_cat_level IN ('jss', 'sss') AND v_i % 2 = 1 THEN v_cats := v_cats || v_cat_ict; v_amts := v_amts || 12000::NUMERIC; END IF;

    -- payment behaviour of this family: 0-4 pays in full, 5-7 part-pays, 8-9 owes everything
    v_pat := v_i % 10;

    FOR v_k IN 1..array_length(v_cats, 1) LOOP
      v_due := v_amts[v_k];
      v_paid := CASE
        WHEN v_pat <= 4 THEN v_due
        WHEN v_pat <= 7 THEN round(v_due * (0.30 + ((v_i + v_k) % 4) * 0.15), -2)
        ELSE 0 END;
      v_status := CASE WHEN v_paid >= v_due THEN 'paid' WHEN v_paid > 0 THEN 'partial' ELSE 'unpaid' END;

      INSERT INTO public.student_fees (school_id, student_id, class_id, term_id, fee_category_id, amount_due, amount_paid, due_date, status)
      VALUES (v_school, v_student, v_class, v_term, v_cats[v_k], v_due, v_paid, CURRENT_DATE + (((v_i % 5) - 2) * 10), v_status)
      ON CONFLICT (student_id, term_id, fee_category_id) DO NOTHING
      RETURNING id INTO v_sf;

      IF v_sf IS NOT NULL AND v_paid > 0 THEN
        v_n_pay := CASE WHEN v_paid >= 20000 AND (v_i + v_k) % 3 = 0 THEN 2 ELSE 1 END;
        FOR v_j IN 1..v_n_pay LOOP
          v_part := CASE WHEN v_n_pay = 1 THEN v_paid WHEN v_j = 1 THEN round(v_paid * 0.6, -2) ELSE v_paid - round(v_paid * 0.6, -2) END;
          -- skewed towards recent days so the trend chart rises over the last ~5 months
          v_days := floor(150 * power(((v_i * 13 + v_k * 29 + v_j * 41) % 100) / 100.0, 1.5))::INT;
          v_when := NOW() - make_interval(days => v_days, hours => (v_i + v_k) % 9);
          v_rcp := v_rcp + 1;
          INSERT INTO public.payments (school_id, student_fee_id, student_id, amount, payment_method, reference, receipt_number,
                                       verification_status, paid_by_name, recorded_by, paid_at, verified_at, notes)
          VALUES (v_school, v_sf, v_student, v_part, v_methods[((v_i + v_k + v_j) % 7) + 1],
                  'DEMO-REF-' || v_i || '-' || v_k || '-' || v_j, 'DEMO-RCP-' || lpad(v_rcp::text, 5, '0'),
                  'verified', v_pname, v_admin, v_when, v_when,
                  CASE WHEN v_n_pay = 2 THEN 'Installment ' || v_j || ' of 2' ELSE NULL END)
          ON CONFLICT (reference) DO NOTHING;
        END LOOP;
      END IF;

      -- A few transfers still waiting for the bursar to verify (not counted in balances)
      IF v_sf IS NOT NULL AND v_paid = 0 AND v_k = 1 AND v_i % 4 = 0 THEN
        v_rcp := v_rcp + 1;
        INSERT INTO public.payments (school_id, student_fee_id, student_id, amount, payment_method, reference, receipt_number,
                                     verification_status, paid_by_name, paid_at, notes)
        VALUES (v_school, v_sf, v_student, round(v_due * 0.5, -2), 'bank_transfer', 'DEMO-REF-' || v_i || '-PENDING',
                'DEMO-RCP-' || lpad(v_rcp::text, 5, '0'), 'pending', v_pname, NOW() - make_interval(days => v_i % 6),
                'Transfer receipt uploaded by parent, awaiting verification')
        ON CONFLICT (reference) DO NOTHING;
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- PART 4: 45 days of weekday attendance for every active demo student (set-based)
-- ---------------------------------------------------------------------------
INSERT INTO public.attendance (school_id, student_id, class_id, term_id, attendance_date, status, remarks, is_submitted)
SELECT s.school_id, s.id, s.current_class_id,
       (SELECT id FROM public.terms t WHERE t.school_id = s.school_id AND t.is_current LIMIT 1),
       d.day,
       CASE WHEN x.h < 5 + (abs(hashtext(s.current_class_id::text)) % 4) THEN 'absent'
            WHEN x.h < 13 + (abs(hashtext(s.current_class_id::text)) % 4) THEN 'late'
            ELSE 'present' END,
       CASE WHEN x.h < 5 + (abs(hashtext(s.current_class_id::text)) % 4)
            THEN (ARRAY['Sick (malaria)','Family event','Travelled','Parent informed school','Court appearance'])[(x.h % 5) + 1] END,
       TRUE
FROM public.students s
CROSS JOIN LATERAL (
  SELECT (CURRENT_DATE - g)::DATE AS day FROM generate_series(0, 44) g WHERE extract(isodow FROM CURRENT_DATE - g) < 6
) d
CROSS JOIN LATERAL (SELECT abs(hashtext(s.id::text || d.day::text)) % 100 AS h) x
WHERE s.admission_number LIKE 'DEMO/%' AND s.status = 'active' AND s.current_class_id IS NOT NULL
  AND d.day >= s.admission_date
ON CONFLICT (student_id, attendance_date) DO NOTHING;

-- Today's register for one class is still open, so "Pending Admin Tasks" is not zero
UPDATE public.attendance
SET is_submitted = FALSE
WHERE attendance_date = CURRENT_DATE
  AND class_id = (SELECT id FROM public.classes WHERE school_id = (SELECT id FROM public.schools ORDER BY created_at LIMIT 1) ORDER BY level_order DESC, arm DESC LIMIT 1);

-- ---------------------------------------------------------------------------
-- PART 5: examinations, assessments, scores and report cards (set-based)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_school UUID;
  v_term UUID;
  v_session UUID;
  v_exam1 UUID;
  v_exam2 UUID;
BEGIN
  SELECT id INTO v_school FROM public.schools ORDER BY created_at LIMIT 1;
  SELECT id, session_id INTO v_term, v_session FROM public.terms WHERE school_id = v_school AND is_current LIMIT 1;
  IF v_term IS NULL THEN RAISE NOTICE 'No current term, skipping demo exams.'; RETURN; END IF;

  INSERT INTO public.examinations (school_id, session_id, term_id, title, start_date, end_date, status, results_published)
  VALUES (v_school, v_session, v_term, 'First Term Examination', CURRENT_DATE - 30, CURRENT_DATE - 20, 'published', TRUE)
  RETURNING id INTO v_exam1;
  INSERT INTO public.examinations (school_id, session_id, term_id, title, start_date, end_date, status, results_published)
  VALUES (v_school, v_session, v_term, 'Second Continuous Assessment', CURRENT_DATE - 8, CURRENT_DATE - 3, 'grading', FALSE)
  RETURNING id INTO v_exam2;
  INSERT INTO public.examinations (school_id, session_id, term_id, title, start_date, end_date, status, results_published)
  VALUES (v_school, v_session, v_term, 'Third Term Examination', CURRENT_DATE + 45, CURRENT_DATE + 55, 'upcoming', FALSE);

  -- Assessment definitions for the published exam
  INSERT INTO public.assessments (school_id, examination_id, class_id, subject_id, title, assessment_type, max_score, assessment_date)
  SELECT v_school, v_exam1, c.id, s.id, a.title, a.typ, a.mx, CURRENT_DATE - a.off
  FROM public.classes c
  JOIN public.subjects s ON s.school_id = c.school_id AND (s.level_category = 'all' OR s.level_category = c.level_category)
  CROSS JOIN (VALUES ('First CA', 'ca1', 20, 60), ('Second CA', 'ca2', 20, 45), ('Examination', 'exam', 60, 25)) AS a(title, typ, mx, off)
  WHERE c.school_id = v_school;

  -- Scores for the published exam: every active demo student, every subject for their level
  INSERT INTO public.student_scores (school_id, examination_id, student_id, class_id, subject_id, ca1_score, ca2_score, exam_score, grade, remark, is_submitted)
  SELECT v_school, v_exam1, st.id, st.current_class_id, sub.id, r.ca1, r.ca2, r.ex,
         g.grade, g.remark, TRUE
  FROM public.students st
  JOIN public.classes c ON c.id = st.current_class_id
  JOIN public.subjects sub ON sub.school_id = st.school_id AND (sub.level_category = 'all' OR sub.level_category = c.level_category)
  CROSS JOIN LATERAL (
    SELECT abs(hashtext(st.id::text)) % 20 AS ability,       -- how strong this student is overall (0-19)
           abs(hashtext(st.id::text || sub.id::text)) % 100 AS noise
  ) base
  CROSS JOIN LATERAL (
    SELECT LEAST(20, 7 + base.ability * 0.45 + (base.noise % 6))::NUMERIC(5,2) AS ca1,
           LEAST(20, 6 + base.ability * 0.45 + ((base.noise / 6) % 7))::NUMERIC(5,2) AS ca2,
           LEAST(60, 18 + base.ability * 1.4 + ((base.noise / 3) % 14))::NUMERIC(5,2) AS ex
  ) r
  CROSS JOIN LATERAL (
    SELECT CASE WHEN t >= 75 THEN 'A1' WHEN t >= 70 THEN 'B2' WHEN t >= 65 THEN 'B3' WHEN t >= 60 THEN 'C4'
                WHEN t >= 55 THEN 'C5' WHEN t >= 50 THEN 'C6' WHEN t >= 45 THEN 'D7' WHEN t >= 40 THEN 'E8' ELSE 'F9' END AS grade,
           CASE WHEN t >= 70 THEN 'Very Good' WHEN t >= 50 THEN 'Credit' WHEN t >= 40 THEN 'Pass' ELSE 'Needs improvement' END AS remark
    FROM (SELECT r.ca1 + r.ca2 + r.ex AS t) q
  ) g
  WHERE st.school_id = v_school AND st.admission_number LIKE 'DEMO/%' AND st.status = 'active' AND st.current_class_id IS NOT NULL
  ON CONFLICT (examination_id, student_id, subject_id) DO NOTHING;

  -- Draft scores for the exam still being graded (about half the students, not submitted)
  INSERT INTO public.student_scores (school_id, examination_id, student_id, class_id, subject_id, ca1_score, ca2_score, exam_score, grade, remark, is_submitted)
  SELECT v_school, v_exam2, st.id, st.current_class_id, sub.id,
         LEAST(20, 8 + (abs(hashtext(st.id::text)) % 20) * 0.45 + (abs(hashtext(sub.id::text || st.id::text)) % 5))::NUMERIC(5,2),
         LEAST(20, 7 + (abs(hashtext(st.id::text)) % 20) * 0.45 + (abs(hashtext(st.id::text || sub.code)) % 6))::NUMERIC(5,2),
         LEAST(60, 20 + (abs(hashtext(st.id::text)) % 20) * 1.3 + (abs(hashtext(sub.code || st.id::text)) % 12))::NUMERIC(5,2),
         NULL, NULL, FALSE
  FROM public.students st
  JOIN public.classes c ON c.id = st.current_class_id
  JOIN public.subjects sub ON sub.school_id = st.school_id AND (sub.level_category = 'all' OR sub.level_category = c.level_category)
  WHERE st.school_id = v_school AND st.admission_number LIKE 'DEMO/%' AND st.status = 'active' AND st.current_class_id IS NOT NULL
    AND abs(hashtext(st.id::text)) % 2 = 0
  ON CONFLICT (examination_id, student_id, subject_id) DO NOTHING;

  -- Report cards with class positions for the published exam
  INSERT INTO public.report_cards (school_id, examination_id, student_id, class_id, term_id, total_obtained, average_score,
                                   class_position, total_students_in_class, class_teacher_remark, principal_remark, is_published, published_at)
  SELECT v_school, v_exam1, t.student_id, t.class_id, v_term, t.total, round(t.total / t.subjects, 2),
         rank() OVER (PARTITION BY t.class_id ORDER BY t.total DESC),
         count(*) OVER (PARTITION BY t.class_id),
         CASE WHEN t.total / t.subjects >= 70 THEN 'An outstanding pupil. Keep aiming high.'
              WHEN t.total / t.subjects >= 55 THEN 'A hardworking pupil with steady progress.'
              WHEN t.total / t.subjects >= 45 THEN 'Fair performance. More effort in weak subjects is advised.'
              ELSE 'Needs close support at home and extra lessons.' END,
         CASE WHEN t.total / t.subjects >= 70 THEN 'Excellent result. Congratulations.'
              WHEN t.total / t.subjects >= 50 THEN 'Good result. Keep up the good work.'
              ELSE 'Please see the school for a learning plan.' END,
         TRUE, NOW() - INTERVAL '18 days'
  FROM (
    SELECT sc.student_id, sc.class_id, sum(sc.total_score) AS total, count(*)::NUMERIC AS subjects
    FROM public.student_scores sc
    WHERE sc.examination_id = v_exam1
    GROUP BY sc.student_id, sc.class_id
  ) t
  ON CONFLICT (examination_id, student_id) DO NOTHING;
END $$;

-- ---------------------------------------------------------------------------
-- PART 6: assignments, submissions and lesson notes (set-based)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_school UUID;
  v_term UUID;
BEGIN
  SELECT id INTO v_school FROM public.schools ORDER BY created_at LIMIT 1;
  SELECT id INTO v_term FROM public.terms WHERE school_id = v_school AND is_current LIMIT 1;

  -- Two assignments for every class/subject taught by a demo teacher: one already due, one still open
  INSERT INTO public.assignments (school_id, class_id, subject_id, teacher_id, term_id, title, instructions, due_date, max_score, status, created_at)
  SELECT v_school, ta.class_id, ta.subject_id, ta.teacher_id, v_term,
         n.title_prefix || ' · ' || s.name,
         n.instr,
         NOW() + make_interval(days => n.due_off + (abs(hashtext(ta.id::text)) % 5)),
         20,
         CASE WHEN n.due_off < 0 THEN 'closed' ELSE 'published' END,
         NOW() + make_interval(days => n.due_off - 10)
  FROM public.teacher_assignments ta
  JOIN public.subjects s ON s.id = ta.subject_id
  JOIN public.teachers t ON t.id = ta.teacher_id AND t.staff_number LIKE 'DEMO-T%'
  CROSS JOIN (VALUES
    ('Homework', 'Answer all questions in your exercise book and bring it to class. Show your working clearly.', -12),
    ('Class homework', 'Complete the exercises on the topic taught this week and submit before the deadline.', 6)
  ) AS n(title_prefix, instr, due_off)
  WHERE ta.subject_id IS NOT NULL;

  -- Submissions: most students in the class submit; past assignments are graded
  INSERT INTO public.assignment_submissions (school_id, assignment_id, student_id, submission_text, score, teacher_feedback, status, submitted_at, graded_at)
  SELECT v_school, a.id, st.id,
         'Submitted work for ' || a.title,
         CASE WHEN a.due_date < NOW() THEN LEAST(20, 6 + (abs(hashtext(st.id::text)) % 20) * 0.5 + (abs(hashtext(a.id::text || st.id::text)) % 5)) END,
         CASE WHEN a.due_date < NOW() THEN (ARRAY['Good effort.','Well done, neat work.','Please revise question 3.','Excellent!','Needs more detail.'])[(abs(hashtext(a.id::text || st.id::text)) % 5) + 1] END,
         CASE WHEN a.due_date < NOW() THEN 'graded'
              WHEN abs(hashtext(a.id::text || st.id::text)) % 9 = 0 THEN 'late' ELSE 'submitted' END,
         LEAST(a.due_date, NOW()) - make_interval(hours => abs(hashtext(st.id::text)) % 60),
         CASE WHEN a.due_date < NOW() THEN a.due_date + INTERVAL '2 days' END
  FROM public.assignments a
  JOIN public.students st ON st.current_class_id = a.class_id AND st.status = 'active' AND st.admission_number LIKE 'DEMO/%'
  WHERE a.school_id = v_school AND a.teacher_id IN (SELECT id FROM public.teachers WHERE staff_number LIKE 'DEMO-T%')
    AND abs(hashtext(a.id::text || st.id::text)) % 100 < CASE WHEN a.due_date < NOW() THEN 85 ELSE 35 END
  ON CONFLICT (assignment_id, student_id) DO NOTHING;

  -- Lesson notes: three weeks of notes per class/subject
  INSERT INTO public.lesson_notes (school_id, teacher_id, class_id, subject_id, term_id, week_number, topic, objectives, content, scheduled_for)
  SELECT v_school, ta.teacher_id, ta.class_id, ta.subject_id, v_term, w.wk,
         (ARRAY['Introduction to','Core concepts of','Worked examples in','Revision of'])[w.wk] || ' ' || s.name,
         'By the end of the lesson, pupils should be able to explain the key ideas and solve basic exercises.',
         'Week ' || w.wk || ' plan for ' || s.name || E':\n1. Recap of the previous lesson.\n2. Teacher explanation with examples on the board.\n3. Guided class practice.\n4. Take-home exercise.',
         CURRENT_DATE - ((4 - w.wk) * 7) + (abs(hashtext(ta.id::text)) % 4)
  FROM public.teacher_assignments ta
  JOIN public.subjects s ON s.id = ta.subject_id
  JOIN public.teachers t ON t.id = ta.teacher_id AND t.staff_number LIKE 'DEMO-T%'
  CROSS JOIN (VALUES (1), (2), (3), (4)) AS w(wk)
  WHERE ta.subject_id IS NOT NULL AND w.wk <= 3 + (abs(hashtext(ta.id::text)) % 2);
END $$;

-- ---------------------------------------------------------------------------
-- PART 7: announcements, events, notifications, messages, admission applications
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_school UUID;
  v_admin UUID;
  v_teacher_user UUID;
  v_p1 UUID;
  v_p2 UUID;
  v_p3 UUID;
  v_class UUID;
  v_classes TEXT[];
  v_i INT;
BEGIN
  SELECT id INTO v_school FROM public.schools ORDER BY created_at LIMIT 1;
  SELECT user_id INTO v_admin FROM public.school_memberships
    WHERE school_id = v_school AND role IN ('school_admin', 'super_admin') AND status = 'active' ORDER BY created_at LIMIT 1;
  IF v_admin IS NULL THEN RAISE NOTICE 'No active admin found, skipping announcements and messages.'; RETURN; END IF;

  SELECT user_id INTO v_teacher_user FROM public.teachers WHERE school_id = v_school AND staff_number = 'DEMO-T01';
  SELECT user_id INTO v_p1 FROM public.parents WHERE school_id = v_school AND email = 'parent1@demo.test';
  SELECT user_id INTO v_p2 FROM public.parents WHERE school_id = v_school AND email = 'parent2@demo.test';
  SELECT user_id INTO v_p3 FROM public.parents WHERE school_id = v_school AND email = 'parent3@demo.test';
  SELECT id INTO v_class FROM public.classes WHERE school_id = v_school ORDER BY level_order, arm LIMIT 1;

  -- Announcements
  INSERT INTO public.announcements (school_id, author_id, target_audience, target_class_id, title, body, priority, published_at)
  SELECT v_school, v_admin, a.aud, CASE WHEN a.aud = 'class' THEN v_class END, a.title, a.body, a.prio, NOW() - make_interval(days => a.ago)
  FROM (VALUES
    ('all', 'Welcome back to a new term', 'We warmly welcome all pupils and parents. Lessons run from 8:00am to 2:30pm. Please ensure your child is in full uniform.', 'important', 40),
    ('parents', 'School fees reminder', 'Parents are kindly reminded to complete payment of termly fees before the due date. You can pay online or by bank transfer from the Fees tab.', 'urgent', 28),
    ('all', 'Inter-house sports day', 'Our annual inter-house sports competition holds in three weeks. Pupils should come in their house colours.', 'normal', 24),
    ('teachers', 'Staff meeting on Friday', 'All teachers are to attend the staff meeting at 2:45pm in the staff room. Bring your scheme of work and continuous assessment records.', 'important', 20),
    ('all', 'First term examination results published', 'Results and report cards are now available on the portal. Parents can view and print them from the Results tab.', 'important', 17),
    ('parents', 'PTA meeting', 'The termly PTA meeting holds on Saturday at 10:00am in the school hall. Your attendance is important.', 'normal', 12),
    ('class', 'Class excursion permission', 'Please return the signed permission slip for the class excursion by Wednesday.', 'normal', 9),
    ('all', 'Mid-term break', 'School closes for the mid-term break on Thursday and resumes the following Monday.', 'normal', 5)
  ) AS a(aud, title, body, prio, ago)
  WHERE NOT EXISTS (SELECT 1 FROM public.announcements x WHERE x.school_id = v_school AND x.title = a.title);

  -- Calendar
  INSERT INTO public.school_events (school_id, title, description, event_type, start_at, end_at, location, audience, created_by)
  SELECT v_school, e.title, e.descr, e.typ, date_trunc('day', NOW()) + make_interval(days => e.off, hours => 9),
         date_trunc('day', NOW()) + make_interval(days => e.off + e.len, hours => 15), e.loc, e.aud, v_admin
  FROM (VALUES
    ('Resumption of school', 'First day of the term.', 'event', -42, 0, 'School premises', 'all'),
    ('First term examinations', 'Written papers for all classes.', 'examination', -30, 10, 'Classrooms', 'all'),
    ('Report card distribution', 'Parents collect and discuss report cards.', 'event', -16, 0, 'School hall', 'parents'),
    ('Inter-house sports day', 'Track and field events and a tug-of-war final.', 'sports', 7, 0, 'School field', 'all'),
    ('PTA general meeting', 'Termly meeting with parents and the head teacher.', 'pta', 4, 0, 'School hall', 'parents'),
    ('Staff training workshop', 'Classroom management and continuous assessment.', 'event', 10, 0, 'Staff room', 'teachers'),
    ('Mid-term break', 'School is closed.', 'holiday', 14, 4, 'N/A', 'all'),
    ('Cultural day', 'Pupils showcase traditional attire, food and dance.', 'event', 21, 0, 'School field', 'all'),
    ('Third term examinations', 'Written papers for all classes.', 'examination', 45, 10, 'Classrooms', 'all'),
    ('Christmas carol service', 'Annual carol night with parents.', 'event', 30, 0, 'School hall', 'all'),
    ('End of term', 'Vacation begins.', 'holiday', 60, 0, 'N/A', 'all'),
    ('Spelling bee finals', 'Inter-class spelling competition finals.', 'event', 17, 0, 'School hall', 'all')
  ) AS e(title, descr, typ, off, len, loc, aud)
  WHERE NOT EXISTS (SELECT 1 FROM public.school_events x WHERE x.school_id = v_school AND x.title = e.title);

  -- Notifications (tagged so a re-run can remove them)
  INSERT INTO public.notifications (school_id, user_id, category, title, message, is_read, metadata, created_at)
  SELECT v_school, n.uid, n.cat, n.title, n.msg, n.is_read, '{"demo": true}'::jsonb, NOW() - make_interval(hours => n.hrs)
  FROM (VALUES
    (v_admin, 'fee', 'Payment awaiting verification', 'Several bank transfers are waiting for verification in Fees & Payments.', FALSE, 3),
    (v_admin, 'result', 'Exam being graded', 'Second Continuous Assessment still has unsubmitted scores.', FALSE, 20),
    (v_admin, 'absence', 'High absence today', 'More than 10 pupils were marked absent today.', TRUE, 30),
    (v_admin, 'event', 'PTA meeting this week', 'The PTA general meeting is coming up.', TRUE, 50),
    (v_teacher_user, 'assignment', 'New submissions', 'Pupils have submitted work for your open assignments.', FALSE, 5),
    (v_teacher_user, 'announcement', 'Staff meeting on Friday', 'All teachers are to attend the staff meeting.', FALSE, 26),
    (v_teacher_user, 'event', 'Sports day next week', 'Inter-house sports day holds next week.', TRUE, 60),
    (v_p1, 'result', 'First Term results published', 'Your child''s report card is now available.', FALSE, 8),
    (v_p1, 'fee', 'Fee balance reminder', 'You have an outstanding balance for this term.', FALSE, 30),
    (v_p1, 'absence', 'Absence notice', 'Your child was marked absent today.', TRUE, 70),
    (v_p1, 'announcement', 'PTA meeting', 'The termly PTA meeting holds on Saturday.', TRUE, 90)
  ) AS n(uid, cat, title, msg, is_read, hrs)
  WHERE n.uid IS NOT NULL;

  -- Message threads between parents, the teacher and the school office
  IF v_p1 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.messages WHERE school_id = v_school AND subject = 'Welcome to the parent portal') THEN
    INSERT INTO public.messages (school_id, sender_id, recipient_id, subject, body, is_read, read_at, created_at) VALUES
      (v_school, v_admin, v_p1, 'Welcome to the parent portal', 'Welcome! You can view results, pay fees and message us here. Reply to this message if you need help.', TRUE, NOW() - INTERVAL '38 days', NOW() - INTERVAL '40 days'),
      (v_school, v_p1, v_admin, 'Re: Welcome to the parent portal', 'Thank you. Please can I get the date for the end-of-term PTA meeting?', TRUE, NOW() - INTERVAL '36 days', NOW() - INTERVAL '37 days'),
      (v_school, v_admin, v_p1, 'Re: Welcome to the parent portal', 'The PTA meeting holds on Saturday at 10:00am in the school hall. See you there!', FALSE, NULL, NOW() - INTERVAL '2 days');
    IF v_teacher_user IS NOT NULL THEN
      INSERT INTO public.messages (school_id, sender_id, recipient_id, subject, body, is_read, read_at, created_at) VALUES
        (v_school, v_teacher_user, v_p1, 'Reading homework', 'Your child did very well in reading this week. Please keep up the 15 minutes of reading each evening.', FALSE, NULL, NOW() - INTERVAL '1 day'),
        (v_school, v_p1, v_teacher_user, 'Extra lessons', 'Good afternoon ma. Are there extra lessons for mathematics this term?', TRUE, NOW() - INTERVAL '5 days', NOW() - INTERVAL '6 days'),
        (v_school, v_teacher_user, v_p1, 'Re: Extra lessons', 'Yes, Tuesdays and Thursdays from 2:30pm to 3:30pm. It is free for all pupils.', FALSE, NULL, NOW() - INTERVAL '4 days');
    END IF;
    IF v_p2 IS NOT NULL THEN
      INSERT INTO public.messages (school_id, sender_id, recipient_id, subject, body, is_read, read_at, created_at) VALUES
        (v_school, v_p2, v_admin, 'School fees installment', 'Can I pay the remaining balance in two installments before the end of the month?', TRUE, NOW() - INTERVAL '7 days', NOW() - INTERVAL '8 days'),
        (v_school, v_admin, v_p2, 'Re: School fees installment', 'Yes, that is fine. Kindly upload your transfer receipt after each payment.', FALSE, NULL, NOW() - INTERVAL '7 days');
    END IF;
    IF v_p3 IS NOT NULL THEN
      INSERT INTO public.messages (school_id, sender_id, recipient_id, subject, body, is_read, read_at, created_at) VALUES
        (v_school, v_p3, v_admin, 'Change of pick-up person', 'My driver will pick up my child from Monday. His name is Mr. Tonye.', FALSE, NULL, NOW() - INTERVAL '3 hours');
    END IF;
  END IF;

  -- Admission applications at every stage of the workflow
  SELECT array_agg(name ORDER BY min_order) INTO v_classes
  FROM (SELECT name, min(level_order) AS min_order FROM public.classes WHERE school_id = v_school GROUP BY name) q;

  IF to_regclass('public.admission_applications') IS NULL THEN
    RAISE NOTICE 'admission_applications table not found (admissions migration not applied), skipping demo applications.';
    RETURN;
  END IF;

  FOR v_i IN 1..14 LOOP
    INSERT INTO public.admission_applications (school_id, reference_code, parent_name, parent_email, parent_phone, relationship, occupation,
                                                address, children, status, admin_notes, reviewed_by, reviewed_at, created_at)
    VALUES (
      v_school, 'DEMO-ADM-' || lpad(v_i::text, 3, '0'),
      (ARRAY['Mrs. Gloria Ebikeme','Mr. Ayo Preowei','Mrs. Hauwa Aliyu','Mr. Tamuno Dikio','Mrs. Rita Okoro','Mr. Kingsley Amadi','Mrs. Joy Ogbonna','Mr. Peter Etete','Mrs. Omolara Bello','Mr. Samuel Udoh','Mrs. Nneka Eze','Mr. Isaac Briggs','Mrs. Patience Alagoa','Mr. Danladi Musa'])[v_i],
      'applicant' || v_i || '@example.com', '0805' || lpad((2000000 + v_i * 913)::text, 7, '0'),
      CASE WHEN v_i % 2 = 0 THEN 'Mother' ELSE 'Father' END,
      (ARRAY['Trader','Civil servant','Nurse','Engineer','Teacher','Contractor','Banker'])[(v_i % 7) + 1],
      (10 + v_i)::text || ' Etegwe Road, Yenagoa',
      jsonb_build_array(
        jsonb_build_object('first_name', (ARRAY['Chioma','Tari','Ebi','Amara','Dubem','Preye','Zara','Tobi'])[(v_i % 8) + 1],
                           'last_name', (ARRAY['Ebikeme','Preowei','Aliyu','Dikio','Okoro','Amadi','Ogbonna','Etete'])[(v_i % 8) + 1],
                           'gender', CASE WHEN v_i % 2 = 0 THEN 'female' ELSE 'male' END,
                           'date_of_birth', to_char(CURRENT_DATE - (2400 + v_i * 190), 'YYYY-MM-DD'),
                           'desired_class', v_classes[(v_i % array_length(v_classes, 1)) + 1],
                           'previous_school', CASE WHEN v_i % 3 = 0 THEN NULL ELSE 'Bright Stars Nursery & Primary' END,
                           'notes', CASE WHEN v_i % 4 = 0 THEN 'Needs school bus service.' END))
        || CASE WHEN v_i % 5 = 0 THEN jsonb_build_array(
             jsonb_build_object('first_name', 'Baby', 'last_name', 'Twin', 'gender', 'female',
                                'desired_class', v_classes[1], 'previous_school', NULL, 'notes', 'Twin sibling of first child.'))
           ELSE '[]'::jsonb END,
      CASE WHEN v_i <= 5 THEN 'pending' WHEN v_i <= 8 THEN 'visit_scheduled' WHEN v_i <= 11 THEN 'approved' ELSE 'rejected' END,
      CASE WHEN v_i <= 5 THEN NULL WHEN v_i <= 8 THEN 'Parent to visit the school office on Tuesday with birth certificate.'
           WHEN v_i <= 11 THEN 'Documents verified. Enrolment completed at the school office.' ELSE 'No vacancy in the requested class this term.' END,
      CASE WHEN v_i > 5 THEN v_admin END,
      CASE WHEN v_i > 5 THEN NOW() - make_interval(days => 20 - v_i) END,
      NOW() - make_interval(days => 28 - v_i * 2)
    )
    ON CONFLICT (reference_code) DO NOTHING;
  END LOOP;
END $$;
