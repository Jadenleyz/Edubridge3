import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  HelpCircle,
  MessageCircle,
  PlayCircle,
  Search,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { buildSupportWhatsAppUrl } from '../../lib/brand';
import { getHelpById, getHelpForRole, type HelpArticle, type HelpRole } from '../../lib/helpContent';
import { triggerReplayTour } from '../../lib/tours';
import { Modal } from '../ui/Primitives';

/**
 * Role-filtered Help Center bottom sheet / dialog.
 * Opens from the header "?" button, PageHeader "How this works", EmptyState guides, or Ctrl+K search.
 */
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
    if (initialArticleId) {
      const match = getHelpById(initialArticleId);
      setSelected(match || null);
    } else {
      setSelected(null);
    }
    setQuery('');
  }, [initialArticleId, open]);

  const roleArticles = useMemo(() => getHelpForRole(role), [role]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return roleArticles;
    return roleArticles.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q) ||
        a.steps.some((s) => s.toLowerCase().includes(q))
    );
  }, [query, roleArticles]);

  const supportUrl = buildSupportWhatsAppUrl(activeSchool?.name || schoolIdentity.name, roleLabel);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={selected ? selected.title : 'Help center'}
      subtitle={
        selected
          ? selected.summary
          : 'Quick step-by-step guides, guided tour, and WhatsApp support.'
      }
    >
      {selected ? (
        <div className="space-y-5">
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>All guides</span>
          </button>

          <ol className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            {selected.steps.map((step, i) => (
              <li key={i} className="flex items-start gap-3 text-sm text-slate-800">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white">
                  {i + 1}
                </span>
                <span className="pt-0.5 leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <a
              href={supportUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <MessageCircle className="h-4 w-4" />
              <span>Ask support on WhatsApp</span>
            </a>

            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigate(selected.tab);
              }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-hover"
            >
              <span>Take me there</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Search box */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search help (e.g. CSV, fees, results, WhatsApp)..."
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-2 focus:ring-brand/15"
            />
          </div>

          {/* Quick actions: Replay tour + Support */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                window.setTimeout(() => triggerReplayTour(), 150);
              }}
              className="flex min-h-[46px] items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 text-left text-xs font-semibold text-slate-800 hover:border-brand/40 hover:bg-blue-50/40"
            >
              <PlayCircle className="h-4 w-4 shrink-0 text-brand" />
              <span>Take the quick tour</span>
            </button>
            <a
              href={supportUrl}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-[46px] items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 text-left text-xs font-semibold text-emerald-900 hover:bg-emerald-100/70"
            >
              <MessageCircle className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>Contact support on WhatsApp</span>
            </a>
          </div>

          {/* Role-filtered "How do I..." cards */}
          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-slate-500">
              How do I... ({filtered.length})
            </p>
            {filtered.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-xs text-slate-500">
                No guides match &ldquo;{query}&rdquo;. Try a shorter word or tap WhatsApp support above.
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {filtered.map((article) => (
                  <button
                    key={article.id}
                    type="button"
                    onClick={() => setSelected(article)}
                    className="flex min-h-[68px] flex-col items-start justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-brand/40 hover:bg-slate-50"
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{article.title}</span>
                      <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{article.summary}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
