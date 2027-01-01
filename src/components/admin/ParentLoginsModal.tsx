import { Copy, MessageCircle } from 'lucide-react';
import { useSchool } from '../../context/AuthContext';
import type { ParentLogin } from '../../lib/parentAccounts';
import { Modal } from '../ui/Primitives';
import { useToast } from '../ui/Toast';
import { ExportButton } from '../ui/ExportButton';

const loginUrl = () => window.location.origin;

function shareText(l: ParentLogin, schoolName: string): string {
  return [
    `Hello ${l.name}, your ${schoolName} parent account is ready.`,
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
    <Modal open onClose={onClose} size="lg" title="Parents can now sign in" subtitle="Send these now. The passwords are not shown again.">
      <div className="space-y-4">
        {created.length > 0 && (
          <ul className="divide-y divide-slate-200">
            {created.map((l) => (
              <li key={l.email} className="py-4 first:pt-0">
                <p className="font-bold">{l.name}</p>
                <p className="text-sm text-slate-600 [overflow-wrap:anywhere]">{[l.children.join(', '), l.email].filter(Boolean).join('. ')}</p>
                <p className="text-sm">
                  Password: <span className="font-mono font-bold">{l.password}</span>
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {l.phone && (
                    <a href={waLink(l, school.name)} target="_blank" rel="noreferrer" className="btn-plain btn-small">
                      <MessageCircle className="h-4 w-4" /> WhatsApp
                    </a>
                  )}
                  <button type="button" onClick={() => copy(shareText(l, school.name))} className="btn-plain btn-small">
                    <Copy className="h-4 w-4" /> Copy
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {linked.length > 0 && (
          <p className="rounded-xl bg-slate-100 p-4 text-sm text-slate-700">
            {linked.map((l) => l.name).join(', ')} already had an account, so the child was added to it. The password is the same.
          </p>
        )}
        {failed.length > 0 && (
          <div className="rounded-xl bg-red-50 p-4 text-sm text-red-800">
            <p className="font-bold">These parents were not added. Their children were still saved.</p>
            <ul className="mt-1 space-y-1">
              {failed.map((l) => (
                <li key={l.email}>
                  {l.email}: {l.error}
                </li>
              ))}
            </ul>
            <p className="mt-1">Check the email, then add the parent on the Parents page.</p>
          </div>
        )}
        {created.length > 0 && (
          <ExportButton
            label="Logins"
            title="Parent logins"
            filename={`parent-logins-${new Date().toISOString().slice(0, 10)}`}
            load={loginExport}
          />
        )}
        <button type="button" onClick={onClose} className="btn-main w-full">
          Done
        </button>
      </div>
    </Modal>
  );
}
