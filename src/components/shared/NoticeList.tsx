import { Megaphone } from 'lucide-react';
import type { Announcement } from '../../types/database';

/** School announcements on a home page. Tapping one shows the whole text. */
export function NoticeList({ items }: { items: Announcement[] }) {
  return (
    <ul className="mt-1 divide-y divide-slate-200">
      {items.map((notice) => (
        <li key={notice.id}>
          <details className="group">
            <summary className="flex min-h-[72px] cursor-pointer list-none items-center gap-3.5 py-3 [&::-webkit-details-marker]:hidden">
              <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-brand">
                <Megaphone className="h-[22px] w-[22px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold leading-snug">{notice.title}</span>
                <span className="mt-0.5 line-clamp-1 text-sm text-slate-600 group-open:hidden">{notice.body}</span>
              </span>
            </summary>
            <p className="whitespace-pre-line pb-4 pl-[58px] text-sm text-slate-700">{notice.body}</p>
          </details>
        </li>
      ))}
    </ul>
  );
}
