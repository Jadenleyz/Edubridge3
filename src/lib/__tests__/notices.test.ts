import { expect, it } from 'vitest';
import type { Announcement } from '../../types/database';
import { noticesFor } from '../notices';

const notice = (id: string, target_audience: Announcement['target_audience'], target_class_id: string | null = null) =>
  ({ id, target_audience, target_class_id }) as Announcement;

it('shows people only the announcements meant for them', () => {
  const all = [notice('a', 'all'), notice('t', 'teachers'), notice('p', 'parents'), notice('c1', 'class', 'c1'), notice('c2', 'class', 'c2')];
  expect(noticesFor(all, 'parents', ['c1', null]).map((n) => n.id)).toEqual(['a', 'p', 'c1']);
  expect(noticesFor(all, 'teachers', ['c2']).map((n) => n.id)).toEqual(['a', 't', 'c2']);
});
