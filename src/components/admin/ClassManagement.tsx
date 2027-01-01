import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Plus, Users } from 'lucide-react';
import { useAuth, useSchool } from '../../context/AuthContext';
import { fetchAllRows } from '../../lib/fetchAll';
import { categoryForLevel, LEVEL_CLASSES, LEVEL_LABELS, levelOfClass, standardClassesForLevels, type LevelKey } from '../../lib/school';
import { requireSupabase } from '../../lib/supabase';
import type { SchoolClass, Student, Teacher } from '../../types/database';
import { Meter, PageBand, StickyAction, SubPage, useIsDesktop } from '../layout/Band';
import { Chips } from '../ui/Chips';
import { Fold } from '../ui/Fold';
import { List, ListRow } from '../ui/ListRow';
import { Avatar, EmptyState, Modal, PageHeader, SkeletonRows } from '../ui/Primitives';
import { useToast } from '../ui/Toast';
import { ClassSubjectsModal } from './ClassSubjectsModal';
import { ExportButton } from '../ui/ExportButton';

export function ClassManagement() {
  const { activeSchool } = useAuth();
  const { meta } = useSchool();
  const { notify } = useToast();
  const desktop = useIsDesktop();
  const offeredLevels: LevelKey[] = meta.levels.length > 0 ? meta.levels : ['primary', 'jss', 'sss'];

  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [studentCounts, setStudentCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [levelFilter, setLevelFilter] = useState<string>('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [subjectTarget, setSubjectTarget] = useState<string | null>(null);
  const [registerClass, setRegisterClass] = useState<SchoolClass | null>(null);
  const [registerStudents, setRegisterStudents] = useState<Student[] | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [arm, setArm] = useState('A');
  const [levelCategory, setLevelCategory] = useState<LevelKey>(offeredLevels[0] || 'primary');
  const [levelOrder, setLevelOrder] = useState(1);
  const [classTeacherId, setClassTeacherId] = useState('');
  const [capacity, setCapacity] = useState(40);

  useEffect(() => {
    if (!offeredLevels.includes(levelCategory)) {
      setLevelCategory(offeredLevels[0] || 'primary');
    }
  }, [levelCategory, offeredLevels]);

  useEffect(() => {
    if (levelFilter !== 'all' && !offeredLevels.includes(levelFilter as LevelKey)) {
      setLevelFilter('all');
    }
  }, [levelFilter, offeredLevels]);

  const loadData = useCallback(async () => {
    if (!activeSchool) return;
    try {
      const sb = requireSupabase();
      const [cRes, tRes, sRes] = await Promise.all([
        sb
          .from('classes')
          .select('*, teacher:teachers(id, first_name, last_name)')
          .eq('school_id', activeSchool.id)
          .order('level_order')
          .order('arm'),
        sb.from('teachers').select('*').eq('school_id', activeSchool.id).eq('is_active', true),
        fetchAllRows<{ current_class_id: string | null }>(() =>
          sb
            .from('students')
            .select('id, current_class_id')
            .eq('school_id', activeSchool.id)
            .eq('status', 'active')
            .order('id')
        ),
      ]);

      const counts: Record<string, number> = {};
      sRes.forEach((s) => {
        if (s.current_class_id) counts[s.current_class_id] = (counts[s.current_class_id] || 0) + 1;
      });
      setClasses((cRes.data as SchoolClass[]) || []);
      setTeachers((tRes.data as Teacher[]) || []);
      setStudentCounts(counts);
    } catch (err) {
      notify('error', 'Classes did not load', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeSchool, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.from('classes').insert({
        school_id: activeSchool.id,
        name: name.trim(),
        arm: arm.trim() || 'A',
        level_category: categoryForLevel(levelCategory),
        level_order: levelOrder,
        class_teacher_id: classTeacherId || null,
        capacity,
      });
      if (error) throw error;
      notify('success', 'Class added', `${name.trim()} ${arm.trim()}`);
      setCreateOpen(false);
      setName('');
      await loadData();
    } catch (err) {
      notify('error', 'The class was not added', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  /** Adds the standard classes for levels ticked in School Settings that have no class yet. */
  const handleAddMissing = async () => {
    if (!activeSchool) return;
    setSaving(true);
    try {
      const { error } = await requireSupabase()
        .from('classes')
        .upsert(
          standardClassesForLevels(missingLevels).map((c) => ({ ...c, school_id: activeSchool.id })),
          { onConflict: 'school_id,name,arm', ignoreDuplicates: true }
        );
      if (error) throw error;
      notify('success', 'Classes added', missingNames);
      await loadData();
    } catch (err) {
      notify('error', 'The classes were not added', (err as { message?: string }).message);
    } finally {
      setSaving(false);
    }
  };

  const openRegister = async (cls: SchoolClass) => {
    setRegisterStudents(null);
    setRegisterClass(cls);
    const sb = requireSupabase();
    const { data } = await sb
      .from('students')
      .select('*')
      .eq('current_class_id', cls.id)
      .eq('status', 'active')
      .order('last_name');
    setRegisterStudents((data as Student[]) || []);
  };

  // A "KG 1" saved before KG was offered as its own level still shows under Nursery.
  const shownLevel = (c: SchoolClass): LevelKey => {
    const level = levelOfClass(c);
    return offeredLevels.includes(level) ? level : c.level_category;
  };
  const filtered = classes.filter((c) => levelFilter === 'all' || shownLevel(c) === levelFilter);
  const missingLevels = offeredLevels.filter((lv) => !classes.some((c) => levelOfClass(c) === lv));
  const missingNames = missingLevels.flatMap((lv) => LEVEL_CLASSES[lv]).join(', ');

  const closeClass = useCallback(() => {
    setRegisterClass(null);
    setRegisterStudents(null);
  }, []);
  const teacherName = (c: SchoolClass) => (c.teacher ? `${c.teacher.first_name} ${c.teacher.last_name}` : '');
  const countWords = (n: number) => `${n} ${n === 1 ? 'student' : 'students'}`;

  const subjectsDialog = activeSchool && (
    <ClassSubjectsModal
      schoolId={activeSchool.id}
      classes={classes}
      target={subjectTarget}
      onClose={() => setSubjectTarget(null)}
      onSaved={() => void loadData()}
    />
  );

  if (registerClass) {
    const label = `${registerClass.name} ${registerClass.arm}`.trim();
    const size = registerStudents?.length ?? studentCounts[registerClass.id] ?? 0;
    const subjectsButton = (
      <button type="button" onClick={() => setSubjectTarget(registerClass.id)} className="btn-main">
        <BookOpen className="h-5 w-5" />
        Choose subjects
      </button>
    );
    return (
      <SubPage key={registerClass.id} id={`class:${registerClass.id}`} onClose={closeClass}>
        <PageHeader title={label} subtitle={LEVEL_LABELS[shownLevel(registerClass)]} actions={subjectsButton} barActions={null} />
        <PageBand>
          <p className="mb-3">
            <span className="font-display text-[28px] font-bold leading-none">{size}</span> of {registerClass.capacity} places filled
          </p>
          <Meter value={size} max={registerClass.capacity} label={`${size} of ${registerClass.capacity} places filled`} onBand />
          <p className="mt-3 text-white/80">
            {teacherName(registerClass) ? `Form teacher: ${teacherName(registerClass)}` : 'No form teacher yet. Choose one on the Teachers page.'}
          </p>
        </PageBand>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold">Students</h2>
          {registerStudents && registerStudents.length > 0 && (
            <ExportButton
              label="List"
              title={`${label} class list`}
              filename={`register-${registerClass.name}-${registerClass.arm}`}
              load={() => ({
                headers: ['Admission No', 'First Name', 'Last Name', 'Gender', 'Guardian Phone'],
                rows: registerStudents.map((s) => [s.admission_number, s.first_name, s.last_name, s.gender, s.guardian_phone || '']),
              })}
            />
          )}
        </div>
        {!registerStudents ? (
          <SkeletonRows rows={5} cols={2} />
        ) : registerStudents.length === 0 ? (
          <p className="mt-3 rounded-xl bg-slate-100 p-4 text-slate-700">No students in this class yet. Add them on the Students page.</p>
        ) : (
          <List columns>
            {registerStudents.map((s) => (
              <ListRow
                key={s.id}
                lead={<Avatar name={`${s.first_name} ${s.last_name}`} src={s.photo_url} />}
                title={`${s.first_name} ${s.last_name}`}
                detail={[s.admission_number, s.guardian_phone ? `parent ${s.guardian_phone}` : ''].filter(Boolean).join(', ')}
              />
            ))}
          </List>
        )}
        <StickyAction>{subjectsButton}</StickyAction>
        {subjectsDialog}
      </SubPage>
    );
  }

  const levels = [
    { id: 'all', label: 'All' },
    ...offeredLevels.map((lv) => ({ id: lv as string, label: LEVEL_LABELS[lv].replace(/\s*\(.*\)$/, '') })),
  ];
  const addButton = (
    <button type="button" onClick={() => setCreateOpen(true)} className="btn-main">
      <Plus className="h-5 w-5" />
      <span>Add a class</span>
    </button>
  );
  const allSubjects = (
    <button type="button" onClick={() => setSubjectTarget('all')} className="btn-plain w-full lg:w-auto">
      <BookOpen className="h-5 w-5" />
      <span>Subjects for every class</span>
    </button>
  );

  return (
    <div>
      <PageHeader
        title="Classes"
        helpId="admin-form-teacher"
        actions={
          <>
            {allSubjects}
            {addButton}
          </>
        }
        barActions={null}
      />
      {desktop ? (
        <div className="mb-4">
          <Chips label="Show" value={levelFilter} options={levels} onChange={setLevelFilter} />
        </div>
      ) : (
        <PageBand>
          <Chips label="Show" value={levelFilter} options={levels} onChange={setLevelFilter} onBand />
        </PageBand>
      )}

      {!loading && classes.length > 0 && missingLevels.length > 0 && (
        <div className="mb-5 rounded-xl bg-amber-50 p-4 text-amber-950">
          <p>
            <strong>No classes yet for {missingLevels.map((lv) => LEVEL_LABELS[lv]).join(', ')}.</strong> We can add{' '}
            {missingNames} for you.
          </p>
          <button type="button" disabled={saving} onClick={() => void handleAddMissing()} className="btn-plain mt-3">
            {saving ? 'Adding' : 'Add these classes'}
          </button>
        </div>
      )}

      {loading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No classes here yet"
          description="Add a class such as JSS 1 A. Then you can add its students and teachers."
          helpId="admin-form-teacher"
        />
      ) : (
        <>
          <List columns>
            {filtered.map((cls) => (
              <ListRow
                key={cls.id}
                icon={Users}
                title={`${cls.name} ${cls.arm}`}
                detail={teacherName(cls) || 'No form teacher yet'}
                side={countWords(studentCounts[cls.id] || 0)}
                sideTone={(studentCounts[cls.id] || 0) > cls.capacity ? 'bad' : 'neutral'}
                onClick={() => void openRegister(cls)}
              />
            ))}
          </List>
          {!desktop && <div className="mt-5">{allSubjects}</div>}
        </>
      )}
      <StickyAction>{addButton}</StickyAction>
      {subjectsDialog}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Add a class">
        <form onSubmit={handleCreateClass} className="space-y-4">
          <div>
            <label className="label" htmlFor="class-level">Level</label>
            <select
              id="class-level"
              value={levelCategory}
              onChange={(e) => {
                const level = e.target.value as LevelKey;
                setLevelCategory(level);
                // Early-years classes are recognised by name, so start from the standard one.
                const [first] = standardClassesForLevels([level]);
                const early = level !== 'nursery' && first.level_category === 'nursery';
                const untouched = !name.trim() || offeredLevels.some((lv) => LEVEL_CLASSES[lv][0] === name);
                if (untouched) setName(early ? first.name : '');
                setLevelOrder(first.level_order);
              }}
              className="field mt-1.5 w-full"
            >
              {offeredLevels.map((lv) => (
                <option key={lv} value={lv}>
                  {LEVEL_LABELS[lv]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="class-name">Class</label>
              <input id="class-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="JSS 1" className="field mt-1.5 w-full" />
            </div>
            <div>
              <label className="label" htmlFor="class-arm">Arm</label>
              <input id="class-arm" type="text" required value={arm} onChange={(e) => setArm(e.target.value)} placeholder="A or Gold" className="field mt-1.5 w-full" />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="class-teacher">Form teacher</label>
            <select id="class-teacher" value={classTeacherId} onChange={(e) => setClassTeacherId(e.target.value)} className="field mt-1.5 w-full">
              <option value="">Choose later</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.first_name} {t.last_name}
                </option>
              ))}
            </select>
          </div>
          <Fold title="More details">
            <div>
              <label className="label" htmlFor="class-size">Most students it can hold</label>
              <input id="class-size" type="number" min={5} max={200} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} className="field mt-1.5 w-full" />
            </div>
            <div>
              <label className="label" htmlFor="class-order">Place in the list (small numbers come first)</label>
              <input id="class-order" type="number" min={-10} value={levelOrder} onChange={(e) => setLevelOrder(Number(e.target.value))} className="field mt-1.5 w-full" />
            </div>
          </Fold>
          <button type="submit" disabled={saving} className="btn-main w-full">
            {saving ? 'Adding' : 'Add class'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
