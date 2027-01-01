import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Check, ChevronRight, Megaphone, MessageSquare, PenLine, Search, Send } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/formatters';
import { requireSupabase, supabase } from '../../lib/supabase';
import type { Announcement, MessageRecord, Profile, SchoolClass } from '../../types/database';
import { PageBand, StickyAction, SubPage, useIsDesktop } from '../layout/Band';
import { Chips } from '../ui/Chips';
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
  if (isAdminRole(role)) return 'School office';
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

type Group = 'all' | 'teachers' | 'parents' | 'office';

function groupOf(role: string): Group | null {
  if (isAdminRole(role)) return 'office';
  if (role === 'teacher') return 'teachers';
  if (role === 'parent') return 'parents';
  return null;
}

/** The time for today, the day for anything older. */
function shortWhen(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
}

const NO_NOTICES: Announcement[] = [];

/** `notices` are the school notices this person may see. Admins see every recent one. */
export function CommunicationModule({
  allowAnnouncements = true,
  notices = NO_NOTICES,
}: {
  allowAnnouncements?: boolean;
  notices?: Announcement[];
}) {
  const isDesktop = useIsDesktop();
  const { activeSchool, user, activeMembership } = useAuth();
  const { notify } = useToast();

  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [group, setGroup] = useState<Group>('all');
  const [noticeId, setNoticeId] = useState<string | null>(null);
  const [allNotices, setAllNotices] = useState<Announcement[]>([]);
  const shownNotices = allowAnnouncements ? allNotices : notices;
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
      const [msgRes, memRes, ctxRes, clsRes, annRes] = await Promise.all([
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
        allowAnnouncements
          ? sb
              .from('announcements')
              .select('*')
              .eq('school_id', activeSchool.id)
              .order('published_at', { ascending: false })
              .limit(30)
          : null,
      ]);

      if (msgRes.error) throw msgRes.error;
      if (memRes.error) throw memRes.error;

      const contextMap = new Map<string, string>();
      if (!ctxRes.error && Array.isArray(ctxRes.data)) {
        (ctxRes.data as Array<{ user_id: string; context: string | null }>).forEach((row) => {
          if (row.user_id && row.context) contextMap.set(row.user_id, row.context);
        });
      }

      if (annRes && !annRes.error) setAllNotices((annRes.data as Announcement[]) || []);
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
      notify('error', 'Messages did not load', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [activeMembership?.role, activeSchool, allowAnnouncements, notify, user]);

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

  const activeThread = useMemo(
    () => (selectedPeerId ? threads.find((t) => t.peerId === selectedPeerId) || null : null),
    [selectedPeerId, threads]
  );

  // Auto-select first thread on desktop when none is selected
  useEffect(() => {
    if (isDesktop && !selectedPeerId && threads.length > 0) setSelectedPeerId(threads[0].peerId);
  }, [isDesktop, selectedPeerId, threads]);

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

      notify('success', 'Notice sent', 'It is on their home page and in their notifications.');
      setAnnModal(false);
      setAnnTitle('');
      setAnnBody('');
      await loadData();
    } catch (err) {
      notify('error', 'The notice was not sent', err instanceof Error ? err.message : undefined);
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
      setNoticeId(null);
      setSelectedPeerId(recipientId);
      setMsgSubject('');
      setMsgBody('');
      await loadData();
    } catch (err) {
      notify('error', 'The message was not sent', err instanceof Error ? err.message : undefined);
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
      notify('error', 'The reply was not sent', err instanceof Error ? err.message : undefined);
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
      if (items.length > 0) sections.push({ key: 'office', title: 'School office', items });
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

  const choose = (id: string) => {
    setRecipientId(id);
    setPickerOpen(false);
  };
  /** Adds the email when two people have the same name. */
  const describe = (c: ContactItem, text: string) =>
    duplicateNames.has(getContactDisplayName(c).toLowerCase()) && c.profile.email ? `${text}, ${c.profile.email}` : text;

  const openNew = (to = '') => {
    setMsgSubject('');
    setMsgBody('');
    if (to) setRecipientId(to);
    setMsgModal(true);
  };
  const closeConversation = useCallback(() => {
    setSelectedPeerId(null);
    setReplyText('');
  }, []);
  const closeNotice = useCallback(() => setNoticeId(null), []);

  const chipOptions: Array<{ id: Group; label: string }> = isParent
    ? [
        { id: 'all', label: 'Everyone' },
        { id: 'teachers', label: 'Teachers' },
        { id: 'office', label: 'School office' },
      ]
    : [
        { id: 'all', label: 'Everyone' },
        { id: 'parents', label: 'Parents' },
        ...(isTeacher ? [] : [{ id: 'teachers' as const, label: 'Teachers' }]),
        { id: 'office', label: 'School office' },
      ];

  const query = searchQuery.trim().toLowerCase();
  const rows = [
    ...threads
      .filter((t) => group === 'all' || groupOf(t.peerRole) === group)
      .filter(
        (t) =>
          !query ||
          `${t.peerName} ${formatRoleLabel(t.peerRole)} ${t.peerContext} ${t.lastMessage.body} ${t.lastMessage.subject || ''}`
            .toLowerCase()
            .includes(query)
      )
      .map((thread) => ({ at: thread.lastMessage.created_at, thread, notice: null })),
    ...shownNotices
      .filter(() => group === 'all' || group === 'office')
      .filter((n) => !query || `${n.title} ${n.body}`.toLowerCase().includes(query))
      .map((notice) => ({ at: notice.published_at, thread: null, notice })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  const openNotice = noticeId ? shownNotices.find((n) => n.id === noticeId) || null : null;
  const writeLabel = isParent ? 'Write to the school' : 'Write a message';
  const noticeAudience = (n: Announcement) => {
    if (n.target_audience === 'teachers') return 'Sent to teachers';
    if (n.target_audience === 'parents') return 'Sent to parents';
    if (n.target_audience === 'class') {
      const cls = classes.find((c) => c.id === n.target_class_id);
      return cls ? `Sent to ${cls.name} ${cls.arm}`.trim() : 'Sent to one class';
    }
    return 'Sent to the whole school';
  };

  const noticeBody = (n: Announcement) => (
    <article>
      <h2 className="text-2xl font-bold leading-tight">{n.title}</h2>
      <p className="mt-1 text-sm text-slate-600">
        {formatDateTime(n.published_at)}. {noticeAudience(n)}.
      </p>
      <p className="mt-5 max-w-prose whitespace-pre-wrap text-base leading-relaxed [overflow-wrap:anywhere]">{n.body}</p>
    </article>
  );

  const bubbles = activeThread && (
    <ol className="space-y-4">
      {activeThread.messages.map((m) => {
        const isMine = m.sender_id === user?.id;
        const showSubject = m.subject && !/^(re:\s*)*direct message$/i.test(m.subject);
        return (
          <li key={m.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-4 py-3 text-base leading-relaxed [overflow-wrap:anywhere] lg:max-w-[70%] ${
                isMine ? 'rounded-br-md bg-brand text-white' : 'rounded-bl-md bg-slate-100 text-slate-900'
              }`}
            >
              {showSubject && <p className="mb-1 font-bold">{m.subject}</p>}
              <p className="whitespace-pre-wrap">{m.body}</p>
            </div>
            <p className="mt-1 px-1 text-sm text-slate-600">{formatDateTime(m.created_at)}</p>
          </li>
        );
      })}
    </ol>
  );

  const replyBox = activeThread?.canReply && (
    <form onSubmit={handleInlineReply} className="flex items-end gap-2">
      <textarea
        rows={1}
        value={replyText}
        onChange={(e) => setReplyText(e.target.value)}
        onKeyDown={(e) => {
          if (isDesktop && e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void handleInlineReply();
          }
        }}
        aria-label={`Your reply to ${activeThread.peerName}`}
        placeholder="Write a reply"
        className="field max-h-28 min-w-0 flex-1 resize-none"
      />
      <button type="submit" disabled={sendingReply || !replyText.trim()} className="btn-main shrink-0">
        <Send className="h-5 w-5" />
        <span>{sendingReply ? 'Sending' : 'Send'}</span>
      </button>
    </form>
  );
  const noReply = activeThread && !activeThread.canReply && (
    <p className="rounded-xl bg-slate-100 p-4 text-sm text-slate-700">You can no longer reply to this person.</p>
  );

  // On phones a conversation or a notice is a page of its own.
  if (!isDesktop && activeThread) {
    return (
      <SubPage key={activeThread.peerId} id={`chat:${activeThread.peerId}`} onClose={closeConversation}>
        <PageHeader
          title={activeThread.peerName}
          subtitle={activeThread.peerContext || formatRoleLabel(activeThread.peerRole)}
          barActions={null}
        />
        {bubbles}
        {noReply && <div className="mt-5">{noReply}</div>}
        <div ref={threadEndRef} className="scroll-mb-40" />
        {replyBox && <StickyAction>{replyBox}</StickyAction>}
      </SubPage>
    );
  }
  if (!isDesktop && openNotice) {
    return (
      <SubPage id={`notice:${openNotice.id}`} onClose={closeNotice}>
        <PageHeader title="School notice" barActions={null} />
        {noticeBody(openNotice)}
      </SubPage>
    );
  }

  const list = (
    <ul className="divide-y divide-slate-200">
      {rows.map(({ at, thread, notice }) => {
        const selected = isDesktop && (thread ? !noticeId && thread.peerId === selectedPeerId : notice!.id === noticeId);
        const unread = thread?.unreadCount || 0;
        return (
          <li key={thread ? thread.peerId : notice!.id}>
            <button
              type="button"
              aria-current={selected ? 'true' : undefined}
              onClick={() => {
                setReplyText('');
                if (thread) {
                  setNoticeId(null);
                  setSelectedPeerId(thread.peerId);
                } else {
                  setNoticeId(notice!.id);
                }
              }}
              className={`flex min-h-[72px] w-full items-start gap-3.5 py-3.5 text-left lg:rounded-xl lg:px-3 ${
                selected ? 'bg-slate-100' : 'hover:bg-slate-50'
              }`}
            >
              {thread ? (
                groupOf(thread.peerRole) === 'office' && !isAdmin ? (
                  <OfficeIcon />
                ) : (
                  <Avatar name={thread.peerName} />
                )
              ) : (
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent">
                  <Megaphone className="h-5 w-5" />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-base font-bold">
                    {thread ? (groupOf(thread.peerRole) === 'office' && !isAdmin ? 'School office' : thread.peerName) : isAdmin ? notice!.title : 'School notice'}
                  </span>
                  <span className="shrink-0 text-sm text-slate-600">{shortWhen(at)}</span>
                </span>
                <span className="flex items-start justify-between gap-3">
                  <span className={`line-clamp-2 min-w-0 text-sm ${unread ? 'font-bold text-slate-900' : 'text-slate-600'}`}>
                    {thread
                      ? `${thread.lastMessage.sender_id === user?.id ? 'You: ' : ''}${thread.lastMessage.body}`
                      : isAdmin
                      ? `${noticeAudience(notice!)}. ${notice!.body}`
                      : `${notice!.title}. ${notice!.body}`}
                  </span>
                  {unread > 0 && (
                    <span className="flex h-6 min-w-[24px] shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-sm font-bold text-white">
                      {unread}
                      <span className="sr-only"> new</span>
                    </span>
                  )}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div>
      <PageHeader
        title="Messages"
        actions={
          <>
            {canPublishAnnouncements && (
              <button type="button" onClick={() => setAnnModal(true)} className="btn-plain">
                <Megaphone className="h-5 w-5" />
                <span>Send a school notice</span>
              </button>
            )}
            <button type="button" onClick={() => openNew()} className="btn-main">
              <PenLine className="h-5 w-5" />
              <span>{writeLabel}</span>
            </button>
          </>
        }
        barActions={null}
      />

      {!isDesktop && (
        <PageBand>
          <Chips label="Show messages from" value={group} options={chipOptions} onChange={setGroup} onBand />
        </PageBand>
      )}

      {loading ? (
        <SkeletonRows rows={4} cols={2} />
      ) : threads.length === 0 && shownNotices.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No messages yet"
          description={
            isParent
              ? 'Write to your child’s form teacher or the school office. Their replies show here.'
              : isTeacher
              ? 'Write to the school office, or to parents of the class you are form teacher of.'
              : 'Write to one parent or teacher, or send a notice to the whole school.'
          }
          helpId={isParent ? 'parent-message-teacher' : isTeacher ? 'teacher-message-parent' : undefined}
          action={
            !isDesktop && canPublishAnnouncements ? (
              <button type="button" onClick={() => setAnnModal(true)} className="btn-plain">
                <Megaphone className="h-5 w-5" />
                Send a school notice
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="lg:grid lg:grid-cols-[380px_minmax(0,1fr)] lg:gap-10">
          <div className="lg:max-h-[calc(100dvh-170px)] lg:overflow-y-auto lg:pr-1">
            {!isDesktop && canPublishAnnouncements && (
              <button type="button" onClick={() => setAnnModal(true)} className="btn-plain mb-4 w-full">
                <Megaphone className="h-5 w-5" />
                <span>Send a school notice</span>
              </button>
            )}
            {isDesktop && (
              <div className="mb-3">
                <Chips label="Show messages from" value={group} options={chipOptions} onChange={setGroup} />
              </div>
            )}
            {(threads.length + shownNotices.length > 6 || query) && (
              <div className="relative mb-2">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Find a message"
                  placeholder="Find a message"
                  className="field w-full !pl-11"
                />
              </div>
            )}
            {rows.length === 0 ? (
              <p className="py-8 text-center text-slate-600">
                {query ? 'No message matches your search.' : 'No messages here yet.'}
              </p>
            ) : (
              list
            )}
          </div>

          {isDesktop && (
            <div className="flex h-[calc(100dvh-170px)] min-h-[420px] flex-col border-l border-slate-200 pl-10">
              {openNotice ? (
                <div className="overflow-y-auto">{noticeBody(openNotice)}</div>
              ) : activeThread ? (
                <>
                  <div className="flex items-center gap-3.5 border-b border-slate-200 pb-4">
                    <Avatar name={activeThread.peerName} />
                    <div className="min-w-0">
                      <h2 className="truncate text-xl font-bold">{activeThread.peerName}</h2>
                      <p className="truncate text-sm text-slate-600">
                        {activeThread.peerContext || formatRoleLabel(activeThread.peerRole)}
                      </p>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto py-5 pr-1">
                    {bubbles}
                    <div ref={threadEndRef} />
                  </div>
                  <div className="[&_.btn-main]:border-2 [&_.btn-main]:border-brand [&_.btn-main]:bg-white [&_.btn-main]:text-brand">
                    {replyBox || noReply}
                  </div>
                </>
              ) : (
                <p className="m-auto text-slate-600">Choose a message to read it.</p>
              )}
            </div>
          )}
        </div>
      )}

      {!loading && (
        <StickyAction>
          <button type="button" onClick={() => openNew()} className="btn-main">
            <PenLine className="h-5 w-5" />
            <span>{writeLabel}</span>
          </button>
        </StickyAction>
      )}

      <Modal
        open={annModal}
        onClose={() => setAnnModal(false)}
        title="Send a school notice"
        subtitle="It shows on their home page and in their notifications."
      >
        <form onSubmit={handlePublishAnnouncement} className="space-y-4">
          <div>
            <label className="label" htmlFor="notice-title">Title</label>
            <input
              id="notice-title"
              type="text"
              required
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              className="field mt-1.5 w-full"
            />
          </div>
          <div>
            <label className="label" htmlFor="notice-body">Message</label>
            <textarea
              id="notice-body"
              required
              rows={4}
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              className="field mt-1.5 w-full"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="notice-to">Who gets it</label>
              <select
                id="notice-to"
                value={annAudience}
                onChange={(e) => setAnnAudience(e.target.value as typeof annAudience)}
                className="field mt-1.5 w-full"
              >
                <option value="all">Whole school</option>
                <option value="parents">Parents</option>
                <option value="teachers">Teachers</option>
                <option value="class">One class</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="notice-priority">How urgent</label>
              <select
                id="notice-priority"
                value={annPriority}
                onChange={(e) => setAnnPriority(e.target.value as typeof annPriority)}
                className="field mt-1.5 w-full"
              >
                <option value="normal">Normal</option>
                <option value="important">Important</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>
          {annAudience === 'class' && (
            <div>
              <label className="label" htmlFor="notice-class">Class</label>
              <select
                id="notice-class"
                value={annClassId}
                onChange={(e) => setAnnClassId(e.target.value)}
                className="field mt-1.5 w-full"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.arm}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button type="submit" disabled={saving} className="btn-main w-full">
            {saving ? 'Sending' : 'Send notice'}
          </button>
        </form>
      </Modal>

      <Modal
        open={msgModal}
        onClose={() => {
          setMsgModal(false);
          setPickerOpen(false);
        }}
        title={writeLabel}
      >
        <form onSubmit={handleSendMessage} className="space-y-4">
          <div>
            <p className="label">To</p>
            {contacts.length === 0 ? (
              <p className="mt-1.5 rounded-xl bg-amber-50 p-4 text-sm text-amber-950">
                {isParent
                  ? 'There is no one to write to yet. The school office and your child’s form teacher show here.'
                  : 'There is no one to write to yet.'}
              </p>
            ) : isParent ? (
              <div className="divide-y divide-slate-200">
                {[...officeContacts, ...teacherContacts].map((c) => (
                  <PersonRow
                    key={c.user_id}
                    name={isAdminRole(c.role) ? 'School office' : getContactDisplayName(c)}
                    detail={isAdminRole(c.role) ? describe(c, getContactDisplayName(c)) : c.context || 'Form teacher'}
                    office={isAdminRole(c.role)}
                    selected={recipientId === c.user_id}
                    onClick={() => setRecipientId(c.user_id)}
                  />
                ))}
                {missingFormTeacherHints.length > 0 && (
                  <p className="pt-3 text-sm text-slate-600">
                    {missingFormTeacherHints.length === 1
                      ? `${missingFormTeacherHints[0].studentName}’s class has no form teacher yet.`
                      : `These children’s classes have no form teacher yet: ${missingFormTeacherHints
                          .map((h) => h.studentName)
                          .join(', ')}.`}{' '}
                    Write to the school office.
                  </p>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setPickerSearch('');
                  setPickerOpen(true);
                }}
                className="mt-1.5 flex min-h-[56px] w-full items-center gap-3 rounded-xl border border-slate-400 bg-white px-3.5 py-2 text-left hover:bg-slate-50"
              >
                {selectedContact ? (
                  <>
                    <Avatar name={getContactDisplayName(selectedContact)} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">{getContactDisplayName(selectedContact)}</span>
                      <span className="block truncate text-sm text-slate-600">
                        {selectedContact.context || formatRoleLabel(selectedContact.role)}
                      </span>
                    </span>
                  </>
                ) : (
                  <span className="flex-1 text-slate-600">Choose a person</span>
                )}
                <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" />
              </button>
            )}
          </div>

          <div>
            <label className="label" htmlFor="message-body">Message</label>
            <textarea
              id="message-body"
              required
              rows={4}
              value={msgBody}
              onChange={(e) => setMsgBody(e.target.value)}
              className="field mt-1.5 w-full"
            />
          </div>
          <div>
            <label className="label" htmlFor="message-topic">What it is about (you can leave this empty)</label>
            <input
              id="message-topic"
              type="text"
              value={msgSubject}
              onChange={(e) => setMsgSubject(e.target.value)}
              className="field mt-1.5 w-full"
            />
          </div>
          <button type="submit" disabled={saving || !recipientId || !msgBody.trim()} className="btn-main w-full">
            <Send className="h-5 w-5" />
            {saving ? 'Sending' : 'Send message'}
          </button>
        </form>
      </Modal>

      <Modal open={msgModal && pickerOpen} onClose={() => setPickerOpen(false)} title="Choose a person">
        <div className="min-h-[60dvh] sm:min-h-[420px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              aria-label="Find a person"
              placeholder={isTeacher ? 'Parent, child or class' : 'Name or email'}
              className="field w-full !pl-11"
            />
          </div>
          {isAdmin && (
            <div className="mt-3">
              <Chips
                label="Show people"
                value={adminSegment}
                onChange={setAdminSegment}
                options={[
                  { id: 'all', label: 'Everyone' },
                  { id: 'parents', label: 'Parents' },
                  { id: 'teachers', label: 'Teachers' },
                  { id: 'office', label: 'Office' },
                ]}
              />
            </div>
          )}

          {isTeacher ? (
            <>
              {filteredOfficeForTeacher.length > 0 && (
                <PeopleGroup title="School office">
                  {filteredOfficeForTeacher.map((c) => (
                    <PersonRow
                      key={c.user_id}
                      name="School office"
                      detail={describe(c, getContactDisplayName(c))}
                      office
                      selected={recipientId === c.user_id}
                      onClick={() => choose(c.user_id)}
                    />
                  ))}
                </PeopleGroup>
              )}
              {teacherGroupedParents.map((g) => (
                <PeopleGroup key={g.classId} title={`${g.classLabel} parents`}>
                  {g.children.flatMap((child) =>
                    child.parents.map((p) => (
                      <PersonRow
                        key={`${child.studentId}:${p.user_id}`}
                        name={getContactDisplayName(p)}
                        detail={describe(p, `Parent of ${child.studentName}`)}
                        selected={recipientId === p.user_id}
                        onClick={() => choose(p.user_id)}
                      />
                    ))
                  )}
                </PeopleGroup>
              ))}
              {filteredOfficeForTeacher.length === 0 && teacherGroupedParents.length === 0 && (
                <p className="py-10 text-center text-slate-600">
                  {pickerSearch.trim() ? 'No one matches your search.' : 'There is no one to write to yet.'}
                </p>
              )}
              {!pickerSearch.trim() && teacherParentLinks.length === 0 && filteredOfficeForTeacher.length > 0 && (
                <p className="mt-4 text-sm text-slate-600">Form teachers can also write to the parents of their class.</p>
              )}
            </>
          ) : adminSections.length === 0 ? (
            <p className="py-10 text-center text-slate-600">No one matches your search.</p>
          ) : (
            adminSections.map((section) => (
              <PeopleGroup key={section.key} title={section.title}>
                {section.items.map((c) => (
                  <PersonRow
                    key={c.user_id}
                    name={getContactDisplayName(c)}
                    detail={describe(c, c.context || formatRoleLabel(c.role))}
                    selected={recipientId === c.user_id}
                    onClick={() => choose(c.user_id)}
                  />
                ))}
              </PeopleGroup>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}

function OfficeIcon() {
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-100 text-brand">
      <Building2 className="h-5 w-5" />
    </span>
  );
}

function PeopleGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="text-base font-bold">{title}</h3>
      <div className="divide-y divide-slate-200">{children}</div>
    </section>
  );
}

function PersonRow({
  name,
  detail,
  office = false,
  selected,
  onClick,
}: {
  name: string;
  detail: string;
  office?: boolean;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className="flex min-h-[64px] w-full items-center gap-3.5 py-2.5 text-left hover:bg-slate-50"
    >
      {office ? <OfficeIcon /> : <Avatar name={name} />}
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold [overflow-wrap:anywhere]">{name}</span>
        <span className="block text-sm text-slate-600 [overflow-wrap:anywhere]">{detail}</span>
      </span>
      <span
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
          selected ? 'border-brand bg-brand text-white' : 'border-slate-400'
        }`}
      >
        {selected && <Check className="h-4 w-4" strokeWidth={3} />}
      </span>
    </button>
  );
}
