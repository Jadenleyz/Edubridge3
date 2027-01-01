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
      title: 'Set up your school',
      body: 'Do the next step shown here. It is marked done once you save.',
      tab: 'overview',
      pageName: 'Today',
    },
    {
      id: 'students',
      target: 'nav-students',
      title: 'Students',
      body: 'Add and find students here. Tap a student to see fees, results and attendance.',
      tab: 'students',
      pageName: 'Students',
    },
    {
      id: 'fees',
      target: 'nav-fees',
      title: 'Fees',
      body: 'See who owes, and record each payment here.',
      tab: 'fees',
      pageName: 'Fees',
    },
    {
      id: 'messages',
      target: 'nav-communication',
      title: 'Messages',
      body: 'Write to one person, or send a notice to everyone.',
      tab: 'communication',
      pageName: 'Messages',
    },
  ],
  teacher: [
    {
      id: 'attendance',
      target: 'nav-attendance',
      title: 'Take attendance',
      body: 'Everyone starts as here. Tap only the students who are not in school, then save.',
      tab: 'attendance',
      pageName: 'Attendance',
    },
    {
      id: 'homework',
      target: 'nav-assignments',
      title: 'Give homework',
      body: 'Write what to do and when it is due. Parents tell you when their child has done it.',
      tab: 'assignments',
      pageName: 'Homework',
    },
    {
      id: 'scores',
      target: 'nav-academics',
      title: 'Enter scores',
      body: 'Type the scores and save. Hand them in when every score is there.',
      tab: 'academics',
      pageName: 'Scores',
    },
    {
      id: 'class-results',
      target: 'nav-class-results',
      title: 'Class results',
      body: 'As a form teacher, check your class, write comments, then send the results to the school office.',
      tab: 'class-results',
      pageName: 'Class results',
      onlyIfFormTeacher: true,
    },
  ],
  parent: [
    {
      id: 'child-switcher',
      target: 'child-switcher',
      title: 'Choose a child',
      body: 'Tap a child’s name to see how that child is doing.',
      tab: 'overview',
      pageName: 'Home',
    },
    {
      id: 'results',
      target: 'nav-academics',
      title: 'Results',
      body: 'When results are out, read or download the report card here.',
      tab: 'academics',
      pageName: 'Results',
    },
    {
      id: 'fees',
      target: 'nav-fees',
      title: 'School fees',
      body: 'See what you owe, how to pay, and all your receipts.',
      tab: 'fees',
      pageName: 'Fees',
    },
    {
      id: 'messages',
      target: 'nav-communication',
      title: 'Messages',
      body: 'Write to the school here. Answers show in the same place.',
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
    classes: 'Tap a class to see its students, subjects and form teacher.',
    teachers: 'Add a teacher, then tap their name to give them a class.',
    parents: 'Invite parents with one link, then accept each parent who asks for a child.',
    attendance: 'Classes that are not marked yet are at the top. Tap one to see it.',
    timetable: 'Tap "Make timetables" and the app places the lessons for you.',
    academics: 'Teachers enter scores, form teachers check them, then you send results to parents.',
  },
  teacher: {
    timetable: 'See your own lessons, or the whole timetable of a class you teach.',
    lessons: 'Write your lesson plans here. You can save a draft and finish it later.',
    communication: 'Write to the school office here. Form teachers can also message parents.',
  },
  parent: {
    children: 'To add another child, type their name. The school checks it first.',
    attendance: 'See the days your child was present, late or absent.',
    assignments: 'Tell the teacher here when your child has finished.',
    timetable: 'See your child’s lessons for each day of the week.',
  },
};

export function triggerReplayTour() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('edubridge:replay-tour'));
}
