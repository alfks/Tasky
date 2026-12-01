'use client';

// 가져오기 미리보기 문구 — `IcsImportDialog` 의 일부(200줄 상한 때문에 분리).
import type { IcsImportPlan } from '@/domain/calendar-import/plan-ics-import';

import type { IcsPreview } from '@/features/ics-import/store/ics-import';

type IcsImportSummaryProps = { preview: IcsPreview; plan: IcsImportPlan };

export function IcsImportSummary({ preview, plan }: IcsImportSummaryProps) {
  const notes: string[] = [];
  if (plan.duplicates > 0) notes.push(`이미 있어서 건너뛰는 항목 ${plan.duplicates}개`);
  if (preview.simplified > 0)
    notes.push(`반복 규칙이 복잡해 첫 일정만 가져오는 일정 ${preview.simplified}건`);
  if (preview.capped > 0) notes.push(`너무 많이 반복돼 일부만 가져오는 일정 ${preview.capped}건`);
  if (plan.overLimit > 0)
    notes.push(`한 번에 2,000개까지라 가져오지 못하는 항목 ${plan.overLimit}개`);
  if (preview.broken > 0) notes.push(`형식이 깨져 읽지 못한 일정 ${preview.broken}건`);
  return (
    <div className="flex flex-col gap-[var(--space-1)] text-sm">
      <p className="font-medium text-text">
        {preview.fileName}: 일정 {preview.eventCount}건에서 할 일 {plan.created}개를 만들어요
      </p>
      <p className="text-xs text-muted">오늘 기준 30일 전부터 1년 뒤까지의 일정만 가져와요.</p>
      {notes.length > 0 ? (
        <ul className="list-disc pl-[var(--space-4)] text-xs text-muted">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
