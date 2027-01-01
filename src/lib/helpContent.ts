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
    summary: 'Add one student, and a login for the parent if you like.',
    tab: 'students',
    keywords: 'pupil enrol register admission number sibling guardian',
    steps: [
      'Open Students and tap "Add a student".',
      'Type the name, choose boy or girl, and choose the class. The admission number is filled in for you.',
      'Add the parent’s name and phone number. Add their email too if you want to make a login for them now.',
      'Save. If a login was made, send it to the parent on WhatsApp.',
    ],
  },
  {
    id: 'admin-import-students',
    role: 'admin',
    title: 'Add many students from a file',
    summary: 'Bring in a whole list from Excel or Google Sheets.',
    tab: 'students',
    keywords: 'csv spreadsheet excel bulk upload template import',
    steps: [
      'Open Students, tap the three dots at the top, then choose to add from a file. On a computer, tap "More".',
      'Tap "Download the sheet" and open it.',
      'Fill in your students. Write each class the way it is in the app, such as JSS 1 A. Save the sheet as a CSV file.',
      'Choose the file. The app shows which lines are good and which need fixing. Students already in the app are left out.',
      'Add the good lines. You can download the ones to fix and try them again.',
    ],
  },
  {
    id: 'admin-add-teacher',
    role: 'admin',
    title: 'Add a teacher',
    summary: 'Add one teacher, or up to 20 at once, then give them their classes.',
    tab: 'teachers',
    keywords: 'staff login bulk paste email subject class assign',
    steps: [
      'Open Teachers and tap "Add a teacher". To add many, tap "Add many".',
      'Type their name, email and phone number.',
      'Send them their login on WhatsApp.',
      'Tap the teacher, then "Give a class" to choose the classes and subjects they teach. After that they can enter scores.',
    ],
  },
  {
    id: 'admin-website',
    role: 'admin',
    title: 'Change your school website',
    summary: 'Change the words, photos and colours that visitors see.',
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
    title: 'Choose a form teacher',
    summary: 'The form teacher marks attendance, writes comments and sends you the class results.',
    tab: 'classes',
    keywords: 'class teacher form teacher remarks submit results parent message',
    steps: [
      'Open Teachers from the menu and tap the teacher.',
      'Tap "Give a class" and make them the form teacher of their class.',
      'To change it later, tap the class in Classes.',
      'The form teacher can now mark attendance, message parents in that class and send you the class results.',
    ],
  },
  {
    id: 'admin-setup-fees',
    role: 'admin',
    title: 'Set a fee',
    summary: 'Add a fee such as tuition or PTA levy, and choose who pays it.',
    tab: 'fees',
    keywords: 'tuition books uniform naira fee item category',
    steps: [
      'Open Fees, tap the three dots at the top and choose "Set fees". On a computer, tap "More".',
      'Choose who should get the fee: every student, one part of the school, or one class.',
      'Type what the fee is for and the amount. You can add a date to pay before.',
      'Save. Each student now owes that amount, and parents see it in their app.',
    ],
  },
  {
    id: 'admin-assign-fees',
    role: 'admin',
    title: 'Charge a fee to some classes',
    summary: 'Give a fee to early years, primary, secondary or one class.',
    tab: 'fees',
    keywords: 'bill invoice assign section class creche kg kindergarten nursery primary jss sss',
    steps: [
      'Open Fees, tap the three dots at the top and choose "Set fees".',
      'Under "Who should get this fee?" choose the part of the school, or "One class".',
      'Type the fee and the amount, then save.',
      'Students who join later get the same fee. You can stop that in the same place.',
    ],
  },
  {
    id: 'admin-record-payment',
    role: 'admin',
    title: 'Record a payment',
    summary: 'Save cash, POS or bank transfer payments and make a receipt.',
    tab: 'fees',
    keywords: 'cash transfer pos receipt verify payment paid balance',
    steps: [
      'Open Fees and tap "Record a payment".',
      'Find the student by name.',
      'Type the amount and choose how they paid.',
      'Tap "Save and make receipt". You can send the receipt to the parent on WhatsApp.',
      'When a parent sends a transfer receipt in the app, it waits at the top of Fees. Look at it, then tap "Accept".',
    ],
  },
  {
    id: 'admin-build-timetable',
    role: 'admin',
    title: 'Make a timetable',
    summary: 'The app puts the lessons in place so no teacher is in two classes at once.',
    tab: 'timetable',
    keywords: 'schedule periods clash auto builder weekly timetable',
    steps: [
      'First give teachers their classes and subjects on the Teachers page.',
      'Open Timetable and tap "Make timetables".',
      'Choose the school days, lesson times and breaks.',
      'Check how many lessons each subject has in a week. "Fill in for me" gives you a good start.',
      'Tap "Make the timetables" and look through them. Tap "Share with teachers and parents" when you are happy.',
    ],
  },
  {
    id: 'admin-take-attendance',
    role: 'admin',
    title: 'Check attendance',
    summary: 'See which classes are marked and who is not in school.',
    tab: 'attendance',
    keywords: 'present absent late roll call register daily',
    steps: [
      'Open Attendance from the menu.',
      'Classes with no attendance yet are at the top. Tap "Remind" to send their form teachers a message in the app.',
      'Tap a class to see who is here, or to take attendance yourself if the teacher is away.',
      'To see another day, tap the calendar at the top. "Month report" shows each student for the month.',
    ],
  },
  {
    id: 'admin-publish-results',
    role: 'admin',
    title: 'Send results to parents',
    summary: 'Check each class, then let parents see the report cards.',
    tab: 'academics',
    keywords: 'exams scores report card submit send back publish results',
    steps: [
      'Teachers enter the scores first. You can see who has finished in Results.',
      'The form teacher checks the class, writes comments and sends it to you.',
      'Open Results, tap the exam, then tap a class to see its results and add your comment.',
      'If something is wrong, tap "Send back" and say what to fix.',
      'When all is well, publish. Parents get a message and can open the report cards.',
    ],
  },
  {
    id: 'admin-voice-input',
    role: 'admin',
    title: 'Speak instead of typing',
    summary: 'Fill in forms and scores by voice.',
    tab: 'academics',
    keywords: 'voice microphone speak dictate talk mic scores',
    steps: [
      'Tap any box where you would type words, an amount or a phone number.',
      'Tap the microphone inside the box and speak. Check the words before you save.',
      'For scores, open the score sheet and tap "Read out scores". The app shows each student and you say the score.',
      'If you see no microphone, use the one on your phone’s keyboard. It works in every box.',
    ],
  },
  {
    id: 'admin-invite-parents',
    role: 'admin',
    title: 'Invite parents on WhatsApp',
    summary: 'Send one link that every parent can use to join.',
    tab: 'parents',
    keywords: 'whatsapp invite link parent signup onboarding',
    steps: [
      'Open Parents and tap "Invite links".',
      'Tap "Make an invite link".',
      'Send the link to your parents’ WhatsApp group.',
      'When a parent joins and asks for their child, you get a request on the Parents page. Tap "Accept" if it is right.',
    ],
  },
  {
    id: 'admin-approve-link',
    role: 'admin',
    title: 'Accept a parent’s request',
    summary: 'Check a parent before they see a child’s records.',
    tab: 'parents',
    keywords: 'link request verify guardian approve reject child',
    steps: [
      'Open Parents. Requests are at the top.',
      'Check the parent’s name and phone number against your records.',
      'Tap "Accept" to give them that child, or "Say no" if you do not know them.',
      'If the child is new, "Accept and add child" does both.',
    ],
  },
  {
    id: 'admin-reset-password',
    role: 'admin',
    title: 'Help someone who cannot sign in',
    summary: 'For a teacher or parent who forgot their password.',
    tab: 'approvals',
    keywords: 'login forgot password locked out reset account access',
    steps: [
      'Ask them to tap "I forgot my password" on the sign-in page and type their email.',
      'They get an email with a link to choose a new password. It may be in their spam folder.',
      'If that does not work, open "Who can sign in" from the menu and find them.',
      'Check that their email is right and that they are not turned off.',
    ],
  },

  // ---- TEACHER ----
  {
    id: 'teacher-attendance',
    role: 'teacher',
    title: 'Take attendance',
    summary: 'Mark your class in under a minute.',
    tab: 'attendance',
    keywords: 'roll call present absent late daily register',
    steps: [
      'Open Attendance from the menu.',
      'Choose your class if you have more than one.',
      'Everyone starts as here. Tap a student who is not in school, then choose Absent, Late or Excused.',
      'Tap "Save attendance".',
    ],
  },
  {
    id: 'teacher-homework',
    role: 'teacher',
    title: 'Give homework',
    summary: 'Parents see it in their app and tell you when it is done.',
    tab: 'assignments',
    keywords: 'class homework assignment task due date post',
    steps: [
      'Open Homework and tap "Give homework".',
      'Choose the class and the subject, and write what to do.',
      'Choose the day it is due, then save.',
      'Tap the homework later to see which children have finished.',
    ],
  },
  {
    id: 'teacher-scores',
    role: 'teacher',
    title: 'Enter scores',
    summary: 'Type the test and exam scores. Totals and grades are worked out for you.',
    tab: 'academics',
    keywords: 'ca exam marks grades enter scores draft',
    steps: [
      'Open Scores and choose the exam, class and subject.',
      'Type the first test, second test and exam score for each student.',
      'Tap "Save scores" as often as you like. If your network drops, your scores stay on your phone.',
      'When every score is in, tap "Hand in scores". The form teacher and the school can then use them.',
    ],
  },
  {
    id: 'teacher-voice-input',
    role: 'teacher',
    title: 'Speak instead of typing',
    summary: 'Fill in forms and scores by voice.',
    tab: 'academics',
    keywords: 'voice microphone speak dictate talk mic scores',
    steps: [
      'Tap any box where you would type words, an amount or a phone number.',
      'Tap the microphone inside the box and speak. Check the words before you save.',
      'For scores, open the score sheet and tap "Read out scores". The app shows each student and you say the score.',
      'If you see no microphone, use the one on your phone’s keyboard. It works in every box.',
    ],
  },
  {
    id: 'teacher-submit-results',
    role: 'teacher',
    title: 'Send your class results',
    summary: 'For form teachers: check the class, write comments and send it to the school office.',
    tab: 'class-results',
    keywords: 'form teacher remarks compile submit class results',
    steps: [
      'Open Class results from the menu.',
      'If a score is missing, the page says which teacher to ask. Tap "Check for new scores" when they have finished.',
      'Write a comment for each student. "Fill in comments" writes a first one for you to change.',
      'Tap "Send to the school office". If they send it back, you will see what to fix.',
    ],
  },
  {
    id: 'teacher-message-parent',
    role: 'teacher',
    title: 'Message a parent',
    summary: 'Write to the school office, or to parents in your form class.',
    tab: 'communication',
    keywords: 'chat message parent school office form teacher',
    steps: [
      'Open Messages from the menu.',
      'Choose the school office or a parent.',
      'Write your message and tap "Send".',
      'Only the child’s form teacher and the school office can message a parent.',
    ],
  },

  // ---- PARENT ----
  {
    id: 'parent-add-child',
    role: 'parent',
    title: 'Add my child',
    summary: 'Tell the school your child’s name. You do not need an admission number.',
    tab: 'children',
    keywords: 'link child name surname class approval request',
    steps: [
      'Open My children from the menu and tap "Add a child".',
      'Type your child’s first name and surname as the school knows them.',
      'Tap "Send to the school".',
      'When the school agrees, your child’s attendance, results and fees show in your app.',
    ],
  },
  {
    id: 'parent-results',
    role: 'parent',
    title: 'See results',
    summary: 'Read the report card and save a copy.',
    tab: 'academics',
    keywords: 'report card grades scores download pdf term',
    steps: [
      'If you have more than one child, choose the child at the top.',
      'Open Results.',
      'You see the average, the position and each subject.',
      'Tap "Download report card" to save a copy.',
    ],
  },
  {
    id: 'parent-pay-fees',
    role: 'parent',
    title: 'Pay school fees',
    summary: 'See what you owe, how to pay, and your receipts.',
    tab: 'fees',
    keywords: 'tuition balance pay naira receipt bank transfer',
    steps: [
      'Open Fees. The amount you owe is at the top.',
      'Pay into the school’s bank account shown there, or pay in the app if your school has turned that on.',
      'If you paid by transfer, send a picture of your receipt in the app.',
      'The school checks it. Your new receipt then shows on the same page.',
    ],
  },
  {
    id: 'parent-homework',
    role: 'parent',
    title: 'Say homework is done',
    summary: 'See what is due and tell the teacher when your child finishes.',
    tab: 'assignments',
    keywords: 'homework class homework done confirm due date',
    steps: [
      'Open Homework.',
      'Read what to do and when it is due.',
      'When your child finishes, tap the button that says they have done it. The teacher sees it.',
    ],
  },
  {
    id: 'parent-message-teacher',
    role: 'parent',
    title: 'Message the school',
    summary: 'Write to the school office or your child’s form teacher.',
    tab: 'communication',
    keywords: 'chat contact form teacher school office message',
    steps: [
      'Open Messages.',
      'Choose the school office or the form teacher.',
      'Write your message and tap "Send". The answer shows in the same place.',
    ],
  },
  {
    id: 'parent-install-app',
    role: 'parent',
    title: 'Put the app on your phone',
    summary: 'Open it from your home screen like any other app.',
    tab: 'overview',
    keywords: 'install app home screen android iphone pwa',
    steps: [
      'On Android, open the menu in the app and tap "Install app".',
      'On iPhone, open the app in Safari, tap the Share button, then "Add to Home Screen".',
      'The school’s icon now shows on your phone.',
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
