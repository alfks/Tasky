'use client';

// 캘린더 피드 옵션(담을 항목·공개 카테고리만) — `CalendarFeedDialog` 의 본문 일부(200줄 상한 때문에 분리).
import type { FeedKind } from '@/domain/calendar-feed/ics';

import type { CalendarFeedInput } from '@/repositories/sync-transport';

const KIND_LABEL: Record<FeedKind, string> = {
  event: '종일 일정 (구글·애플 모두 보여요)',
  todo: '할 일/미리 알림 (애플만 보여요)',
  both: '둘 다',
};

type CalendarFeedOptionsProps = {
  kind: FeedKind;
  publicOnly: boolean;
  disabled: boolean;
  onChange: (next: Pick<CalendarFeedInput, 'kind' | 'publicOnly'>) => void;
};

export function CalendarFeedOptions({
  kind,
  publicOnly,
  disabled,
  onChange,
}: CalendarFeedOptionsProps) {
  return (
    <fieldset className="flex flex-col gap-[var(--space-1)]" disabled={disabled}>
      <legend className="mb-[var(--space-1)] font-medium text-text">담을 항목</legend>
      {(['event', 'todo', 'both'] as const).map((option) => (
        <label key={option} className="flex items-center gap-[var(--space-2)] text-text">
          <input
            type="radio"
            name="calendar-feed-kind"
            checked={kind === option}
            onChange={() => onChange({ kind: option })}
          />
          {KIND_LABEL[option]}
        </label>
      ))}
      <label className="mt-[var(--space-1)] flex items-center gap-[var(--space-2)] text-text">
        <input
          type="checkbox"
          checked={publicOnly}
          onChange={(e) => onChange({ publicOnly: e.target.checked })}
        />
        공개 카테고리의 할 일만 담기
      </label>
    </fieldset>
  );
}
