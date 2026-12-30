export type HelpRole = 'admin' | 'teacher' | 'parent';

export interface HelpArticle {
  id: string;
  role: HelpRole;
  title: string;
  summary: string;
  tab: string;
  keywords: string;
  steps: string[];
}

export const HELP_ARTICLES: HelpArticle[] = [
  // ---- ADMIN ----
  {
    id: 'admin-add-student',
    role: 'admin',
    title: 'Add a student',
    summary: 'Register one pupil and optionally create their parent login.',
    tab: 'students',
    keywords: 'pupil enrol register admission number sibling guardian',
    steps: [
      'Open Students from the menu and tap "Add student".',
      'Enter the pupil’s name, gender, and class. An admission number is suggested automatically.',
      'Add the parent’s name, phone number, and email if you want to create their portal login right away.',
      'Tap "Save student" and share the temporary login on WhatsApp if one was created.',
    ],
  },
  {
    id: 'admin-import-students',
    role: 'admin',
    title: 'Import students from CSV',
    summary: 'Upload many pupils at once from Excel or Google Sheets.',
    tab: 'students',
    keywords: 'csv spreadsheet excel bulk upload template import',
    steps: [
      'Open Students, tap "More actions", then choose "Import students (CSV)".',
      'Tap "Download template" to get the ready-made sheet with sample rows.',
      'Fill in your pupils using matching class names (for example JSS 1 A) and save as CSV.',
      'Upload the file and review valid vs invalid rows. Anything that already exists is skipped automatically.',
      'Tap "Import valid rows" and download any error sheet if you need to fix rows later.',
    ],
  },
  {
    id: 'admin-add-teacher',
    role: 'admin',
    title: 'Add a teacher and assign classes and subjects',
    summary: 'Create staff logins individually or up to 20 at once.',
    tab: 'teachers',
    keywords: 'staff login bulk paste email subject class assign',
    steps: [
      'Open Teachers and tap "Add teacher" or "Add several teachers".',
      'For bulk adding, paste lines of Name, Email, Phone (up to 20 lines) and create accounts.',
      'Copy, download, or send each teacher’s temporary password on WhatsApp.',
      'Tap "Assign classes and subjects" beside each teacher so they can take attendance and enter scores.',
    ],
  },
  {
    id: 'admin-website',
    role: 'admin',
    title: 'Change your school website',
    summary: 'Edit the pages, words, photos and colours that visitors see.',
    tab: 'website',
    keywords: 'public site homepage gallery news photos pages menu admissions open close notice banner facebook',
    steps: [
      'Open Website from the menu.',
      'Tap a page to change its name, words or photos. Use the arrows to move it in the menu, or the switch to hide it.',
      'School life and News stay hidden until you add something to them.',
      'Tap "Preview" to see your changes. Visitors do not see them yet.',
      'Tap "Publish" to put the changes on your website.',
    ],
  },
  {
    id: 'admin-form-teacher',
    role: 'admin',
    title: 'Set a form teacher',
    summary: 'Choose which teacher owns each class’s parent chat and results submission.',
    tab: 'classes',
    keywords: 'class teacher form teacher remarks submit results parent message',
    steps: [
      'Open Classes from the menu.',
      'Find the class (for example JSS 2 A) and tap Edit.',
      'Choose a teacher in the "Form teacher" dropdown and save.',
      'That teacher can now message parents in that class, write report card remarks, and submit class results to you.',
    ],
  },
  {
    id: 'admin-setup-fees',
    role: 'admin',
    title: 'Set up fees',
    summary: 'Create fee items like tuition, books, or uniform in ₦.',
    tab: 'fees',
    keywords: 'tuition books uniform naira fee item category',
    steps: [
      'Open Fees & Payments from the menu.',
      'Create each fee item (e.g. Tuition, Uniform, Exam Fee) with its default amount in ₦.',
      'Mark whether the item is compulsory or optional.',
      'Once created, assign those fee items to classes or sections.',
    ],
  },
  {
    id: 'admin-assign-fees',
    role: 'admin',
    title: 'Assign fees by section',
    summary: 'Bill early years (Crèche to Nursery), Primary, or Secondary students in one go.',
    tab: 'fees',
    keywords: 'bill invoice assign section class creche kg kindergarten nursery primary jss sss',
    steps: [
      'Open Fees & Payments and go to the assign section.',
      'Select the fee item, the active term, and the section or class.',
      'Confirm the amount in ₦ and optional due date.',
      'Tap Assign. Every active student in the selected classes gets an invoice immediately.',
    ],
  },
  {
    id: 'admin-record-payment',
    role: 'admin',
    title: 'Record a payment',
    summary: 'Log cash, POS, or bank transfer payments and issue a receipt.',
    tab: 'fees',
    keywords: 'cash transfer pos receipt verify payment paid balance',
    steps: [
      'Open Fees & Payments and search for the student.',
      'Tap "Record payment" beside their outstanding invoice.',
      'Enter the amount paid in ₦, payment method (cash, bank transfer, POS), and date.',
      'Save to generate a receipt you can print or share with the parent on WhatsApp.',
    ],
  },
  {
    id: 'admin-build-timetable',
    role: 'admin',
    title: 'Build a timetable',
    summary: 'Create weekly lesson schedules without teacher clashes.',
    tab: 'timetable',
    keywords: 'schedule periods clash auto builder weekly timetable',
    steps: [
      'Make sure teachers are assigned to subjects and classes first.',
      'Open Timetable and tap the Auto-builder.',
      'Choose your school days, period length, and break time.',
      'Generate the schedule. The system checks automatically so no teacher is booked in two classes at once.',
    ],
  },
  {
    id: 'admin-take-attendance',
    role: 'admin',
    title: 'Take attendance',
    summary: 'Check daily attendance registers across all classes.',
    tab: 'attendance',
    keywords: 'present absent late roll call register daily',
    steps: [
      'Open Attendance from the menu.',
      'Pick a class and date to see who is marked present, late, or absent.',
      'You can mark or update attendance yourself if a teacher is away.',
      'Save changes so parents and overview figures stay up to date.',
    ],
  },
  {
    id: 'admin-publish-results',
    role: 'admin',
    title: 'Publish results',
    summary: 'Review form teachers’ submitted classes and release report cards to parents.',
    tab: 'academics',
    keywords: 'exams scores report card submit send back publish results',
    steps: [
      'Subject teachers enter CA and exam scores first.',
      'Each class’s form teacher reviews the compiled class sheet, adds remarks, and submits it to you.',
      'Open Academics & Exams and check the "Class submissions" list.',
      'Tap "Review" to inspect a class or add the principal’s remark, or "Send back" with a note if changes are needed.',
      'Tap "Publish class" or "Publish all submitted classes" to release results and notify parents.',
    ],
  },
  {
    id: 'admin-invite-parents',
    role: 'admin',
    title: 'Invite parents on WhatsApp',
    summary: 'Share one safe link so parents can join and link their children.',
    tab: 'parents',
    keywords: 'whatsapp invite link parent signup onboarding',
    steps: [
      'Open Parents and go to the Invites section.',
      'Create a reusable invitation link with an optional expiry date or limit.',
      'Tap "Share on WhatsApp" to post the message in your school parent group.',
      'When parents sign up, approve their child-link requests so they can see their child’s records.',
    ],
  },
  {
    id: 'admin-approve-link',
    role: 'admin',
    title: 'Approve a child-link request',
    summary: 'Verify a parent before granting access to a pupil’s records.',
    tab: 'parents',
    keywords: 'link request verify guardian approve reject child',
    steps: [
      'Open Parents and switch to the Requests section.',
      'Check the parent’s name, phone number, and the admission number + surname they entered.',
      'Confirm they match your school records.',
      'Tap Approve to link the child immediately, or Reject with a short note.',
    ],
  },
  {
    id: 'admin-reset-password',
    role: 'admin',
    title: 'Reset someone’s password',
    summary: 'Help a teacher or parent who cannot sign in.',
    tab: 'approvals',
    keywords: 'login forgot password locked out reset account access',
    steps: [
      'First ask the person to tap "Forgot password?" on the login screen using their registered email.',
      'If they need help checking their email or account status, open User Access.',
      'Confirm their account is marked Active and matches the correct email address.',
      'If needed, ask them to check spam/junk mail for the reset link sent by the portal.',
    ],
  },

  // ---- TEACHER ----
  {
    id: 'teacher-attendance',
    role: 'teacher',
    title: 'Take attendance',
    summary: 'Mark your class register in under a minute on your phone.',
    tab: 'attendance',
    keywords: 'roll call present absent late daily register',
    steps: [
      'Open Attendance from the menu.',
      'Choose your class and today’s date.',
      'Tap "Mark all present", then tap any absent or late pupils to switch their status.',
      'Tap Save register to submit.',
    ],
  },
  {
    id: 'teacher-homework',
    role: 'teacher',
    title: 'Post homework',
    summary: 'Share class homework and track due dates with parents.',
    tab: 'assignments',
    keywords: 'class homework assignment task due date post',
    steps: [
      'Open Homework from the menu.',
      'Tap "New homework", pick the class and subject, and enter clear instructions.',
      'Set the due date and publish.',
      'Parents see it on their dashboard and can confirm once their child completes it.',
    ],
  },
  {
    id: 'teacher-scores',
    role: 'teacher',
    title: 'Enter scores',
    summary: 'Save CA and exam scores quickly — drafts work even if network drops.',
    tab: 'academics',
    keywords: 'ca exam marks grades enter scores draft',
    steps: [
      'Open Enter Scores and choose the examination, class, and subject.',
      'Type CA1, CA2, and Exam scores for each student.',
      'Your entries auto-save locally if your internet blinks.',
      'Tap Save / Submit once all scores for that subject are ready.',
    ],
  },
  {
    id: 'teacher-submit-results',
    role: 'teacher',
    title: 'Submit class results (form teacher)',
    summary: 'Review compiled totals, add remarks, and send your class to the admin.',
    tab: 'class-results',
    keywords: 'form teacher remarks compile submit class results',
    steps: [
      'Open Class Results (visible only to form teachers).',
      'Check the results sheet and any missing-scores banner so you can follow up with subject teachers.',
      'Tap "Refresh" after any missing scores are entered.',
      'Write a short remark for each student (you can tap editable suggestion chips) — remarks save automatically when you leave each box.',
      'Tap "Submit to admin". Your class locks for review until the admin publishes or sends it back with a note.',
    ],
  },
  {
    id: 'teacher-message-parent',
    role: 'teacher',
    title: 'Message a parent',
    summary: 'Chat with the School Office or parents in your form class.',
    tab: 'communication',
    keywords: 'chat message parent school office form teacher',
    steps: [
      'Open Messages from the menu.',
      'Tap "New message" and pick the School Office or a parent in your form class.',
      'Write your message and tap Send.',
      'Note: parents can only be messaged by their child’s form teacher and school admins.',
    ],
  },

  // ---- PARENT ----
  {
    id: 'parent-add-child',
    role: 'parent',
    title: 'Add my child',
    summary: 'Request a link to your child using their name. No admission number needed.',
    tab: 'children',
    keywords: 'link child name surname class approval request',
    steps: [
      'Open My Children from the menu.',
      'Enter your child’s first name and surname as the school knows them. Choose their class if you are asked to.',
      'Tap Send request.',
      'The school office will verify and approve your request, then your child’s records appear here.',
    ],
  },
  {
    id: 'parent-results',
    role: 'parent',
    title: 'See results',
    summary: 'Check published term scores and download PDF report cards.',
    tab: 'academics',
    keywords: 'report card grades scores download pdf term',
    steps: [
      'Select your child at the top (or view all children).',
      'Open Results from the menu.',
      'Tap View report card to read scores, position, and teacher remarks.',
      'Tap Download PDF on the report card to save a copy.',
    ],
  },
  {
    id: 'parent-pay-fees',
    role: 'parent',
    title: 'Pay fees',
    summary: 'Check balances in ₦, see bank details, and download receipts.',
    tab: 'fees',
    keywords: 'tuition balance pay naira receipt bank transfer',
    steps: [
      'Open Fees & Payments from the menu.',
      'Check each unpaid or partial fee balance for the current term.',
      'Pay online if enabled, or transfer to the school bank account shown on the page and keep your reference.',
      'Once verified, tap any payment to download your receipt.',
    ],
  },
  {
    id: 'parent-homework',
    role: 'parent',
    title: 'Confirm homework',
    summary: 'See what is due and let the school know your child completed it.',
    tab: 'assignments',
    keywords: 'homework class homework done confirm due date',
    steps: [
      'Open Homework from the menu.',
      'Read the subject, instructions, and due date for each task.',
      'Once your child finishes, tap "Mark done" to confirm.',
    ],
  },
  {
    id: 'parent-message-teacher',
    role: 'parent',
    title: 'Message the form teacher',
    summary: 'Contact the School Office or your child’s form teacher safely.',
    tab: 'communication',
    keywords: 'chat contact form teacher school office message',
    steps: [
      'Open Messages from the menu.',
      'Tap the School Office card or your child’s form teacher card.',
      'Type your question and send. If your child’s class does not have a form teacher yet, message the School Office.',
    ],
  },
  {
    id: 'parent-install-app',
    role: 'parent',
    title: 'Install the app',
    summary: 'Put the portal icon on your phone home screen for quick access.',
    tab: 'overview',
    keywords: 'install app home screen android iphone pwa',
    steps: [
      'On Android (Chrome): tap the "Install app" button in the menu or browser banner.',
      'On iPhone (Safari): tap the Share icon at the bottom of the screen, then choose "Add to Home Screen".',
      'Tap Add — the school portal opens like a regular app with one tap.',
    ],
  },
];

export function getHelpForRole(role: HelpRole): HelpArticle[] {
  return HELP_ARTICLES.filter((a) => a.role === role);
}

export function getHelpById(id: string | null | undefined): HelpArticle | undefined {
  if (!id) return undefined;
  return HELP_ARTICLES.find((a) => a.id === id);
}
