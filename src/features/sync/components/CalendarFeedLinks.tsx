'use client';

// 구독 주소를 캘린더 앱으로 넘기는 두 링크 — `CalendarFeedDialog` 의 일부(200줄 상한 때문에 분리).
import { googleAddUrl, toWebcal } from '@/features/sync/components/calendar-feed-links';

const LINK_CLASS =
  'inline-flex h-[var(--control-hit-min)] items-center rounded-[var(--radius-md)] border border-border px-[var(--space-3)] text-text hover:bg-surface-2';

export function CalendarFeedLinks({ url }: { url: string }) {
  return (
    <>
      <a href={googleAddUrl(url)} target="_blank" rel="noreferrer" className={LINK_CLASS}>
        구글 캘린더에 추가
      </a>
      <a href={toWebcal(url)} className={LINK_CLASS}>
        애플 캘린더에 추가
      </a>
    </>
  );
}
