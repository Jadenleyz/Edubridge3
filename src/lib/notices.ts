import type { Announcement } from '../types/database';

/** Announcements meant for this person: everyone's, their group's, or one of their classes'. */
export function noticesFor(
  items: Announcement[],
  group: 'teachers' | 'parents',
  classIds: Array<string | null | undefined>
): Announcement[] {
  return items.filter(
    (a) =>
      a.target_audience === 'all' ||
      a.target_audience === group ||
      (a.target_audience === 'class' && classIds.includes(a.target_class_id))
  );
}
