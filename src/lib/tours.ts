export type TourRole = 'admin' | 'teacher' | 'parent';

export interface TourStep {
  id: string;
  target: string; // matches [data-tour="..."]
  title: string;
  body: string;
  highlights?: string[];
  tab?: string;
  actionLabel?: string;
  mobileHint?: string;
  onlyIfFormTeacher?: boolean;
}

export const TOUR_KEYS: Record<TourRole, string> = {
  admin: 'admin-intro-v2',
  teacher: 'teacher-intro-v2',
  parent: 'parent-intro-v2',
};

export const ROLE_TOURS: Record<TourRole, TourStep[]> = {
  admin: [
    {
      id: 'setup-guide',
      target: 'setup-guide',
      title: '1. Your setup guide',
      body: 'Do the next task shown here. It ticks itself off once you save.',
      tab: 'overview',
      actionLabel: 'Go to Overview',
    },
    {
      id: 'classes',
      target: 'nav-classes',
      title: '2. Classes',
      body: 'Check your classes and give each one a form teacher.',
      tab: 'classes',
      actionLabel: 'Open Classes',
      mobileHint: 'Find Classes inside the Menu (☰) or More tab.',
    },
    {
      id: 'teachers',
      target: 'nav-teachers',
      title: '3. Teachers',
      body: 'Add a teacher, then send their invite on WhatsApp.',
      tab: 'teachers',
      actionLabel: 'Open Teachers',
      mobileHint: 'Find Teachers inside the Menu (☰) or More tab.',
    },
    {
      id: 'students',
      target: 'nav-students',
      title: '4. Students and parents',
      body: 'See your students here. Parents add their own children after joining.',
      tab: 'students',
      actionLabel: 'Open Students',
      mobileHint: 'Tap Students in the bottom bar on phones.',
    },
    {
      id: 'attendance',
      target: 'nav-attendance',
      title: '5. Daily attendance registers',
      body: 'Everyone starts as Present. Tap only those absent or late, then save.',
      tab: 'attendance',
      actionLabel: 'Open Attendance',
      mobileHint: 'Tap Attendance in the bottom bar on phones.',
    },
    {
      id: 'timetable',
      target: 'nav-timetable',
      title: '6. Build weekly timetables',
      body: 'Choose subjects and teachers, check the warnings, then create the timetable.',
      tab: 'timetable',
      actionLabel: 'Open Timetable',
      mobileHint: 'Find Timetable inside the Menu (☰) or More tab.',
    },
    {
      id: 'academics',
      target: 'nav-academics',
      title: '7. Exams & the results workflow',
      body: 'Teachers enter scores, form teachers check them, then you publish.',
      tab: 'academics',
      actionLabel: 'Open Academics',
      mobileHint: 'Find Academics & Exams inside the Menu (☰) or More tab.',
    },
    {
      id: 'fees',
      target: 'nav-fees',
      title: '8. Fees, invoices & ₦ receipts',
      body: 'Add a fee, choose who pays, then record payments here.',
      tab: 'fees',
      actionLabel: 'Open Fees',
      mobileHint: 'Tap Fees in the bottom bar on phones.',
    },
    {
      id: 'messages',
      target: 'nav-communication',
      title: '9. Messages & announcements',
      body: 'Message one person, or post news for the whole school.',
      tab: 'communication',
      actionLabel: 'Open Messages',
      mobileHint: 'Find Messages inside the Menu (☰) or More tab.',
    },
    {
      id: 'help',
      target: 'help-button',
      title: '10. Help center anytime',
      body: 'Tap ? at the top for help or to watch this tour again.',
    },
  ],
  teacher: [
    {
      id: 'overview',
      target: 'nav-overview',
      title: '1. Your daily overview',
      body: 'See your assigned classes, total students, today’s attendance count, open homework, and school announcements at a glance.',
      highlights: [
        'If your classes aren’t assigned yet, tap "Message School Office" right from Overview',
        'Check the bell icon for reminders about unmarked registers or missing scores',
      ],
      tab: 'overview',
      actionLabel: 'Go to Overview',
    },
    {
      id: 'attendance',
      target: 'nav-attendance',
      title: '2. Take daily attendance',
      body: 'Pick your class and date, mark only students who are late or absent, and submit the register.',
      highlights: [
        'Students start marked Present so roll call takes less than a minute',
        'Save a draft first if you need to finish marking later',
      ],
      tab: 'attendance',
      actionLabel: 'Open Attendance',
      mobileHint: 'Tap Attendance in the bottom bar on phones.',
    },
    {
      id: 'homework',
      target: 'nav-assignments',
      title: '3. Post class homework',
      body: 'Share short, clear homework tasks with due dates so parents know what to help their child complete at home.',
      highlights: [
        'Parents tap "Confirm done" once their child finishes',
        'Track how many families confirmed right on each homework card',
      ],
      tab: 'assignments',
      actionLabel: 'Open Homework',
      mobileHint: 'Tap Homework in the bottom bar on phones.',
    },
    {
      id: 'scores',
      target: 'nav-academics',
      title: '4. Enter CA & exam scores',
      body: 'Choose an exam, class, and subject, then type CA1 (20), CA2 (20), and Exam (60). Totals and grades calculate automatically.',
      highlights: [
        'Drafts auto-save on your phone or computer if your network drops',
        'Submit final scores when finished so the form teacher can compile results',
      ],
      tab: 'academics',
      actionLabel: 'Open Enter Scores',
      mobileHint: 'Find Enter Scores inside the Menu (☰) or More tab.',
    },
    {
      id: 'class-results',
      target: 'nav-class-results',
      title: '5. Form teacher: Class Results',
      body: 'Because you are a form teacher, you compile your class’s full result sheet before the admin can publish to parents.',
      highlights: [
        'Check averages, positions, and subject totals once teachers finish entering scores',
        'Add your class teacher remark for each student, then submit to the admin',
      ],
      tab: 'class-results',
      actionLabel: 'Open Class Results',
      mobileHint: 'Find Class Results inside the Menu (☰) or More tab.',
      onlyIfFormTeacher: true,
    },
    {
      id: 'timetable',
      target: 'nav-timetable',
      title: 'Weekly timetable',
      body: 'Switch between your own teaching periods and the full timetable for any class you teach.',
      highlights: ['Export or print your weekly schedule anytime'],
      tab: 'timetable',
      actionLabel: 'Open Timetable',
      mobileHint: 'Find Timetable inside the Menu (☰) or More tab.',
    },
    {
      id: 'messages',
      target: 'nav-communication',
      title: 'Messages with office & parents',
      body: 'Contact the School Office anytime. If you are a form teacher, you can also chat directly with parents in your class.',
      highlights: ['Reply threads stay organised by class and child'],
      tab: 'communication',
      actionLabel: 'Open Messages',
      mobileHint: 'Tap Messages in the bottom bar on phones.',
    },
    {
      id: 'help',
      target: 'help-button',
      title: 'Help center anytime',
      body: 'Tap the ? button in the header to read short teacher guides, replay this tour, or contact support on WhatsApp.',
    },
  ],
  parent: [
    {
      id: 'child-switcher',
      target: 'child-switcher',
      title: '1. Switch between your children',
      body: 'If more than one child is linked to your account, tap any child card here to focus on them, or tap "All children" for a family summary.',
      highlights: ['You can add another child anytime from My Children using their admission number'],
      tab: 'overview',
      actionLabel: 'Go to Overview',
    },
    {
      id: 'results',
      target: 'nav-academics',
      title: '2. Results & PDF report cards',
      body: 'Once the school publishes a term’s results, open your child’s report card to review scores, teacher remarks, and grades.',
      highlights: [
        'Download clean PDF report cards to keep on your phone',
        'Share results directly on WhatsApp in one tap',
      ],
      tab: 'academics',
      actionLabel: 'Open Results',
      mobileHint: 'Tap Results in the bottom bar on phones.',
    },
    {
      id: 'attendance',
      target: 'nav-attendance',
      title: '3. Daily attendance updates',
      body: 'See when your child was marked present, late, or absent and track their term attendance rate.',
      highlights: ['You also get a notification if your child is marked absent'],
      tab: 'attendance',
      actionLabel: 'Open Attendance',
      mobileHint: 'Find Attendance inside the Menu (☰) or More tab.',
    },
    {
      id: 'fees',
      target: 'nav-fees',
      title: '4. School fees & ₦ receipts',
      body: 'Check current term balances in ₦, see what each fee item covers, and keep every verified payment receipt.',
      highlights: [
        'Download or share official PDF receipts on WhatsApp',
        'Pay online securely when your school enables online payments',
      ],
      tab: 'fees',
      actionLabel: 'Open Fees',
      mobileHint: 'Tap Fees in the bottom bar on phones.',
    },
    {
      id: 'homework',
      target: 'nav-assignments',
      title: '5. Homework & confirmations',
      body: 'Check new class homework and due dates so nothing gets missed on school nights.',
      highlights: ['Tap "Confirm done" once your child finishes to let the teacher know'],
      tab: 'assignments',
      actionLabel: 'Open Homework',
      mobileHint: 'Find Homework inside the Menu (☰) or More tab.',
    },
    {
      id: 'timetable',
      target: 'nav-timetable',
      title: '6. Weekly class timetable',
      body: 'Check which subjects your child has each day so books and uniforms are packed ahead of time.',
      tab: 'timetable',
      actionLabel: 'Open Timetable',
      mobileHint: 'Find Timetable inside the Menu (☰) or More tab.',
    },
    {
      id: 'messages',
      target: 'nav-communication',
      title: '7. Message teachers & school office',
      body: 'Send direct messages to the School Office or your child’s form teacher without waiting for a phone call.',
      highlights: ['New replies also show under the bell icon at the top of the screen'],
      tab: 'communication',
      actionLabel: 'Open Messages',
      mobileHint: 'Tap Messages in the bottom bar on phones.',
    },
    {
      id: 'install',
      target: 'install-app',
      title: '8. Install the app on your phone',
      body: 'Add the school portal to your home screen for one-tap access and faster updates, without using app store space.',
      highlights: ['Tap the ? Help button anytime to replay this tour or get WhatsApp support'],
      mobileHint: 'Find "Install app" inside the Menu (☰) or More tab.',
    },
  ],
};

export function triggerReplayTour() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('edubridge:replay-tour'));
}
