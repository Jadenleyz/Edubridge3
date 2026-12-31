import { describe, expect, it } from 'vitest';
import {
  categoriesForLevels,
  deriveSchoolMeta,
  isEphemeralHost,
  levelOfClass,
  normalizeLevels,
  resolveSchoolFromRecords,
  standardClassesForLevels,
} from '../school';

describe('isEphemeralHost', () => {
  it('treats localhost and platform preview/shared hosts as ephemeral', () => {
    expect(isEphemeralHost('localhost')).toBe(true);
    expect(isEphemeralHost('127.0.0.1')).toBe(true);
    expect(isEphemeralHost('ais-dev-abc123.europe-west1.run.app')).toBe(true);
    expect(isEphemeralHost('ais-pre-abc123.europe-west1.run.app')).toBe(true);
  });

  it('treats real school custom domains as non-ephemeral', () => {
    expect(isEphemeralHost('portal.kingsacademy.edu.ng')).toBe(false);
    expect(isEphemeralHost('kingsacademy.com')).toBe(false);
  });
});

describe('normalizeLevels', () => {
  it('orders valid levels canonically and ignores unknown values', () => {
    expect(normalizeLevels(['sss', 'nursery', 'invalid', 'primary'])).toEqual(['nursery', 'primary', 'sss']);
  });

  it('falls back when input is empty or all invalid', () => {
    expect(normalizeLevels([], ['primary'])).toEqual(['primary']);
    expect(normalizeLevels('unknown', ['jss', 'sss'])).toEqual(['jss', 'sss']);
  });
});

describe('resolveSchoolFromRecords', () => {
  const schools = [
    { id: '1', slug: 'alpha', domain: 'alpha.school.ng' },
    { id: '2', slug: 'beta', domain: 'beta.school.ng' },
  ];

  it('resolves by hostname first (case-insensitive)', () => {
    expect(resolveSchoolFromRecords(schools, 'BETA.SCHOOL.NG', 'alpha')).toEqual({
      school: schools[1],
      resolutionFailed: false,
    });
  });

  it('falls back to slug when hostname does not match', () => {
    expect(resolveSchoolFromRecords(schools, 'localhost', 'alpha')).toEqual({
      school: schools[0],
      resolutionFailed: false,
    });
  });

  it('does not leak a domain-bound school onto a different custom host', () => {
    expect(resolveSchoolFromRecords([schools[0]], 'unknown.example.com', '')).toEqual({
      school: null,
      resolutionFailed: true,
    });
  });

  it('does not leak another school when an explicit slug does not match', () => {
    expect(resolveSchoolFromRecords([schools[0]], 'localhost', 'new-school')).toEqual({
      school: null,
      resolutionFailed: true,
    });
  });

  it('falls back to a single school on ephemeral hosts only', () => {
    expect(resolveSchoolFromRecords([schools[0]], 'localhost', '')).toEqual({
      school: schools[0],
      resolutionFailed: false,
    });
    expect(
      resolveSchoolFromRecords([{ id: '1', slug: 'alpha', domain: null }], 'new.school.ng', '')
    ).toEqual({
      school: null,
      resolutionFailed: true,
    });
  });

  it('reports resolutionFailed when multiple schools exist and neither domain nor slug matches', () => {
    expect(resolveSchoolFromRecords(schools, 'unknown.example.com', '')).toEqual({
      school: null,
      resolutionFailed: true,
    });
  });

  it('reports no failure when database has zero schools yet', () => {
    expect(resolveSchoolFromRecords([], 'localhost', '')).toEqual({
      school: null,
      resolutionFailed: false,
    });
  });
});

describe('deriveSchoolMeta & standardClassesForLevels', () => {
  it('builds admission options, programmes, and label for primary-only schools', () => {
    const meta = deriveSchoolMeta({
      levels: ['nursery', 'primary'],
      exams: 'First School Leaving Certificate',
      termCount: 3,
    });
    expect(meta.educationLabel).toBe('Nursery & Primary Education');
    expect(meta.levelRange).toBe('Nursery 1 – Primary 6');
    expect(meta.admissionClassOptions).toContain('Nursery 1');
    expect(meta.admissionClassOptions).toContain('Primary 6');
    expect(meta.admissionClassOptions).not.toContain('JSS 1');
  });

  it('creates ordered standard class specs for chosen levels', () => {
    const specs = standardClassesForLevels(['jss']);
    expect(specs).toEqual([
      { name: 'JSS 1', level_category: 'jss', level_order: 20, arm: 'A' },
      { name: 'JSS 2', level_category: 'jss', level_order: 21, arm: 'A' },
      { name: 'JSS 3', level_category: 'jss', level_order: 22, arm: 'A' },
    ]);
  });
});

describe('crèche, pre-nursery and KG', () => {
  const early = normalizeLevels(['nursery', 'kg', 'primary', 'creche', 'prenursery']);

  it('orders the early years before nursery', () => {
    expect(early).toEqual(['creche', 'prenursery', 'kg', 'nursery', 'primary']);
    const specs = standardClassesForLevels(early);
    expect(specs.slice(0, 5).map((c) => c.name)).toEqual(['Crèche', 'Pre-Nursery', 'KG 1', 'KG 2', 'Nursery 1']);
    const orders = specs.map((c) => c.level_order);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
    expect(new Set(orders).size).toBe(orders.length);
  });

  it('saves them under the nursery category the database accepts', () => {
    expect(categoriesForLevels(early)).toEqual(['nursery', 'primary']);
    expect(standardClassesForLevels(['creche', 'kg']).every((c) => c.level_category === 'nursery')).toBe(true);
  });

  it('recognises every standard class, and common spellings, by name', () => {
    for (const level of early) {
      for (const cls of standardClassesForLevels([level])) expect(levelOfClass(cls)).toBe(level);
    }
    const of = (name: string) => levelOfClass({ name, level_category: 'nursery' });
    expect(['Creche', 'CRÈCHE 2', 'Pre Nursery', 'Prenursery', 'KG1', 'K.G 2', 'Kindergarten', 'Reception'].map(of)).toEqual([
      'creche', 'creche', 'prenursery', 'prenursery', 'kg', 'kg', 'kg', 'nursery',
    ]);
  });

  it('describes the school on its public pages', () => {
    const meta = deriveSchoolMeta({ levels: early, exams: '', termCount: 3 });
    expect(meta.educationLabel).toBe('Crèche, Nursery & Primary Education');
    expect(meta.levelRange).toBe('Crèche – Primary 6');
    expect(meta.admissionClassOptions).toContain('KG 2');
  });
});
