import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Building2, Check, ChevronRight, Info, MessageSquare, Plus, Search, Send, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/formatters';
import { requireSupabase, supabase } from '../../lib/supabase';
import type { MessageRecord, Profile, SchoolClass } from '../../types/database';
import { Avatar, EmptyState, Modal, PageHeader, SkeletonRows } from '../ui/Primitives';
import { useToast } from '../ui/Toast';
import { WELCOME_ANNOUNCEMENT_KEY } from '../admin/SetupChecklist';

interface ContactItem {
  user_id: string;
  role: string;
  context: string;
  profile: Profile;
}

interface ParentChildHint {
  studentId: string;
  studentName: string;
  classLabel: string;
  hasFormTeacher: boolean;
}

interface TeacherParentLink {
  classId: string;
  classLabel: string;
  studentId: string;
  studentName: string;
  parentUserId: string;
}

interface ConversationThread {
  peerId: string;
  peerName: string;
  peerEmail: string;
  peerRole: string;
  peerContext: string;
  messages: MessageRecord[];
  lastMessage: MessageRecord;
  unreadCount: number;
  canReply: boolean;
}

function isAdminRole(role: string) {
  return role === 'school_admin' || role === 'super_admin' || role === 'sub_admin';
}

function formatRoleLabel(role: string) {
  if (isAdminRole(role)) return 'School Office';
  if (role === 'teacher') return 'Teacher';
  if (role === 'parent') return 'Parent';
  return role.replace(/_/g, ' ');
}

function getContactDisplayName(c: ContactItem) {
  return (c.profile.full_name || '').trim() || c.profile.email || 'School Member';
}

function sortContactsAZ(list: ContactItem[]) {
  return [...list].sort((a, b) => {
    const cmp = getContactDisplayName(a).localeCompare(getContactDisplayName(b), undefined, { sensitivity: 'base' });
    if (cmp !== 0) return cmp;
    return (a.profile.email || '').localeCompare(b.profile.email || '', undefined, { sensitivity: 'base' });
  });
}

export function CommunicationModule({ allowAnnouncements = true }: { allowAnnouncements?: boolean }) {
  const { activeSchool, user, activeMembership } = useAuth();
  const { notify } = useToast();

  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const [annModal, setAnnModal] = useState(false);
  const [msgModal, setMsgModal] = useState(false);
  const [saving, setSaving] = useState(false);

  // Announcement fields (admin only modal so notices still feed Overview & Notifications)
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annAudience, setAnnAudience] = useState<'all' | 'teachers' | 'parents' | 'class'>('all');
  const [annClassId, setAnnClassId] = useState('');
  const [annPriority, setAnnPriority] = useState<'normal' | 'important' | 'urgent'>('normal');

  // New message fields
  const [recipientId, setRecipientId] = useState('');
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');

  // Custom recipient picker state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [adminSegment, setAdminSegment] = useState<'all' | 'office' | 'teachers' | 'parents'>('all');
  const [parentChildHints, setParentChildHints] = useState<ParentChildHint[]>([]);
  const [teacherParentLinks, setTeacherParentLinks] = useState<TeacherParentLink[]>([]);

  const threadEndRef = useRef<HTMLDivElement | null>(null);

  // Prefill welcome announcement when deep-linked from the Setup guide
  useEffect(() => {
    if (!allowAnnouncements) return;
    try {
      const raw = sessionStorage.getItem(WELCOME_ANNOUNCEMENT_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { title?: string; body?: string };
      sessionStorage.removeItem(WELCOME_ANNOUNCEMENT_KEY);
      if (parsed.title) setAnnTitle(parsed.title);
      if (parsed.body) setAnnBody(parsed.body);
      setAnnAudience('all');
      setAnnModal(true);
    } catch {
      // Ignore malformed session payloads
    }
  }, [allowAnnouncements]);

  const loadData = useCallback(async () => {
    if (!activeSchool || !user) return;
    try {
      const sb = requireSupabase();
      const [msgRes, memRes, ctxRes, clsRes] = await Promise.all([
        sb
          .from('messages')
          .select(
            '*, sender:profiles!messages_sender_id_fkey(id, full_name, email), recipient:profiles!messages_recipient_id_fkey(id, full_name, email)'
          )
          .eq('school_id', activeSchool.id)
          .or(`sender_id.eq.${user.id},recipient_id.eq.${user.id}`)
          .order('created_at', { ascending: true }),
        sb.rpc('message_contacts', { p_school_id: activeSchool.id }),
        sb.rpc('message_contact_context', { p_school_id: activeSchool.id }),
        sb.from('classes').select('*').eq('school_id', activeSchool.id).order('level_order'),
      ]);

      if (msgRes.error) throw msgRes.error;
      if (memRes.error) throw memRes.error;

      const contextMap = new Map<string, string>();
      if (!ctxRes.error && Array.isArray(ctxRes.data)) {
        (ctxRes.data as Array<{ user_id: string; context: string | null }>).forEach((row) => {
          if (row.user_id && row.context) contextMap.set(row.user_id, row.context);
        });
      }

      setMessages((msgRes.data as MessageRecord[]) || []);
      const contactList = sortContactsAZ(
        (
          (memRes.data || []) as Array<{ user_id: string; role: string; full_name: string | null; email: string | null }>
        ).map((c) => ({
          user_id: c.user_id,
          role: c.role,
          context: contextMap.get(c.user_id) || formatRoleLabel(c.role),
          profile: { id: c.user_id, full_name: c.full_name || '', email: c.email || '' } as Profile,
        }))
      );
      setContacts(contactList);
      setRecipientId((prev) =>
        contactList.some((c) => c.user_id === prev) ? prev : contactList.length === 1 ? contactList[0].user_id : ''
      );

      const clsList = (clsRes.data as SchoolClass[]) || [];
      setClasses(clsList);
      if (clsList.length > 0) setAnnClassId((prev) => prev || clsList[0].id);

      // Load extra grouping/hint metadata based on role
      const role = activeMembership?.role;
      if (role === 'parent') {
        const { data: parentRec } = await sb
          .from('parents')
          .select('id')
          .eq('school_id', activeSchool.id)
          .eq('user_id', user.id)
          .maybeSingle();
        if (parentRec?.id) {
          const { data: sgRows } = await sb
            .from('student_guardians')
            .select('student:students(id, first_name, last_name, status, current_class_id)')
            .eq('parent_id', parentRec.id);
          const classById = new Map(clsList.map((c) => [c.id, c]));
          const hints: ParentChildHint[] = [];
          ((sgRows || []) as Array<{
            student?:
              | { id: string; first_name: string; last_name: string; status: string; current_class_id: string | null }
              | Array<{ id: string; first_name: string; last_name: string; status: string; current_class_id: string | null }>
              | null;
          }>).forEach((row) => {
            const st = Array.isArray(row.student) ? row.student[0] : row.student;
            if (!st || st.status !== 'active') return;
            const cls = st.current_class_id ? classById.get(st.current_class_id) : undefined;
            hints.push({
              studentId: st.id,
              studentName: `${st.first_name} ${st.last_name}`.trim(),
              classLabel: cls ? `${cls.name} ${cls.arm}`.trim() : 'Unassigned class',
              hasFormTeacher: Boolean(cls?.class_teacher_id),
            });
          });
          setParentChildHints(hints);
        } else {
          setParentChildHints([]);
        }
        setTeacherParentLinks([]);
      } else if (role === 'teacher') {
        const { data: teacherRec } = await sb
          .from('teachers')
          .select('id')
          .eq('school_id', activeSchool.id)
          .eq('user_id', user.id)
          .maybeSingle();
        const formClasses = teacherRec?.id ? clsList.filter((c) => c.class_teacher_id === teacherRec.id) : [];
        if (formClasses.length > 0) {
          const formClassIds = formClasses.map((c) => c.id);
          const classLabelById = new Map(formClasses.map((c) => [c.id, `${c.name} ${c.arm}`.trim()]));
          const { data: stuRows } = await sb
            .from('students')
            .select('id, first_name, last_name, current_class_id')
            .eq('school_id', activeSchool.id)
            .eq('status', 'active')
            .in('current_class_id', formClassIds)
            .order('last_name');
          const activeStus = (stuRows || []) as Array<{
            id: string;
            first_name: string;
            last_name: string;
            current_class_id: string;
          }>;
          if (activeStus.length > 0) {
            const { data: linkRows } = await sb
              .from('student_guardians')
              .select('student_id, parent:parents(user_id)')
              .in('student_id', activeStus.map((s) => s.id));
            const stuById = new Map(activeStus.map((s) => [s.id, s]));
            const links: TeacherParentLink[] = [];
            ((linkRows || []) as Array<{
              student_id: string;
              parent?: { user_id: string | null } | Array<{ user_id: string | null }> | null;
            }>).forEach((row) => {
              const stu = stuById.get(row.student_id);
              const parentObj = Array.isArray(row.parent) ? row.parent[0] : row.parent;
              const parentUserId = parentObj?.user_id;
              if (!stu || !parentUserId) return;
              links.push({
                classId: stu.current_class_id,
                classLabel: classLabelById.get(stu.current_class_id) || 'Class',
                studentId: stu.id,
                studentName: `${stu.first_name} ${stu.last_name}`.trim(),
                parentUserId,
              });
            });
            setTeacherParentLinks(links);
          } else {
            setTeacherParentLinks([]);
          }
        } else {
          setTeacherParentLinks([]);
        }
        setParentChildHints([]);
      } else {
        setParentChildHints([]);
        setTeacherParentLinks([]);
      }
    } catch (err) {
      notify('error', 'Failed to load messages', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeMembership?.role, activeSchool, notify, user]);

  useEffect(() => {
    setLoading(true);
    void loadData();
  }, [loadData]);

  // Realtime listener for incoming direct messages
  useEffect(() => {
    if (!supabase || !activeSchool || !user) return;
    const channel = supabase
      .channel(`comms:${activeSchool.id}:${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `recipient_id=eq.${user.id}` },
        () => void loadData()
      )
      .subscribe();
    return () => {
      supabase?.removeChannel(channel);
    };
  }, [activeSchool, loadData, user]);

  const contactById = useMemo(() => {
    const map = new Map<string, ContactItem>();
    contacts.forEach((c) => map.set(c.user_id, c));
    return map;
  }, [contacts]);

  const threads = useMemo<ConversationThread[]>(() => {
    if (!user) return [];
    const grouped = new Map<string, MessageRecord[]>();
    for (const m of messages) {
      const peerId = m.sender_id === user.id ? m.recipient_id : m.sender_id;
      const list = grouped.get(peerId) || [];
      list.push(m);
      grouped.set(peerId, list);
    }

    const result: ConversationThread[] = [];
    for (const [peerId, list] of grouped.entries()) {
      const sorted = [...list].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      const lastMessage = sorted[sorted.length - 1];
      const contact = contactById.get(peerId);
      const otherProfile =
        lastMessage.sender_id === peerId ? lastMessage.sender : lastMessage.recipient;
      const peerName =
        contact?.profile.full_name || otherProfile?.full_name || otherProfile?.email || 'School Member';
      const peerEmail = contact?.profile.email || otherProfile?.email || '';
      const unreadCount = sorted.filter((m) => m.recipient_id === user.id && !m.is_read).length;

      result.push({
        peerId,
        peerName,
        peerEmail,
        peerRole: contact?.role || '',
        peerContext: contact?.context || (contact?.role ? formatRoleLabel(contact.role) : ''),
        messages: sorted,
        lastMessage,
        unreadCount,
        canReply: Boolean(contact),
      });
    }

    return result.sort(
      (a, b) => new Date(b.lastMessage.created_at).getTime() - new Date(a.lastMessage.created_at).getTime()
    );
  }, [contactById, messages, user]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.peerName.toLowerCase().includes(q) ||
        t.peerRole.toLowerCase().includes(q) ||
        t.lastMessage.body.toLowerCase().includes(q) ||
        t.lastMessage.subject.toLowerCase().includes(q)
    );
  }, [searchQuery, threads]);

  const activeThread = useMemo(
    () => (selectedPeerId ? threads.find((t) => t.peerId === selectedPeerId) || null : null),
    [selectedPeerId, threads]
  );

  // Auto-select first thread on desktop when none is selected
  useEffect(() => {
    if (!selectedPeerId && threads.length > 0 && typeof window !== 'undefined' && window.innerWidth >= 768) {
      setSelectedPeerId(threads[0].peerId);
    }
  }, [selectedPeerId, threads]);

  // Mark incoming messages in the active conversation as read
  useEffect(() => {
    if (!activeThread || !user || !supabase) return;
    const unreadIds = activeThread.messages
      .filter((m) => m.recipient_id === user.id && !m.is_read)
      .map((m) => m.id);
    if (unreadIds.length === 0) return;

    const timer = setTimeout(async () => {
      const { error } = await supabase!
        .from('messages')
        .update({ is_read: true, read_at: new Date().toISOString() })
        .in('id', unreadIds);
      if (!error) {
        setMessages((prev) => prev.map((m) => (unreadIds.includes(m.id) ? { ...m, is_read: true } : m)));
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [activeThread, user]);

  // Scroll to bottom when switching threads or receiving new messages
  useEffect(() => {
    if (activeThread) {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [activeThread?.peerId, activeThread?.messages.length]);

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !user) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.from('announcements').insert({
        school_id: activeSchool.id,
        author_id: user.id,
        target_audience: annAudience,
        target_class_id: annAudience === 'class' ? annClassId || null : null,
        title: annTitle.trim(),
        body: annBody.trim(),
        priority: annPriority,
      });
      if (error) throw error;

      let targetQuery = sb
        .from('school_memberships')
        .select('user_id')
        .eq('school_id', activeSchool.id)
        .eq('status', 'active')
        .neq('user_id', user.id);

      if (annAudience === 'teachers') targetQuery = targetQuery.eq('role', 'teacher');
      if (annAudience === 'parents') targetQuery = targetQuery.eq('role', 'parent');

      const { data: recipients } = await targetQuery;
      if (recipients && recipients.length > 0) {
        await sb.from('notifications').insert(
          recipients.map((r: { user_id: string }) => ({
            school_id: activeSchool.id,
            user_id: r.user_id,
            category: 'announcement',
            title: annTitle.trim(),
            message: annBody.trim().slice(0, 140),
            link_path: '/overview',
          }))
        );
      }

      notify('success', 'Announcement published', 'Visible on Overview and sent to notifications.');
      setAnnModal(false);
      setAnnTitle('');
      setAnnBody('');
    } catch (err) {
      notify('error', 'Failed to publish announcement', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSchool || !user || !recipientId || !msgBody.trim()) return;
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.from('messages').insert({
        school_id: activeSchool.id,
        sender_id: user.id,
        recipient_id: recipientId,
        subject: msgSubject.trim() || 'Direct message',
        body: msgBody.trim(),
      });
      if (error) throw error;

      notify('success', 'Message sent');
      setMsgModal(false);
      setSelectedPeerId(recipientId);
      setMsgSubject('');
      setMsgBody('');
      await loadData();
    } catch (err) {
      notify('error', 'Could not send message', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleInlineReply = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeSchool || !user || !activeThread || !activeThread.canReply || !replyText.trim()) return;
    setSendingReply(true);
    try {
      const sb = requireSupabase();
      const latestSubject = activeThread.lastMessage.subject || 'Direct message';
      const replySubject = /^re:/i.test(latestSubject) ? latestSubject : `Re: ${latestSubject}`;
      const { error } = await sb.from('messages').insert({
        school_id: activeSchool.id,
        sender_id: user.id,
        recipient_id: activeThread.peerId,
        subject: replySubject,
        body: replyText.trim(),
      });
      if (error) throw error;

      setReplyText('');
      await loadData();
    } catch (err) {
      notify('error', 'Could not send reply', err instanceof Error ? err.message : undefined);
    } finally {
      setSendingReply(false);
    }
  };

  const canPublishAnnouncements =
    allowAnnouncements && (activeMembership?.role === 'school_admin' || activeMembership?.role === 'super_admin');

  const isParent = activeMembership?.role === 'parent';
  const isTeacher = activeMembership?.role === 'teacher';
  const isAdmin = isAdminRole(activeMembership?.role || '');

  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>();
    contacts.forEach((c) => {
      const key = getContactDisplayName(c).toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    const dupes = new Set<string>();
    counts.forEach((count, key) => {
      if (count > 1) dupes.add(key);
    });
    return dupes;
  }, [contacts]);

  const officeContacts = useMemo(() => contacts.filter((c) => isAdminRole(c.role)), [contacts]);
  const teacherContacts = useMemo(() => contacts.filter((c) => c.role === 'teacher'), [contacts]);
  const parentContacts = useMemo(() => contacts.filter((c) => c.role === 'parent'), [contacts]);

  const selectedContact = useMemo(
    () => (recipientId ? contactById.get(recipientId) || null : null),
    [contactById, recipientId]
  );

  const missingFormTeacherHints = useMemo(
    () => parentChildHints.filter((h) => !h.hasFormTeacher),
    [parentChildHints]
  );

  // Teacher picker: parents grouped by class > child, filtered by search
  const teacherGroupedParents = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    const classOrder = new Map(classes.map((c, idx) => [c.id, idx]));
    const groups = new Map<string, { classId: string; classLabel: string; children: Map<string, { studentId: string; studentName: string; parents: ContactItem[] }> }>();

    const seenPairs = new Set<string>();
    for (const link of teacherParentLinks) {
      const contact = contactById.get(link.parentUserId);
      if (!contact || contact.role !== 'parent') continue;
      const matches =
        !q ||
        getContactDisplayName(contact).toLowerCase().includes(q) ||
        (contact.profile.email || '').toLowerCase().includes(q) ||
        link.studentName.toLowerCase().includes(q) ||
        link.classLabel.toLowerCase().includes(q);
      if (!matches) continue;

      const pairKey = `${link.classId}:${link.studentId}:${contact.user_id}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const clsGroup = groups.get(link.classId) || {
        classId: link.classId,
        classLabel: link.classLabel,
        children: new Map(),
      };
      const childGroup = clsGroup.children.get(link.studentId) || {
        studentId: link.studentId,
        studentName: link.studentName,
        parents: [],
      };
      childGroup.parents.push(contact);
      clsGroup.children.set(link.studentId, childGroup);
      groups.set(link.classId, clsGroup);
    }

    return [...groups.values()]
      .sort((a, b) => (classOrder.get(a.classId) ?? 999) - (classOrder.get(b.classId) ?? 999))
      .map((g) => ({
        classId: g.classId,
        classLabel: g.classLabel,
        children: [...g.children.values()]
          .sort((a, b) => a.studentName.localeCompare(b.studentName))
          .map((ch) => ({ ...ch, parents: sortContactsAZ(ch.parents) })),
      }));
  }, [classes, contactById, pickerSearch, teacherParentLinks]);

  // Admin picker: searchable + segmented sections (All / Office / Teachers / Parents)
  const adminSections = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    const match = (c: ContactItem) =>
      !q ||
      getContactDisplayName(c).toLowerCase().includes(q) ||
      (c.profile.email || '').toLowerCase().includes(q) ||
      (c.context || '').toLowerCase().includes(q) ||
      formatRoleLabel(c.role).toLowerCase().includes(q);

    const sections: Array<{ key: string; title: string; items: ContactItem[] }> = [];
    if (adminSegment === 'all' || adminSegment === 'office') {
      const items = sortContactsAZ(officeContacts.filter(match));
      if (items.length > 0) sections.push({ key: 'office', title: 'School Office', items });
    }
    if (adminSegment === 'all' || adminSegment === 'teachers') {
      const items = sortContactsAZ(teacherContacts.filter(match));
      if (items.length > 0) sections.push({ key: 'teachers', title: 'Teachers', items });
    }
    if (adminSegment === 'all' || adminSegment === 'parents') {
      const items = sortContactsAZ(parentContacts.filter(match));
      if (items.length > 0) sections.push({ key: 'parents', title: 'Parents', items });
    }
    return sections;
  }, [adminSegment, officeContacts, parentContacts, pickerSearch, teacherContacts]);

  const filteredOfficeForTeacher = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return officeContacts;
    return officeContacts.filter(
      (c) =>
        getContactDisplayName(c).toLowerCase().includes(q) ||
        (c.profile.email || '').toLowerCase().includes(q) ||
        'school office'.includes(q)
    );
  }, [officeContacts, pickerSearch]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPickerOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [pickerOpen]);

  return (
    <div>
      <PageHeader
        title="Messages"
        subtitle={
          isParent
            ? 'Chat directly with your child’s form teacher and the school office. School announcements appear on your Overview and Notifications.'
            : isTeacher
            ? 'Direct messages with the school office and parents in your form class. School announcements appear on Overview and Notifications.'
            : 'Direct conversations with parents, teachers, and school staff. School announcements appear on Overview and Notifications.'
        }
        helpId={isParent ? 'parent-message-teacher' : isTeacher ? 'teacher-message-parent' : undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canPublishAnnouncements && (
              <button
                type="button"
                onClick={() => setAnnModal(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Post Announcement</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMsgSubject('');
                setMsgBody('');
                setMsgModal(true);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-semibold text-white hover:bg-brand-hover"
            >
              <Send className="h-3.5 w-3.5" />
              <span>New Message</span>
            </button>
          </div>
        }
      />

      {loading ? (
        <SkeletonRows rows={4} cols={2} />
      ) : threads.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No conversations yet"
          description={
            isParent
              ? 'Send a direct message to your child’s form teacher or the School Office.'
              : isTeacher
              ? 'Message the School Office or parents of students in your form class.'
              : 'Send a direct message to any parent, teacher, or staff member, or post a school-wide announcement.'
          }
          steps={
            isParent
              ? [
                  'Tap Start a conversation below',
                  'Pick the School Office or your child’s form teacher',
                  'Replies show up here and in your Notifications bell',
                ]
              : isTeacher
              ? [
                  'Tap Start a conversation to pick School Office or a parent in your form class',
                  'For class-wide news, ask the School Office to post an announcement',
                ]
              : [
                  'Tap New Message for a private chat with one person',
                  'Tap Post Announcement to reach all parents, all teachers, or one class',
                ]
          }
          helpId={isParent ? 'parent-message-teacher' : isTeacher ? 'teacher-message-parent' : undefined}
          action={
            contacts.length > 0 ? (
              <button
                type="button"
                onClick={() => setMsgModal(true)}
                className="min-h-[44px] rounded-lg bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover"
              >
                Start a conversation
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid min-h-[460px] grid-cols-1 overflow-hidden rounded-2xl border border-slate-200 bg-white md:grid-cols-[320px_1fr]">
          {/* Conversation List */}
          <div className={`${selectedPeerId ? 'hidden md:flex' : 'flex'} flex-col border-b border-slate-200 md:border-b-0 md:border-r`}>
            <div className="border-b border-slate-100 p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search conversations..."
                  className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs outline-none transition placeholder:text-slate-400 focus:border-brand focus:bg-white"
                />
              </div>
            </div>
            <div className="max-h-[520px] flex-1 divide-y divide-slate-100 overflow-y-auto">
              {filteredThreads.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-slate-500">No matching conversations.</p>
              ) : (
                filteredThreads.map((t) => {
                  const selected = t.peerId === selectedPeerId;
                  return (
                    <button
                      key={t.peerId}
                      type="button"
                      onClick={() => setSelectedPeerId(t.peerId)}
                      className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition ${
                        selected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <Avatar name={t.peerName} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-bold text-slate-900">{t.peerName}</p>
                          <span className="shrink-0 text-[10px] text-slate-400 tabular-nums">
                            {formatDateTime(t.lastMessage.created_at).split(',')[0]}
                          </span>
                        </div>
                        {t.peerRole && (
                          <p className="text-[11px] font-medium text-brand">{formatRoleLabel(t.peerRole)}</p>
                        )}
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <p className={`truncate text-xs ${t.unreadCount > 0 ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>
                            {t.lastMessage.sender_id === user?.id ? 'You: ' : ''}
                            {t.lastMessage.body}
                          </p>
                          {t.unreadCount > 0 && (
                            <span className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-[10px] font-bold text-white tabular-nums">
                              {t.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Active Conversation Thread */}
          <div className={`${selectedPeerId ? 'flex' : 'hidden md:flex'} flex-col bg-slate-50/40`}>
            {!activeThread ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
                <MessageSquare className="h-8 w-8 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-700">Select a conversation</p>
                <p className="mt-1 text-xs text-slate-500">Pick a thread from the left or start a new message.</p>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setSelectedPeerId(null)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 md:hidden"
                    aria-label="Back to conversations"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <Avatar name={activeThread.peerName} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-slate-900">{activeThread.peerName}</p>
                    <p className="truncate text-[11px] text-slate-500">
                      {activeThread.peerContext || (activeThread.peerRole ? formatRoleLabel(activeThread.peerRole) : 'School Member')}
                    </p>
                  </div>
                </div>

                <div className="max-h-[420px] flex-1 space-y-3 overflow-y-auto px-4 py-4">
                  {activeThread.messages.map((m) => {
                    const isMine = m.sender_id === user?.id;
                    const showSubject =
                      m.subject && m.subject !== 'Direct message' && !/^re:\s*direct message$/i.test(m.subject);
                    return (
                      <div key={m.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm sm:max-w-[72%] ${
                            isMine
                              ? 'rounded-br-sm bg-brand text-white'
                              : 'rounded-bl-sm border border-slate-200 bg-white text-slate-800'
                          }`}
                        >
                          {showSubject && (
                            <p className={`mb-1 text-[11px] font-semibold ${isMine ? 'text-blue-100' : 'text-brand'}`}>
                              {m.subject}
                            </p>
                          )}
                          <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                          <p className={`mt-1 text-[10px] tabular-nums ${isMine ? 'text-blue-100/90' : 'text-slate-400'}`}>
                            {formatDateTime(m.created_at)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={threadEndRef} />
                </div>

                {activeThread.canReply ? (
                  <form onSubmit={handleInlineReply} className="border-t border-slate-200 bg-white p-3">
                    <div className="flex items-end gap-2">
                      <textarea
                        rows={1}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleInlineReply();
                          }
                        }}
                        placeholder={`Reply to ${activeThread.peerName}...`}
                        className="max-h-28 min-h-[44px] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none transition focus:border-brand focus:bg-white"
                      />
                      <button
                        type="submit"
                        disabled={sendingReply || !replyText.trim()}
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Send</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="border-t border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        disabled
                        readOnly
                        value="You can no longer reply to this person"
                        aria-label="You can no longer reply to this person"
                        className="min-h-[44px] flex-1 cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-3.5 text-xs font-medium text-slate-500"
                      />
                      <button
                        type="button"
                        disabled
                        className="inline-flex min-h-[44px] shrink-0 cursor-not-allowed items-center justify-center gap-1.5 rounded-xl bg-slate-300 px-4 text-xs font-semibold text-white"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Send</span>
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <Modal open={annModal} onClose={() => setAnnModal(false)} title="Post School Announcement">
        <form onSubmit={handlePublishAnnouncement} className="space-y-3.5">
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Announcements appear on each member&apos;s Overview and in their Notification bell (not repeated in Messages).
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-700">Title</label>
            <input
              type="text"
              required
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Audience</label>
              <select
                value={annAudience}
                onChange={(e) => setAnnAudience(e.target.value as 'all' | 'teachers' | 'parents' | 'class')}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="all">Whole School</option>
                <option value="parents">Parents Only</option>
                <option value="teachers">Teachers Only</option>
                <option value="class">Specific Class</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Priority</label>
              <select
                value={annPriority}
                onChange={(e) => setAnnPriority(e.target.value as 'normal' | 'important' | 'urgent')}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="normal">Normal</option>
                <option value="important">Important</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>
          {annAudience === 'class' && (
            <div>
              <label className="block text-xs font-medium text-slate-700">Target Class</label>
              <select
                value={annClassId}
                onChange={(e) => setAnnClassId(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.arm}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700">Message</label>
            <textarea
              required
              rows={4}
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAnnModal(false)} className="min-h-[40px] rounded-lg border border-slate-200 px-4 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="min-h-[40px] rounded-lg bg-brand px-4 text-xs font-semibold text-white">
              {saving ? 'Publishing...' : 'Publish'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={msgModal} onClose={() => { setMsgModal(false); setPickerOpen(false); }} title="New Message">
        <form onSubmit={handleSendMessage} className="space-y-4">
          {contacts.length === 0 && (
            <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
              No one is available to message yet. Parents can message the school office and their child&apos;s form teacher; form teachers can message the school office and parents of their form class.
            </p>
          )}

          {/* Recipient Selection */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">To</label>
            {isParent ? (
              <div className="space-y-2">
                {officeContacts.map((c) => {
                  const selected = recipientId === c.user_id;
                  const name = getContactDisplayName(c);
                  return (
                    <button
                      key={c.user_id}
                      type="button"
                      onClick={() => setRecipientId(c.user_id)}
                      className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl border p-3 text-left transition ${
                        selected
                          ? 'border-brand bg-blue-50/70 ring-1 ring-brand/20'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-700">
                        <Building2 className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-900">School Office</p>
                        <p className="truncate text-xs text-slate-500">
                          {name}{duplicateNames.has(name.toLowerCase()) && c.profile.email ? ` · ${c.profile.email}` : ''}
                        </p>
                      </div>
                      {selected && <Check className="h-4 w-4 shrink-0 text-brand" />}
                    </button>
                  );
                })}

                {teacherContacts.map((c) => {
                  const selected = recipientId === c.user_id;
                  const name = getContactDisplayName(c);
                  return (
                    <button
                      key={c.user_id}
                      type="button"
                      onClick={() => setRecipientId(c.user_id)}
                      className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl border p-3 text-left transition ${
                        selected
                          ? 'border-brand bg-blue-50/70 ring-1 ring-brand/20'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <Avatar name={name} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-900">{name}</p>
                        <p className="truncate text-xs text-slate-600">{c.context || 'Form teacher'}</p>
                      </div>
                      {selected && <Check className="h-4 w-4 shrink-0 text-brand" />}
                    </button>
                  );
                })}

                {missingFormTeacherHints.length > 0 && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <p>
                      {missingFormTeacherHints.length === 1
                        ? `${missingFormTeacherHints[0].studentName}’s class (${missingFormTeacherHints[0].classLabel}) does not have a form teacher assigned yet. Message School Office if you need help.`
                        : `Some of your children’s classes do not have a form teacher assigned yet (${missingFormTeacherHints
                            .map((h) => `${h.studentName} · ${h.classLabel}`)
                            .join(', ')}). Message School Office if you need help.`}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                disabled={contacts.length === 0}
                onClick={() => {
                  setPickerSearch('');
                  setPickerOpen(true);
                }}
                className="flex min-h-[52px] w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
              >
                {selectedContact ? (
                  <>
                    <Avatar name={getContactDisplayName(selectedContact)} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {getContactDisplayName(selectedContact)}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {selectedContact.context || formatRoleLabel(selectedContact.role)}
                      </p>
                    </div>
                  </>
                ) : (
                  <span className="flex-1 text-sm text-slate-500">Choose a recipient...</span>
                )}
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Topic (optional)</label>
            <input
              type="text"
              value={msgSubject}
              onChange={(e) => setMsgSubject(e.target.value)}
              placeholder="e.g. Question about classwork"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-200 px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Message</label>
            <textarea
              required
              rows={4}
              value={msgBody}
              onChange={(e) => setMsgBody(e.target.value)}
              placeholder="Write your message..."
              className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setMsgModal(false);
                setPickerOpen(false);
              }}
              className="min-h-[44px] rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !recipientId || contacts.length === 0}
              className="min-h-[44px] rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
            >
              {saving ? 'Sending...' : 'Send Message'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Custom Recipient Picker (full-height bottom sheet on phones, centered sheet on desktop) */}
      {pickerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="no-print fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setPickerOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Choose recipient"
              className="flex h-[100dvh] w-full flex-col bg-white pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] shadow-2xl sm:h-[640px] sm:max-h-[85dvh] sm:max-w-lg sm:rounded-2xl sm:border sm:border-slate-200 sm:p-0"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Choose recipient</h2>
                  <p className="text-xs text-slate-500">
                    {isTeacher
                      ? 'School Office and parents of your form class'
                      : `${contacts.length} active member${contacts.length === 1 ? '' : 's'}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  aria-label="Close recipient picker"
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="shrink-0 space-y-3 border-b border-slate-200 bg-white px-4 py-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    autoFocus
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    placeholder={isTeacher ? 'Search parents, children, or classes...' : 'Search name, email, or child...'}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-brand focus:bg-white"
                  />
                </div>

                {isAdmin && (
                  <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1">
                    {([
                      { id: 'all', label: 'All' },
                      { id: 'office', label: 'Office' },
                      { id: 'teachers', label: 'Teachers' },
                      { id: 'parents', label: 'Parents' },
                    ] as const).map((seg) => (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={() => setAdminSegment(seg.id)}
                        className={`min-h-[38px] rounded-lg px-2 text-xs font-semibold transition ${
                          adminSegment === seg.id
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {seg.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto">
                {isTeacher ? (
                  <div>
                    {/* School Office */}
                    {filteredOfficeForTeacher.length > 0 && (
                      <div>
                        <div className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                          School Office
                        </div>
                        <div className="divide-y divide-slate-100">
                          {filteredOfficeForTeacher.map((c) => {
                            const name = getContactDisplayName(c);
                            const selected = recipientId === c.user_id;
                            return (
                              <button
                                key={c.user_id}
                                type="button"
                                onClick={() => {
                                  setRecipientId(c.user_id);
                                  setPickerOpen(false);
                                }}
                                className={`flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-left transition ${
                                  selected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                                }`}
                              >
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-700">
                                  <Building2 className="h-5 w-5" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-semibold text-slate-900">School Office</p>
                                  <p className="truncate text-xs text-slate-500">
                                    {name}{duplicateNames.has(name.toLowerCase()) && c.profile.email ? ` · ${c.profile.email}` : ''}
                                  </p>
                                </div>
                                {selected && <Check className="h-4 w-4 shrink-0 text-brand" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Parents grouped by class > child */}
                    {teacherGroupedParents.map((clsGroup) => (
                      <div key={clsGroup.classId}>
                        <div className="sticky top-0 z-10 border-y border-slate-100 bg-slate-50 px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                          {clsGroup.classLabel}
                        </div>
                        <div className="divide-y divide-slate-100">
                          {clsGroup.children.map((child) => (
                            <div key={child.studentId} className="bg-white">
                              <p className="px-4 pt-2.5 text-[11px] font-semibold text-slate-500">
                                {child.studentName}
                              </p>
                              {child.parents.map((p) => {
                                const name = getContactDisplayName(p);
                                const selected = recipientId === p.user_id;
                                return (
                                  <button
                                    key={`${child.studentId}:${p.user_id}`}
                                    type="button"
                                    onClick={() => {
                                      setRecipientId(p.user_id);
                                      setPickerOpen(false);
                                    }}
                                    className={`flex min-h-[52px] w-full items-center gap-3 px-4 py-2.5 text-left transition ${
                                      selected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                                    }`}
                                  >
                                    <Avatar name={name} size="sm" />
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-sm font-semibold text-slate-900">{name}</p>
                                      <p className="truncate text-xs text-slate-500">
                                        {duplicateNames.has(name.toLowerCase()) && p.profile.email
                                          ? p.profile.email
                                          : p.context || `Parent of ${child.studentName}`}
                                      </p>
                                    </div>
                                    {selected && <Check className="h-4 w-4 shrink-0 text-brand" />}
                                  </button>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}

                    {filteredOfficeForTeacher.length === 0 && teacherGroupedParents.length === 0 && (
                      <p className="px-4 py-10 text-center text-xs text-slate-500">
                        {pickerSearch.trim()
                          ? 'No matching contacts found.'
                          : 'You are not assigned as a form teacher yet, so only School Office can be messaged.'}
                      </p>
                    )}
                  </div>
                ) : adminSections.length === 0 ? (
                  <p className="px-4 py-10 text-center text-xs text-slate-500">
                    No matching contacts found.
                  </p>
                ) : (
                  adminSections.map((section) => (
                    <div key={section.key}>
                      <div className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                        {section.title} ({section.items.length})
                      </div>
                      <div className="divide-y divide-slate-100">
                        {section.items.map((c) => {
                          const name = getContactDisplayName(c);
                          const selected = recipientId === c.user_id;
                          const showEmail = duplicateNames.has(name.toLowerCase()) && Boolean(c.profile.email);
                          const roleChipTone = isAdminRole(c.role)
                            ? 'bg-slate-100 text-slate-700'
                            : c.role === 'teacher'
                            ? 'bg-blue-50 text-blue-700'
                            : 'bg-emerald-50 text-emerald-700';
                          return (
                            <button
                              key={c.user_id}
                              type="button"
                              onClick={() => {
                                setRecipientId(c.user_id);
                                setPickerOpen(false);
                              }}
                              className={`flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left transition ${
                                selected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                              }`}
                            >
                              <Avatar name={name} size="sm" />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <p className="truncate text-sm font-semibold text-slate-900">{name}</p>
                                  <span
                                    className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${roleChipTone}`}
                                  >
                                    {formatRoleLabel(c.role)}
                                  </span>
                                </div>
                                <p className="truncate text-xs text-slate-500">
                                  {c.context || formatRoleLabel(c.role)}
                                  {showEmail ? ` · ${c.profile.email}` : ''}
                                </p>
                              </div>
                              {selected && <Check className="h-4 w-4 shrink-0 text-brand" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
