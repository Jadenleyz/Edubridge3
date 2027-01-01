const TITLES = /^(mr|mrs|ms|miss|dr|prof|pastor|rev|sir|madam|alhaji|alhaja|chief|engr|barr|hon|deacon|deaconess)\.?$/i;

/** "Grace Okoro" is greeted as Grace; "Mrs Ngozi Obi" as Mrs Obi. */
export function greetingName(fullName?: string | null): string {
  const words = (fullName || '').trim().split(/\s+/).filter(Boolean);
  if (words.length > 1 && TITLES.test(words[0])) return `${words[0]} ${words[words.length - 1]}`;
  return words[0] || '';
}

export function greetingFor(fullName?: string | null, now: Date = new Date()): string {
  const hour = now.getHours();
  const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const name = greetingName(fullName);
  return name ? `${part}, ${name}` : part;
}

/** "Tuesday 12 January, Second Term" */
export function todayLine(termName?: string | null, now: Date = new Date()): string {
  const date = `${now.toLocaleDateString('en-GB', { weekday: 'long' })} ${now.getDate()} ${now.toLocaleDateString('en-GB', { month: 'long' })}`;
  return termName ? `${date}, ${termName}` : date;
}

/** "Mrs Ngozi Obi" becomes NO. */
export function initialsOf(fullName: string): string {
  const words = fullName.split(/\s+/).filter(Boolean);
  const names = words.length > 1 && TITLES.test(words[0]) ? words.slice(1) : words;
  return names.slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}
