// 가져온 항목 → 할 일·카테고리 쓰기 계획. 순수 함수 — docs/specs/calendar-import.md.
// 스키마를 건드리지 않는다: 중복 판정은 "같은 카테고리·날짜·제목" 이다(원본 UID 를 저장하지 않는다).
import type { Occurrence } from '@/domain/calendar-import/ics-expand';
import type { Category } from '@/domain/category/category';
import { createCategory } from '@/domain/category/category.rules';
import type { DatasetWrite } from '@/domain/dataset';
import type { DateKey } from '@/domain/date/date-key';
import type { CategoryId } from '@/domain/ids';
import type { MetaDeps } from '@/domain/meta';
import { PALETTE } from '@/domain/theme/palette';
import { todosInGroup } from '@/domain/todo/ordering';
import type { Todo } from '@/domain/todo/todo';
import { createTodo, normalizeTodoTitle, TODO_TITLE_MAX_LENGTH } from '@/domain/todo/todo.rules';

/** 새 카테고리를 고르면 만들어지는(이미 있으면 재사용하는) 카테고리. */
export const IMPORT_CATEGORY_NAME = '가져온 일정';
const IMPORT_CATEGORY_EMOJI = '📅';
/** 한 번에 만들 수 있는 할 일 수 상한 — 한 트랜잭션 크기를 묶는다. */
export const MAX_IMPORT_TODOS = 2000;

export type IcsImportPlan = {
  writes: DatasetWrite[];
  /** 새로 만들 할 일 수. */
  created: number;
  /** 같은 날짜·제목이 이미 있어 건너뛴 수. */
  duplicates: number;
  /** 상한(2,000)을 넘어 잘려 나간 수. */
  overLimit: number;
  /** 도착 카테고리 — 새로 만든 것이면 `isNew`. */
  category: { id: CategoryId; name: string; isNew: boolean };
};

function titleOf(o: Occurrence): string {
  const raw = normalizeTodoTitle(o.time === undefined ? o.title : `${o.time} ${o.title}`);
  return [...raw].slice(0, TODO_TITLE_MAX_LENGTH).join('').trim();
}

function pickCategory(
  categoryId: CategoryId | null,
  categories: readonly Category[],
  deps: MetaDeps,
): { category: Category; write: DatasetWrite | null; isNew: boolean } {
  const live = categories.filter((c) => c.deletedAt === undefined);
  if (categoryId !== null) {
    const found = live.find((c) => c.id === categoryId);
    if (found === undefined) throw new RangeError('대상 카테고리가 없습니다.');
    return { category: found, write: null, isNew: false };
  }
  const existing = live.find((c) => c.name === IMPORT_CATEGORY_NAME);
  if (existing !== undefined) return { category: existing, write: null, isNew: false };
  const created = createCategory(
    {
      name: IMPORT_CATEGORY_NAME,
      color: PALETTE[7]?.light ?? '#7CC6FF',
      emoji: IMPORT_CATEGORY_EMOJI,
      existing: live,
    },
    deps,
  );
  return { category: created, write: { table: 'categories', entity: created }, isNew: true };
}

/**
 * 항목들을 도착 카테고리의 할 일로 만든다. `categoryId` 가 `null` 이면 "가져온 일정" 카테고리를
 * 쓴다(없으면 만든다). 날짜 오름차순·원래 순서로 만들어 같은 날의 `order` 가 이어진다.
 */
export function planIcsImport(input: {
  occurrences: readonly Occurrence[];
  categories: readonly Category[];
  todos: readonly Todo[];
  categoryId: CategoryId | null;
  deps: MetaDeps;
}): IcsImportPlan {
  const target = pickCategory(input.categoryId, input.categories, input.deps);
  const live = input.todos.filter(
    (t) => t.deletedAt === undefined && t.categoryId === target.category.id,
  );
  const seen = new Set(live.map((t) => `${t.date}\u0000${t.title}`));
  const byDate = new Map<DateKey, Todo[]>();
  const siblingsOf = (date: DateKey): Todo[] => {
    let list = byDate.get(date);
    if (list === undefined) {
      list = [...todosInGroup(live, date, target.category.id)];
      byDate.set(date, list);
    }
    return list;
  };
  const writes: DatasetWrite[] = target.write === null ? [] : [target.write];
  const sorted = [...input.occurrences].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
  );
  let created = 0;
  let duplicates = 0;
  let overLimit = 0;
  for (const o of sorted) {
    const title = titleOf(o);
    if (title === '') continue;
    const fingerprint = `${o.date}\u0000${title}`;
    if (seen.has(fingerprint)) {
      duplicates += 1;
    } else if (created >= MAX_IMPORT_TODOS) {
      overLimit += 1;
    } else {
      seen.add(fingerprint);
      const siblings = siblingsOf(o.date);
      const todo = createTodo(
        {
          categoryId: target.category.id,
          date: o.date,
          title,
          ...(o.memo === undefined ? {} : { memo: o.memo }),
          siblings,
        },
        input.deps,
      );
      siblings.push(todo);
      writes.push({ table: 'todos', entity: todo });
      created += 1;
    }
  }
  return {
    writes,
    created,
    duplicates,
    overLimit,
    category: { id: target.category.id, name: target.category.name, isNew: target.isNew },
  };
}
