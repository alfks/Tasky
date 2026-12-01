// `.ics` 가져오기(캘린더 파일 → 내 할 일) — 파일 읽기·미리보기·쓰기·화면 새로고침.
// 규칙은 `@/domain/calendar-import/*`(순수 함수)가 갖고, 이 파일은 그 함수들을 저장소·스토어에 잇는다.
// docs/specs/calendar-import.md. 지연 청크(`IcsImportDialog`)에서만 쓴다.
import { expandEvents } from '@/domain/calendar-import/ics-expand';
import type { Occurrence } from '@/domain/calendar-import/ics-expand';
import { parseIcs } from '@/domain/calendar-import/ics-parse';
import { planIcsImport, type IcsImportPlan } from '@/domain/calendar-import/plan-ics-import';
import type { Category } from '@/domain/category/category';
import { addCivilDays } from '@/domain/date/civil';
import type { CategoryId } from '@/domain/ids';
import type { Todo } from '@/domain/todo/todo';

import { getRepositories } from '@/repositories/container';

import { useCategoryStore } from '@/features/category';
import { useTodoStore } from '@/features/todo';

import { instantToLocal, nowIso, todayKey } from '@/lib/date';
import { newId } from '@/lib/id';

/** 가져올 파일 크기 상한(문자열로 메모리에 올린다). */
export const MAX_ICS_BYTES = 5 * 1024 * 1024;
/** 오늘 기준 과거·미래 가져오는 범위(일). */
export const IMPORT_PAST_DAYS = 30;
export const IMPORT_FUTURE_DAYS = 365;

export type IcsPreview = {
  fileName: string;
  eventCount: number;
  /** 형식이 깨져 읽지 못한 일정 수. */
  broken: number;
  occurrences: Occurrence[];
  simplified: number;
  capped: number;
};

export type ImportTargets = { categories: Category[]; todos: Todo[] };

export class IcsFileError extends Error {}

/** `Blob#text()` 는 일부 환경(jsdom)에 없어 `FileReader` 로 읽는다. */
function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new IcsFileError('파일을 읽지 못했어요.'));
    reader.readAsText(file);
  });
}

/** 파일을 읽어 일정을 펼친다. 크기·형식이 틀리면 `IcsFileError`. */
export async function readIcsFile(file: File): Promise<IcsPreview> {
  if (file.size > MAX_ICS_BYTES) throw new IcsFileError('파일이 너무 커요(5MB까지).');
  const { events, skipped } = parseIcs(await readText(file));
  if (events.length === 0 && skipped === 0) {
    throw new IcsFileError(
      '일정을 찾지 못했어요. 캘린더에서 내보낸 .ics 파일이 맞는지 확인해 주세요.',
    );
  }
  const today = todayKey();
  const expanded = expandEvents(events, {
    from: addCivilDays(today, -IMPORT_PAST_DAYS),
    to: addCivilDays(today, IMPORT_FUTURE_DAYS),
    utcToLocal: instantToLocal,
  });
  return {
    fileName: file.name,
    eventCount: events.length,
    broken: skipped,
    occurrences: expanded.occurrences,
    simplified: expanded.simplified,
    capped: expanded.capped,
  };
}

export async function loadImportTargets(): Promise<ImportTargets> {
  const repositories = getRepositories();
  const [categories, todos] = await Promise.all([
    repositories.categories.list({ includeClosed: false }),
    repositories.todos.listAll(),
  ]);
  return { categories, todos };
}

/** 미리보기·확정이 같은 계획을 쓴다 — 카테고리를 바꿀 때마다 다시 만든다(중복 판정이 카테고리마다 다르다). */
export function planFor(
  preview: IcsPreview,
  targets: ImportTargets,
  categoryId: CategoryId | null,
): IcsImportPlan {
  return planIcsImport({
    occurrences: preview.occurrences,
    categories: targets.categories,
    todos: targets.todos,
    categoryId,
    deps: { now: nowIso, id: newId },
  });
}

/** 한 트랜잭션으로 쓰고, 보고 있는 화면을 새로 읽는다. */
export async function commitImport(plan: IcsImportPlan): Promise<void> {
  await getRepositories().dataset.write(plan.writes);
  const todo = useTodoStore.getState();
  if (plan.category.isNew) await useCategoryStore.getState().load();
  if (todo.date !== null) await todo.loadDate(todo.date);
  // 날짜 스트립의 주 요약이 이 신호로 다시 계산된다(`ShellHeader#useSummaryRevision`).
  useTodoStore.setState((state) => ({ writeRevision: state.writeRevision + 1 }));
}
