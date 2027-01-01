import { describe, expect, it } from 'vitest';
import { remindLabel, teacherReminders } from '../attendanceReminder';

const teacher = (id: string, user_id: string | null) => ({ id, user_id, first_name: 'A', last_name: 'B' });

describe('teacherReminders', () => {
  it('sends one message per teacher and skips classes nobody can be told about', () => {
    const out = teacherReminders(
      [
        { name: 'JSS 1', arm: 'A', class_teacher_id: 't1' },
        { name: 'JSS 1', arm: 'B', class_teacher_id: 't1' },
        { name: 'Primary 4', arm: '', class_teacher_id: 't2' },
        { name: 'KG 1', arm: 'A', class_teacher_id: null },
      ],
      [teacher('t1', 'u1'), teacher('t2', null), teacher('t3', 'u3')]
    );
    expect(out).toEqual([{ teacherId: 't1', userId: 'u1', message: 'Please take today’s attendance for JSS 1 A and JSS 1 B.' }]);
  });
  it('words the button for the number of teachers', () => {
    expect([1, 2, 5].map(remindLabel)).toEqual(['Remind the teacher', 'Remind both teachers', 'Remind all 5 teachers']);
  });
});
