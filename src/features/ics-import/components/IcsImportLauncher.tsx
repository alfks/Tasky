'use client';

// 사이드바의 "캘린더 파일 가져오기" 진입점(docs/specs/calendar-import.md). 다이얼로그는 지연 청크다 —
// 진입 폐포 예산이 얇아(CLAUDE.md 상태 블록) 이 파일에는 버튼과 `lazy()` 만 둔다.
import { lazy, Suspense, useState } from 'react';

const LazyIcsImportDialog = lazy(() =>
  import('@/features/ics-import/components/IcsImportDialog').then((m) => ({
    default: m.IcsImportDialog,
  })),
);

export function IcsImportLauncher() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-[var(--space-2)] rounded-[var(--radius-md)] px-[var(--space-3)] py-[var(--space-2)] text-left text-sm text-text hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <span aria-hidden="true">📅</span>
        <span>캘린더 파일 가져오기</span>
      </button>
      {open ? (
        <Suspense fallback={null}>
          <LazyIcsImportDialog onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}
