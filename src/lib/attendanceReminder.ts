export interface ReminderTeacher {
  id: string;
  user_id: string | null;
  first_name: string;
  last_name: string;
}

export interface TeacherReminder {
  teacherId: string;
  userId: string;
  message: string;
}

const joinNames = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** One reminder for each form teacher whose class has no attendance today, naming their classes. */
export function teacherReminders(
  unmarked: Array<{ name: string; arm: string; class_teacher_id: string | null }>,
  teachers: ReminderTeacher[]
): TeacherReminder[] {
  return teachers.flatMap((t) => {
    const classes = unmarked.filter((c) => c.class_teacher_id === t.id).map((c) => `${c.name} ${c.arm}`.trim());
    if (!t.user_id || classes.length === 0) return [];
    return [{ teacherId: t.id, userId: t.user_id, message: `Please take today’s attendance for ${joinNames(classes)}.` }];
  });
}

export function remindLabel(teachers: number): string {
  if (teachers === 1) return 'Remind the teacher';
  return teachers === 2 ? 'Remind both teachers' : `Remind all ${teachers} teachers`;
}
