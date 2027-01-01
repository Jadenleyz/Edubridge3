import { describe, expect, it } from 'vitest';
import {
  cellFromSaved,
  cellTotal,
  computeMissingScoresForExam,
  formatScoreInput,
  hasAnyScore,
  isScoreComplete,
  isTooHigh,
  parseScoreInput,
  summarizeScores,
  type ScoreDraftCell,
} from '../scoreDrafts';

describe('parseScoreInput & formatScoreInput', () => {
  it('treats blank strings as null (not entered) and "0" as numeric zero', () => {
    expect(parseScoreInput('', 20)).toBeNull();
    expect(parseScoreInput('   ', 20)).toBeNull();
    expect(parseScoreInput('0', 20)).toBe(0);
    expect(formatScoreInput(null)).toBe('');
    expect(formatScoreInput(0)).toBe('0');
  });

  it('clamps numeric values to 0..max', () => {
    expect(parseScoreInput('-5', 20)).toBe(0);
    expect(parseScoreInput('25', 20)).toBe(20);
    expect(parseScoreInput('58', 60)).toBe(58);
    expect(parseScoreInput('99', 60)).toBe(60);
  });
});

describe('cellTotal, hasAnyScore & summarizeScores', () => {
  it('keeps blank students excluded from enteredCount and averages', () => {
    const drafts: Record<string, ScoreDraftCell> = {
      s1: { ca1: 0, ca2: 0, exam: 0 }, // real zero
      s2: { ca1: 20, ca2: 20, exam: 60 }, // 100
      s3: { ca1: null, ca2: null, exam: null }, // blank / not entered
    };

    expect(hasAnyScore(drafts.s1)).toBe(true);
    expect(hasAnyScore(drafts.s3)).toBe(false);
    expect(cellTotal(drafts.s1)).toBe(0);
    expect(cellTotal(drafts.s3)).toBeNull();

    const summary = summarizeScores(['s1', 's2', 's3'], drafts);
    expect(summary).toEqual({
      totalStudents: 3,
      enteredCount: 2,
      missingCount: 1,
      avg: 50,
      passRate: 50,
      highest: 100,
    });
  });
});

describe('computeMissingScoresForExam', () => {
  it('groups missing students by class for publish safety check', () => {
    const classes = [
      { id: 'c1', name: 'JSS 1', arm: 'A' },
      { id: 'c2', name: 'JSS 2', arm: 'A' },
    ];
    const students = [
      { id: 'st1', first_name: 'Ada', last_name: 'Obi', current_class_id: 'c1' },
      { id: 'st2', first_name: 'Bola', last_name: 'Ade', current_class_id: 'c1' },
      { id: 'st3', first_name: 'Musa', last_name: 'Bello', current_class_id: 'c2' },
    ];
    const missing = computeMissingScoresForExam(students, classes, new Set(['st1', 'st3']));
    expect(missing).toEqual([
      {
        classId: 'c1',
        className: 'JSS 1 A',
        totalStudents: 2,
        missingCount: 1,
        sampleStudents: ['Bola Ade'],
      },
    ]);
  });
});

describe('cellFromSaved', () => {
  it('shows a box that was left empty as empty again until the scores are handed in', () => {
    const half = cellFromSaved({ ca1_score: 12, ca2_score: 9, exam_score: 0, is_submitted: false });
    expect(half).toEqual({ ca1: 12, ca2: 9, exam: null, locked: false });
    expect(isScoreComplete(half)).toBe(false);
    expect(cellFromSaved({ ca1_score: 12, ca2_score: 9, exam_score: 0, is_submitted: true }).exam).toBe(0);
  });
  it('keeps a student whose scores are all zero', () => {
    expect(hasAnyScore(cellFromSaved({ ca1_score: 0, ca2_score: 0, exam_score: 0, is_submitted: false }))).toBe(true);
  });
  it('spots a score over the limit', () => {
    expect([isTooHigh('20', 20), isTooHigh('20.5', 20), isTooHigh('', 20)]).toEqual([false, true, false]);
  });
});
