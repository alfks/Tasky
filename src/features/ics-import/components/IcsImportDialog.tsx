'use client';

// `.ics` 가져오기 다이얼로그(docs/specs/calendar-import.md) — 파일 고르기 → 미리보기(개수·중복) →
// 도착 카테고리 선택 → 가져오기. 파일은 브라우저 안에서만 읽는다(서버로 보내지 않는다).
import { useEffect, useMemo, useRef, useState } from 'react';

import { IMPORT_CATEGORY_NAME } from '@/domain/calendar-import/plan-ics-import';
import type { CategoryId } from '@/domain/ids';

import { IcsImportSummary } from '@/features/ics-import/components/IcsImportSummary';
import {
  commitImport,
  IcsFileError,
  loadImportTargets,
  planFor,
  readIcsFile,
  type IcsPreview,
  type ImportTargets,
} from '@/features/ics-import/store/ics-import';

import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { pushToast } from '@/components/ui/Toast';

const NEW_CATEGORY = 'new';

type IcsImportDialogProps = { onClose: () => void };

export function IcsImportDialog({ onClose }: IcsImportDialogProps) {
  const [preview, setPreview] = useState<IcsPreview | null>(null);
  const [targets, setTargets] = useState<ImportTargets | null>(null);
  const [choice, setChoice] = useState<string>(NEW_CATEGORY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let alive = true;
    void loadImportTargets().then(
      (next) => alive && setTargets(next),
      () => alive && setError('저장된 데이터를 읽지 못했어요. 새로고침한 뒤 다시 시도해 주세요.'),
    );
    return () => {
      alive = false;
    };
  }, []);

  const categoryId = choice === NEW_CATEGORY ? null : (choice as CategoryId);
  const plan = useMemo(
    () => (preview !== null && targets !== null ? planFor(preview, targets, categoryId) : null),
    [preview, targets, categoryId],
  );

  const pick = async (file: File | undefined) => {
    if (file === undefined) return;
    setError(null);
    try {
      setPreview(await readIcsFile(file));
    } catch (e) {
      setPreview(null);
      setError(e instanceof IcsFileError ? e.message : '파일을 읽지 못했어요.');
    }
  };

  const run = async () => {
    if (plan === null) return;
    setBusy(true);
    try {
      await commitImport(plan);
      pushToast({ message: `할 일 ${plan.created}개를 '${plan.category.name}'에 가져왔어요.` });
      onClose();
    } catch {
      setError('가져오지 못했어요. 카테고리 수 상한을 넘었거나 저장에 실패했을 수 있어요.');
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="캘린더 파일 가져오기"
      description="Apple 캘린더에서 내보낸 .ics 파일의 일정을 내 할 일로 가져와요. (Apple 캘린더: 파일 → 내보내기 → 캘린더 내보내기)"
      initialFocusRef={closeRef}
      className="max-w-[480px]"
      footer={
        <>
          <Button ref={closeRef} variant="outline" onClick={onClose}>
            닫기
          </Button>
          <Button
            loading={busy}
            disabled={plan === null || plan.created === 0}
            onClick={() => void run()}
          >
            가져오기
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-[var(--space-3)] text-sm">
        <label className="flex flex-col gap-[var(--space-1)]">
          <span className="font-medium text-text">.ics 파일</span>
          <input
            type="file"
            accept=".ics,text/calendar"
            onChange={(e) => void pick(e.target.files?.[0])}
            className="text-text"
          />
        </label>
        {error === null ? null : (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        {preview !== null && plan !== null && targets !== null ? (
          <>
            <label className="flex flex-col gap-[var(--space-1)]">
              <span className="font-medium text-text">넣을 카테고리</span>
              <select
                value={choice}
                onChange={(e) => setChoice(e.target.value)}
                className="h-[var(--control-height)] rounded-[var(--radius-md)] border border-border bg-surface px-[var(--space-2)] text-text"
              >
                <option value={NEW_CATEGORY}>새 카테고리: {IMPORT_CATEGORY_NAME}</option>
                {targets.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.emoji === undefined ? c.name : `${c.emoji} ${c.name}`}
                  </option>
                ))}
              </select>
            </label>
            <IcsImportSummary preview={preview} plan={plan} />
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
