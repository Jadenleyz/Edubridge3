import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Eye, Plus, Users } from 'lucide-react';
import { useAuth, useSchool } from '../../context/AuthContext';
import { downloadCsv } from '../../lib/formatters';
import { LEVEL_LABELS, type LevelKey } from '../../lib/school';
import { requireSupabase } from '../../lib/supabase';
import type { SchoolClass, Student, Teacher } from '../../types/database';
import { EmptyState, Modal, PageHeader, SkeletonRows } from '../ui/Primitives';
import { useToast } from '../ui/Toast';
import { ClassSubjectsModal } from './ClassSubjectsModal';
import { ExportButton } from '../ui/ExportButton';

export function ClassManagement() {
  const { activeSchool } = useAuth();
  const { meta } = useSchool();
  const { notify } = useToast();
  const offeredLevels: LevelKey[] = meta.levels.length > 0 ? meta.levels : ['primary', 'jss', 'sss'];

  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [studentCounts, setStudentCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [levelFilter, setLevelFilter] = useState<string>('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [subjectTarget, setSubjectTarget] = useState<string | null>(null);
  const [registerClass, setRegisterClass] = useState<SchoolClass | null>(null);
  const [registerStudents, setRegisterStudents] = useState<Student[]>([]);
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
    setLoading(true);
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
        sb
          .from('students')
          .select('id, current_class_id')
          .eq('school_id', activeSchool.id)
          .eq('status', 'active'),
      ]);

      const counts: Record<string, number> = {};
      (sRes.data || []).forEach((s: { current_class_id: string | null }) => {
        if (s.current_class_id) counts[s.current_class_id] = (counts[s.current_class_id] || 0) + 1;
      });
      setClasses((cRes.data as SchoolClass[]) || []);
      setTeachers((tRes.data as Teacher[]) || []);
      setStudentCounts(counts);
    } catch (err) {
      notify('error', 'Failed to load classes', err instanceof Error ? err.message : undefined);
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
        level_category: levelCategory,
        level_order: levelOrder,
        class_teacher_id: classTeacherId || null,
        capacity,
      });
      if (error) throw error;
      notify('success', 'Class created', `${name.trim()} ${arm.trim()}`);
      setCreateOpen(false);
      setName('');
      await loadData();
    } catch (err) {
      notify('error', 'Could not create class', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const openRegister = async (cls: SchoolClass) => {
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

  const filtered = classes.filter((c) => levelFilter === 'all' || c.level_category === levelFilter);

  return (
    <div>
      <PageHeader
        title="Classes"
        subtitle="Create classes, assign form teachers, and see how many students are enrolled."
        helpId="admin-form-teacher"
        actions={
          <>
          <button
            type="button"
            onClick={() => setSubjectTarget('all')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800"
          >
            <BookOpen className="h-4 w-4" />
            <span>Add subjects</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            <span>Add class</span>
          </button>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap gap-1 rounded-lg bg-slate-200/60 p-1 w-fit">
        {[
          { id: 'all', label: 'All levels' },
          ...offeredLevels.map((lv) => ({ id: lv, label: LEVEL_LABELS[lv] })),
        ].map((lv) => (
          <button
            key={lv.id}
            type="button"
            onClick={() => setLevelFilter(lv.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              levelFilter === lv.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {lv.label}
          </button>
        ))}
      </div>

      {loading ? (
        <SkeletonRows rows={5} cols={4} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No classes in this level yet"
          description="Each class is a group like JSS 1 A or Primary 4 Gold. A stream (A, B, Gold) splits one year group into separate rooms."
          steps={[
            'Add a class name and stream (for example, JSS 1 and A)',
            'Assign a form teacher so they can review class results and message parents',
            'Enrol students into the class to unlock attendance and scores',
          ]}
          helpId="admin-form-teacher"
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="min-h-[42px] rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Add your first class
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((cls) => {
            const enrolled = studentCounts[cls.id] || 0;
            return (
              <div key={cls.id} className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      {cls.level_category}
                    </p>
                    <h3 className="mt-1 text-lg font-bold text-slate-900">
                      {cls.name} {cls.arm}
                    </h3>
                  </div>
                  <span className="font-mono text-sm font-semibold text-blue-700 tabular-nums">
                    {enrolled}/{cls.capacity}
                  </span>
                </div>
                <p className="mt-3 text-xs text-slate-600">
                  Class Teacher:{' '}
                  <span className="font-medium text-slate-900">
                    {cls.teacher ? `${cls.teacher.first_name} ${cls.teacher.last_name}` : 'Unassigned'}
                  </span>
                </p>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                    <Users className="h-3.5 w-3.5" />
                    {enrolled} enrolled
                  </span>
                  <button
                    type="button"
                    onClick={() => setSubjectTarget(cls.id)}
                    className="min-h-[36px] text-xs font-semibold text-brand hover:underline"
                  >
                    Subjects
                  </button>
                  <button
                    type="button"
                    onClick={() => openRegister(cls)}
                    className="inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>View Register</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {activeSchool && (
        <ClassSubjectsModal
          schoolId={activeSchool.id}
          classes={classes}
          target={subjectTarget}
          onClose={() => setSubjectTarget(null)}
          onSaved={() => void loadData()}
        />
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Class / Arm">
        <form onSubmit={handleCreateClass} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Class Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. JSS 1"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Arm</label>
              <input
                type="text"
                required
                value={arm}
                onChange={(e) => setArm(e.target.value)}
                placeholder="A / Gold / Emerald"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Level</label>
              <select
                value={levelCategory}
                onChange={(e) => setLevelCategory(e.target.value as LevelKey)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                {offeredLevels.map((lv) => (
                  <option key={lv} value={lv}>
                    {LEVEL_LABELS[lv]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Capacity</label>
              <input
                type="number"
                min={5}
                max={200}
                value={capacity}
                onChange={(e) => setCapacity(Number(e.target.value))}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Display Order</label>
              <input
                type="number"
                min={1}
                value={levelOrder}
                onChange={(e) => setLevelOrder(Number(e.target.value))}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Class Teacher</label>
              <select
                value={classTeacherId}
                onChange={(e) => setClassTeacherId(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="">Assign later</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.first_name} {t.last_name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white"
            >
              {saving ? 'Creating...' : 'Create Class'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(registerClass)}
        onClose={() => setRegisterClass(null)}
        title={`Class Register · ${registerClass ? `${registerClass.name} ${registerClass.arm}` : ''}`}
        size="lg"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-600">{registerStudents.length} active students</p>
            <ExportButton
              label="Register"
              title={`Class Register · ${registerClass?.name ?? ''} ${registerClass?.arm ?? ''}`.trim()}
              filename={`register-${registerClass?.name}-${registerClass?.arm}`}
              load={() => ({
                headers: ['Admission No', 'First Name', 'Last Name', 'Gender', 'Guardian Phone'],
                rows: registerStudents.map((s) => [s.admission_number, s.first_name, s.last_name, s.gender, s.guardian_phone || '']),
              })}
            />
          </div>
          {registerStudents.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">No students enrolled in this class arm yet.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Admission No.</th>
                  <th className="px-3 py-2">Student Name</th>
                  <th className="px-3 py-2">Gender</th>
                  <th className="px-3 py-2">Guardian Phone</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {registerStudents.map((s) => (
                  <tr key={s.id}>
                    <td className="px-3 py-2 font-mono">{s.admission_number}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {s.first_name} {s.last_name}
                    </td>
                    <td className="px-3 py-2 capitalize">{s.gender}</td>
                    <td className="px-3 py-2">{s.guardian_phone || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Modal>
    </div>
  );
}
