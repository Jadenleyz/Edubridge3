import { schoolInitials, SCHOOL } from '../../lib/school';
import { useOptionalSchool } from '../../context/AuthContext';

/** School crest: uploaded logo when available, otherwise a clean monogram. */
export function SchoolMark({
  name,
  logoUrl,
  size = 'md',
  tone = 'gold',
}: {
  name?: string;
  logoUrl?: string | null;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'gold' | 'navy';
}) {
  const live = useOptionalSchool();
  const resolvedName = name || live?.school.name || SCHOOL.name;
  const resolvedLogo = logoUrl !== undefined ? logoUrl : live?.school.logoUrl || SCHOOL.logoUrl;
  const dim = size === 'xl' ? 'h-16 w-16 text-2xl' : size === 'lg' ? 'h-14 w-14 text-xl' : size === 'sm' ? 'h-9 w-9 text-sm' : 'h-11 w-11 text-base';
  if (resolvedLogo) {
    return (
      <img
        src={resolvedLogo}
        alt={`${resolvedName} logo`}
        referrerPolicy="no-referrer"
        className={`${dim} shrink-0 rounded-xl bg-white object-contain p-0.5`}
      />
    );
  }
  return (
    <div
      aria-hidden="true"
      className={`${dim} flex shrink-0 items-center justify-center rounded-xl font-display font-bold ${
        tone === 'gold' ? 'bg-accent text-on-accent' : 'bg-brand text-accent-light'
      }`}
    >
      {schoolInitials(resolvedName)}
    </div>
  );
}
