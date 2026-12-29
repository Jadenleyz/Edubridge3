import type { HelpRole } from './helpContent';

export type TourRole = 'admin' | 'teacher' | 'parent';

export interface TourStep {
  id: string;
  target: string; // matches [data-tour="..."]
  title: string;
  body: string;
  tab: string;
  /** The page's name in the menu, used to tell people how to find it again. */
  pageName: string;
  onlyIfFormTeacher?: boolean;
}

// Unchanged keys: people who already finished the longer tour are not shown this one.
export const TOUR_KEYS: Record<TourRole, string> = {
  admin: 'admin-intro-v2',
  teacher: 'teacher-intro-v2',
  parent: 'parent-intro-v2',
};

/** Only the few pages each person needs first. Every other page has a first-visit tip in PAGE_TIPS. */
export const ROLE_TOURS: Record<TourRole, TourStep[]> = {
  admin: [
    {
      id: 'setup-guide',
      target: 'setup-guide',
      title: 'Your setup guide',
      body: 'Do the next task shown here. It ticks itself off once you save.',
      tab: 'overview',
      pageName: 'Overview',
    },
    {
      id: 'students',
      target: 'nav-students',
      title: 'Students',
      body: 'Add and find students here. Parents can ask to be linked to their own children.',
      tab: 'students',
      pageName: 'Students',
    },
    {
      id: 'fees',
      target: 'nav-fees',
      title: 'Fees',
      body: 'Set a fee, choose who pays it, then record payments here.',
      tab: 'fees',
      pageName: 'Fees & Payments',
    },
    {
      id: 'messages',
      target: 'nav-communication',
      title: 'Messages',
      body: 'Message one person, or post an announcement.',
      tab: 'communication',
      pageName: 'Messages',
    },
  ],
  teacher: [
    {
      id: 'attendance',
      target: 'nav-attendance',
      title: 'Take attendance',
      body: 'Everyone starts as Present. Tap only the students who are absent or late, then submit.',
      tab: 'attendance',
      pageName: 'Attendance',
    },
    {
      id: 'homework',
      target: 'nav-assignments',
      title: 'Post homework',
      body: 'Write the task and its due date. Parents tap "Confirm done" when their child finishes.',
      tab: 'assignments',
      pageName: 'Homework',
    },
    {
      id: 'scores',
      target: 'nav-academics',
      title: 'Enter scores',
      body: 'Type the test and exam scores. Totals and grades are worked out for you.',
      tab: 'academics',
      pageName: 'Enter Scores',
    },
    {
      id: 'class-results',
      target: 'nav-class-results',
      title: 'Class results',
      body: 'As a form teacher, check your class’s results, add remarks, then send them to the admin.',
      tab: 'class-results',
      pageName: 'Class Results',
      onlyIfFormTeacher: true,
    },
  ],
  parent: [
    {
      id: 'child-switcher',
      target: 'child-switcher',
      title: 'Choose a child',
      body: 'Tap a child to see only their information, or "All children" to see everyone.',
      tab: 'overview',
      pageName: 'Overview',
    },
    {
      id: 'results',
      target: 'nav-academics',
      title: 'Results',
      body: 'When the school publishes results, open or download the report card here.',
      tab: 'academics',
      pageName: 'Results',
    },
    {
      id: 'fees',
      target: 'nav-fees',
      title: 'School fees',
      body: 'See what you owe, how to pay, and all your receipts.',
      tab: 'fees',
      pageName: 'Fees & Payments',
    },
    {
      id: 'messages',
      target: 'nav-communication',
      title: 'Messages',
      body: 'Write to the school office here. Replies show in the same place.',
      tab: 'communication',
      pageName: 'Messages',
    },
  ],
};

export function getTourSteps(
  role: TourRole,
  { isFormTeacher = false, hiddenStepIds = [] }: { isFormTeacher?: boolean; hiddenStepIds?: readonly string[] } = {}
): TourStep[] {
  return ROLE_TOURS[role].filter(
    (step) => (!step.onlyIfFormTeacher || isFormTeacher) && !hiddenStepIds.includes(step.id)
  );
}

/** One short tip, shown the first time a page outside the tour is opened. */
export const PAGE_TIPS: Record<HelpRole, Record<string, string>> = {
  admin: {
    classes: 'Check your classes here and give each one a form teacher.',
    teachers: 'Add a teacher, then send them their invite on WhatsApp.',
    parents: 'Approve parents who ask to be linked to a child, and send invites from here.',
    attendance: 'Everyone starts as Present. Tap only those absent or late, then save.',
    timetable: 'Choose subjects and teachers, check the warnings, then create the timetable.',
    academics: 'Teachers enter scores, form teachers check them, then you publish.',
  },
  teacher: {
    timetable: 'Switch between your own lessons and the full timetable of a class you teach.',
    lessons: 'Write your lesson plans here. You can save a draft and finish it later.',
    communication: 'Write to the school office here. Form teachers can also message parents.',
  },
  parent: {
    children: 'To add another child, tap "Add child" and enter their name. The school approves it.',
    attendance: 'See the days your child was present, late or absent.',
    assignments: 'Tap "Confirm done" when your child finishes, so the teacher knows.',
    timetable: 'See your child’s lessons for each day of the week.',
  },
};

export function triggerReplayTour() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('edubridge:replay-tour'));
}
