import { useEffect, useMemo, useState } from 'react';
import { MessageCircle, PlayCircle } from 'lucide-react';
import { EdubridgeLogo } from '../ui/EdubridgeLogo';
import { useAuth } from '../../context/AuthContext';
import { buildSupportWhatsAppUrl } from '../../lib/brand';
import { getHelpById, getHelpForRole, type HelpArticle, type HelpRole } from '../../lib/helpContent';
import { triggerReplayTour } from '../../lib/tours';
import { btnMain, btnPlain, textLink } from '../ui/buttons';
import { List, ListRow } from '../ui/ListRow';
import { Modal, SearchInput } from '../ui/Primitives';

/** Step-by-step guides for one role. Opens from the "?" button, "How this works" links and search. */
export function HelpCenter({
  open,
  onClose,
  role,
  roleLabel,
  onNavigate,
  initialArticleId,
}: {
  open: boolean;
  onClose: () => void;
  role: HelpRole;
  roleLabel: string;
  onNavigate: (tab: string) => void;
  initialArticleId?: string | null;
}) {
  const { activeSchool, schoolIdentity } = useAuth();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<HelpArticle | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelected(getHelpById(initialArticleId) || null);
    setQuery('');
  }, [initialArticleId, open]);

  const articles = useMemo(() => {
    const all = getHelpForRole(role);
    const q = query.trim().toLowerCase();
    return q ? all.filter((a) => [a.title, a.summary, a.keywords, ...a.steps].some((text) => text.toLowerCase().includes(q))) : all;
  }, [query, role]);

  const support = (
    <a
      href={buildSupportWhatsAppUrl(activeSchool?.name || schoolIdentity.name, roleLabel)}
      target="_blank"
      rel="noreferrer"
      className={btnPlain}
    >
      <MessageCircle className="h-5 w-5" />
      Ask us on WhatsApp
    </a>
  );

  return (
    <Modal open={open} onClose={onClose} size="lg" title={selected ? selected.title : 'Help'} subtitle={selected?.summary}>
      {selected ? (
        <div className="space-y-5">
          <ol className="divide-y divide-slate-200 border-y border-slate-200">
            {selected.steps.map((step, i) => (
              <li key={step} className="flex gap-3.5 py-3.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-brand">{i + 1}</span>
                <span className="pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigate(selected.tab);
              }}
              className={btnMain}
            >
              Take me there
            </button>
            {support}
            <button type="button" onClick={() => setSelected(null)} className={`${textLink} justify-center`}>
              See all guides
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <SearchInput value={query} onChange={setQuery} placeholder="What do you need help with?" wide />
          {articles.length === 0 ? (
            <p className="py-6 text-center text-slate-600">Nothing found. Try a shorter word, or ask us on WhatsApp.</p>
          ) : (
            <List>
              {articles.map((a) => (
                <ListRow key={a.id} title={a.title} detail={a.summary} onClick={() => setSelected(a)} />
              ))}
            </List>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                window.setTimeout(() => triggerReplayTour(), 150);
              }}
              className={btnPlain}
            >
              <PlayCircle className="h-5 w-5" />
              Show me around
            </button>
            {support}
          </div>
          <p className="flex items-center justify-center gap-2 pt-2 text-sm text-slate-600">
            Powered by
            <EdubridgeLogo className="h-6" />
          </p>
        </div>
      )}
    </Modal>
  );
}
