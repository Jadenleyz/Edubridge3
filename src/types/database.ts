export type UserRole = 'super_admin' | 'school_admin' | 'sub_admin' | 'teacher' | 'parent';

export interface GradeBand {
  grade: string;
  min: number;
  max: number;
  remark: string;
}

export interface School {
  id: string;
  name: string;
  short_name?: string | null;
  slug: string;
  domain?: string | null;
  motto: string | null;
  school_type: 'primary' | 'secondary' | 'combined';
  email: string | null;
  phone: string | null;
  whatsapp?: string | null;
  address: string | null;
  state: string | null;
  country: string | null;
  logo_url: string | null;
  hero_image_url?: string | null;
  /** Public website content; read it through sanitizeSiteConfig(). */
  site_config?: unknown;
  levels?: Array<'creche' | 'prenursery' | 'kg' | 'nursery' | 'primary' | 'jss' | 'sss'>;
  exam_names?: string | null;
  term_count?: number;
  onboarding_completed?: boolean;
  is_active: boolean;
  created_at: string;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  is_active: boolean;
}

export interface SchoolMembership {
  id: string;
  school_id: string;
  user_id: string;
  role: UserRole;
  status: 'active' | 'inactive' | 'pending' | 'rejected';
  created_at?: string;
  school?: School;
  profile?: Profile;
}

export type ThemeFontPairing = 'geometric' | 'editorial' | 'modern';
export type ThemeCornerStyle = 'sharp' | 'balanced' | 'soft';

export interface SchoolThemeConfig {
  theme_preset: string;
  brand_primary: string;
  brand_accent: string;
  font_pairing: ThemeFontPairing;
  corner_style: ThemeCornerStyle;
}

export interface SchoolSettings {
  id: string;
  school_id: string;
  currency_code: string;
  currency_symbol: string;
  ca_weight: number;
  exam_weight: number;
  pass_mark: number;
  show_class_rankings: boolean;
  auto_notify_absence: boolean;
  auto_notify_results: boolean;
  auto_notify_fees: boolean;
  grading_scale: GradeBand[];
  bank_name: string | null;
  bank_account_name: string | null;
  bank_account_number: string | null;
  online_payments_enabled?: boolean;
  theme_preset?: string;
  brand_primary?: string;
  brand_accent?: string;
  font_pairing?: ThemeFontPairing;
  corner_style?: ThemeCornerStyle;
  setup_progress?: SetupProgressState | null;
  timetable_config?: TimetableConfig | null;
}

export interface FixedSlot {
  id: string;
  name: string;
  start: string;
  end: string;
  days: number[];
}

export interface TimetableConfig {
  days?: number[];
  start?: string;
  length?: number;
  count?: number;
  fridayCount?: number;
  breaks?: Array<{ after: number; minutes: number }>;
  fixedSlots?: FixedSlot[];
}

export interface SetupProgressState {
  confirmed_steps?: string[];
  skipped_steps?: string[];
  dismissed_at?: string | null;
  completed_at?: string | null;
}

export interface AcademicSession {
  id: string;
  school_id: string;
  name: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
}

export interface Term {
  id: string;
  school_id: string;
  session_id: string;
  name: string;
  term_order: number;
  start_date: string;
  end_date: string;
  is_current: boolean;
}

export interface SchoolClass {
  id: string;
  school_id: string;
  name: string;
  level_category: 'nursery' | 'primary' | 'jss' | 'sss';
  level_order: number;
  arm: string;
  class_teacher_id: string | null;
  capacity: number;
  teacher?: Teacher | null;
}

export interface Subject {
  id: string;
  school_id: string;
  name: string;
  code: string;
  level_category: 'all' | 'nursery' | 'primary' | 'jss' | 'sss';
  is_core: boolean;
}

export interface Teacher {
  id: string;
  school_id: string;
  user_id: string | null;
  staff_number: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  qualification: string | null;
  specialization: string | null;
  employment_date: string | null;
  is_active: boolean;
  avatar_url: string | null;
}

export interface TeacherAssignment {
  id: string;
  school_id: string;
  teacher_id: string;
  class_id: string;
  subject_id: string | null;
  is_class_teacher: boolean;
  schedule_summary: string | null;
  class?: SchoolClass;
  subject?: Subject;
  teacher?: Teacher;
}

export interface Student {
  id: string;
  school_id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  middle_name: string | null;
  gender: 'male' | 'female';
  date_of_birth: string | null;
  blood_group: string | null;
  address: string | null;
  state_of_origin: string | null;
  current_class_id: string | null;
  photo_url: string | null;
  guardian_name: string | null;
  guardian_phone: string | null;
  guardian_email: string | null;
  status: 'active' | 'archived' | 'graduated' | 'transferred';
  admission_date: string;
  class?: SchoolClass | null;
}

export interface ParentRecord {
  id: string;
  school_id: string;
  user_id: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  occupation: string | null;
  address: string | null;
  is_active: boolean;
}

export interface AttendanceRecord {
  id: string;
  school_id: string;
  student_id: string;
  class_id: string;
  term_id: string | null;
  attendance_date: string;
  status: 'present' | 'absent' | 'late' | 'excused';
  remarks: string | null;
  period_label?: string | null;
  marked_by: string | null;
  is_submitted: boolean;
  updated_at?: string;
  student?: Student;
}

export interface Assignment {
  id: string;
  school_id: string;
  class_id: string;
  subject_id: string;
  teacher_id: string;
  term_id: string | null;
  title: string;
  instructions: string;
  due_date: string;
  max_score: number;
  attachment_url: string | null;
  status: 'draft' | 'published' | 'closed';
  class?: SchoolClass;
  subject?: Subject;
  teacher?: Teacher;
}

export interface AssignmentSubmission {
  id: string;
  school_id: string;
  assignment_id: string;
  student_id: string;
  submission_text: string | null;
  attachment_url: string | null;
  score: number | null;
  teacher_feedback: string | null;
  status: 'pending' | 'submitted' | 'graded' | 'late';
  submitted_at: string;
  graded_at: string | null;
  student?: Student;
}

export interface Examination {
  id: string;
  school_id: string;
  session_id: string;
  term_id: string;
  title: string;
  start_date: string | null;
  end_date: string | null;
  status: 'upcoming' | 'ongoing' | 'grading' | 'published';
  results_published: boolean;
}

export interface StudentScore {
  id: string;
  school_id: string;
  examination_id: string;
  student_id: string;
  class_id: string;
  subject_id: string;
  ca1_score: number;
  ca2_score: number;
  exam_score: number;
  total_score: number;
  grade: string | null;
  remark: string | null;
  teacher_comment: string | null;
  is_submitted: boolean;
  updated_at?: string;
  student?: Student;
  subject?: Subject;
}

export interface ReportCard {
  id: string;
  school_id: string;
  examination_id: string;
  student_id: string;
  class_id: string;
  term_id: string;
  total_obtained: number;
  average_score: number;
  class_position: number | null;
  total_students_in_class: number | null;
  class_teacher_remark: string | null;
  principal_remark: string | null;
  is_published: boolean;
  published_at: string | null;
  student?: Student;
  class?: SchoolClass;
  examination?: Examination;
}

export interface FeeCategory {
  id: string;
  school_id: string;
  name: string;
  description: string | null;
  default_amount: number;
  is_mandatory: boolean;
}

export interface StudentFee {
  id: string;
  school_id: string;
  student_id: string;
  class_id: string | null;
  term_id: string;
  fee_category_id: string;
  amount_due: number;
  amount_paid: number;
  due_date: string | null;
  status: 'unpaid' | 'partial' | 'paid' | 'waived';
  last_reminded_at?: string | null;
  reminder_count?: number;
  created_at?: string;
  student?: Student;
  fee_category?: FeeCategory;
  term?: Term;
}

export interface PaymentRecord {
  id: string;
  school_id: string;
  student_fee_id: string;
  student_id: string;
  amount: number;
  currency: string;
  payment_method: 'flutterwave' | 'paystack' | 'bank_transfer' | 'cash' | 'pos';
  reference: string;
  gateway_transaction_id: string | null;
  receipt_number: string;
  verification_status: 'pending' | 'verified' | 'failed' | 'reversed';
  paid_by_name: string | null;
  notes: string | null;
  paid_at: string;
  verified_at: string | null;
  student?: Student;
}

export interface Announcement {
  id: string;
  school_id: string;
  author_id: string;
  target_audience: 'all' | 'teachers' | 'parents' | 'class';
  target_class_id: string | null;
  title: string;
  body: string;
  priority: 'normal' | 'important' | 'urgent';
  published_at: string;
}

export interface MessageRecord {
  id: string;
  school_id: string;
  sender_id: string;
  recipient_id: string;
  student_id: string | null;
  subject: string;
  body: string;
  is_read: boolean;
  created_at: string;
  sender?: Profile;
  recipient?: Profile;
}

export interface NotificationRecord {
  id: string;
  school_id: string;
  user_id: string;
  category: 'announcement' | 'absence' | 'result' | 'assignment' | 'fee' | 'event' | 'message';
  title: string;
  message: string;
  link_path: string | null;
  is_read: boolean;
  created_at: string;
}

export interface SchoolEvent {
  id: string;
  school_id: string;
  title: string;
  description: string | null;
  event_type: 'event' | 'examination' | 'holiday' | 'pta' | 'sports';
  start_at: string;
  end_at: string;
  location: string | null;
  audience: 'all' | 'teachers' | 'parents';
}

export type LessonPlanStatus = 'draft' | 'submitted' | 'approved';

export interface LessonNote {
  id: string;
  school_id: string;
  teacher_id: string;
  class_id: string;
  subject_id: string;
  term_id: string | null;
  week_number: number;
  duration_minutes?: number;
  topic: string;
  objectives: string | null;
  content: string;
  resources?: string | null;
  assessment?: string | null;
  material_url: string | null;
  scheduled_for: string | null;
  status?: LessonPlanStatus;
  ai_generated?: boolean;
  ai_reviewed?: boolean;
  reviewer_comment?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  timetable_slot_id?: string | null;
  created_at?: string;
  updated_at?: string;
  class?: SchoolClass;
  subject?: Subject;
  teacher?: Teacher;
}

export interface AdmissionChild {
  first_name: string;
  last_name: string;
  gender: 'male' | 'female';
  date_of_birth: string | null;
  desired_class: string;
  previous_school: string | null;
  notes: string | null;
}

export interface AdmissionApplication {
  id: string;
  school_id: string;
  reference_code: string;
  parent_name: string;
  parent_email: string;
  parent_phone: string;
  relationship: string;
  occupation: string | null;
  address: string | null;
  children: AdmissionChild[];
  status: 'pending' | 'visit_scheduled' | 'approved' | 'rejected';
  admin_notes: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TimetableSlot {
  id: string;
  school_id: string;
  class_id: string;
  subject_id: string;
  teacher_id: string | null;
  day_of_week: 1 | 2 | 3 | 4 | 5;
  period_index: number;
  start_time: string;
  end_time: string;
  room: string | null;
  status?: 'draft' | 'published';
  created_at?: string;
  updated_at?: string;
  class?: SchoolClass;
  subject?: Subject;
  teacher?: Teacher | null;
}

export interface PaymentProof {
  id: string;
  school_id: string;
  student_fee_id: string;
  student_id: string;
  parent_id: string | null;
  submitted_by: string;
  reference: string;
  amount_claimed: number;
  amount_recorded: number | null;
  proof_path: string;
  proof_file_name: string | null;
  proof_mime_type: string | null;
  note: string | null;
  status: 'pending' | 'approved' | 'rejected';
  rejection_reason: string | null;
  payment_id: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at?: string;
  student?: Student;
  student_fee?: StudentFee;
  submitter?: Profile;
}

export interface FeeReminderLog {
  id: string;
  school_id: string;
  student_fee_id: string;
  student_id: string;
  channel: 'in_app' | 'whatsapp' | 'both';
  sent_by: string | null;
  message: string | null;
  created_at: string;
}

export interface ParentInvitation {
  id: string;
  school_id: string;
  token: string;
  label: string;
  expires_at: string;
  max_uses: number | null;
  use_count: number;
  revoked_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at?: string;
}

export interface ParentInvitationUse {
  id: string;
  invitation_id: string;
  school_id: string;
  user_id: string | null;
  parent_id: string | null;
  full_name: string;
  email: string;
  phone: string;
  created_at: string;
}

export interface GuardianLinkRequest {
  id: string;
  school_id: string;
  parent_id: string;
  user_id: string;
  student_id: string | null;
  admission_number: string;
  first_name?: string | null;
  surname: string;
  requested_class_id?: string | null;
  requested_gender?: 'male' | 'female' | null;
  is_new_student?: boolean;
  relationship: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_notes: string | null;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at?: string;
  parent?: ParentRecord | null;
  student?: Student | null;
  requested_class?: { name: string; arm: string } | null;
}


