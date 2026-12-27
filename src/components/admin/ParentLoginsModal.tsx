import { Copy, MessageCircle } from 'lucide-react';
import { useSchool } from '../../context/AuthContext';
import { downloadCsv } from '../../lib/formatters';
import type { ParentLogin } from '../../lib/parentAccounts';
import { Modal } from '../ui/Primitives';
import { useToast } from '../ui/Toast';
import { ExportButton } from '../ui/ExportButton';

const loginUrl = () => window.location.origin;

function shareText(l: ParentLogin, schoolName: string): string {
  return [
    `Hello ${l.name}, your ${schoolName} parent portal account is ready.`,
    `Website: ${loginUrl()}`,
    `Email: ${l.email}`,
    `Password: ${l.password}`,
    l.children.length ? `Children: ${l.children.join(', ')}` : '',
    'Please sign in and change your password.',
  ]
    .filter(Boolean)
    .join('\n');
}

function waLink(l: ParentLogin, schoolName: string): string {
  const digits = l.phone.replace(/\D/g, '');
  const intl = digits.startsWith('234') ? digits : digits.startsWith('0') ? `234${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(shareText(l, schoolName))}`;
}

/** Shown after registering students: lets the admin hand logins to parents (WhatsApp/copy/CSV) when not on site. */
export function ParentLoginsModal({ logins, onClose }: { logins: ParentLogin[] | null; onClose: () => void }) {
  const { notify } = useToast();
  const { school } = useSchool();
  if (!logins) return null;

  const created = logins.filter((l) => l.status === 'created');
  const linked = logins.filter((l) => l.status === 'linked');
  const failed = logins.filter((l) => l.status === 'failed');

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify('success', 'Copied');
    } catch {
      notify('error', 'Could not copy', 'Select the text and copy it manually.');
    }
  };

  const loginExport = () => ({
    headers: ['Parent', 'Email', 'Phone', 'Temporary password', 'Children', 'Website'],
    rows: created.map((l) => [l.name, l.email, l.phone, l.password, l.children.join('; '), loginUrl()]),
  });

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Parent logins ready"
      subtitle="Share these now. Temporary passwords are shown only on this screen, so copy or download them before closing."
    >
      <div className="space-y-4">
        <p className="text-xs text-slate-600">
          {created.length} new login{created.length === 1 ? '' : 's'} created
          {linked.length > 0 && `, ${linked.length} linked to an existing parent account (their password is unchanged)`}
          {failed.length > 0 && `, ${failed.length} failed`}.
        </p>

        {created.length > 0 && (
          <div className="max-h-72 space-y-2 overflow-auto">
            {created.map((l) => (
              <div key={l.email} className="rounded-lg border border-slate-200 p-3 text-xs">
                <p className="font-semibold text-slate-900">{l.name}</p>
                <p className="mt-0.5 text-slate-600">
                  {l.email} · <span className="font-mono font-semibold text-slate-900">{l.password}</span>
                </p>
                <p className="text-slate-500">{l.children.join(', ')}</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => copy(shareText(l, school.name))} className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-slate-200 px-2.5 font-medium text-slate-700">
                    <Copy className="h-3.5 w-3.5" /> Copy message
                  </button>
                  {l.phone && (
                    <a href={waLink(l, school.name)} target="_blank" rel="noreferrer" className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-green-600 px-2.5 font-medium text-white">
                      <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {failed.length > 0 && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <p className="font-semibold">Could not create these logins (the students were still saved):</p>
            <ul className="mt-1 list-disc pl-4">
              {failed.map((l) => (
                <li key={l.email}>{l.email}: {l.error}</li>
              ))}
            </ul>
            <p className="mt-1">Fix the email, then add the parent from the Parents tab and link the child.</p>
          </div>
        )}

        <div className="flex justify-end gap-2">
          {created.length > 0 && (
            <ExportButton
              label="Logins"
              title="Parent Portal Logins"
              filename={`parent-logins-${new Date().toISOString().slice(0, 10)}`}
              load={loginExport}
            />
          )}
          <button type="button" onClick={onClose} className="min-h-[40px] rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white">
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}
