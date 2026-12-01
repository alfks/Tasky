import { describe, expect, it } from 'vitest';

import type { Occurrence } from '@/domain/calendar-import/ics-expand';
import {
  IMPORT_CATEGORY_NAME,
  MAX_IMPORT_TODOS,
  planIcsImport,
} from '@/domain/calendar-import/plan-ics-import';

import { makeCategory } from '@/test/fixtures/category';
import { fixedDeps } from '@/test/fixtures/deps';
import { makeTodo } from '@/test/fixtures/todo';

const deps = fixedDeps();
const occ = (date: string, title: string, time?: string): Occurrence => ({
  date: date as Occurrence['date'],
  title,
  ...(time === undefined ? {} : { time }),
});

describe('planIcsImport', () => {
  it('새 카테고리를 만들고 시각을 제목 앞에 붙인 할 일을 만든다', () => {
    const plan = planIcsImport({
      occurrences: [occ('2026-12-01', '회의', '10:00'), occ('2026-12-01', '휴가')],
      categories: [],
      todos: [],
      categoryId: null,
      deps,
    });
    expect(plan.category).toMatchObject({ name: IMPORT_CATEGORY_NAME, isNew: true });
    expect(plan.created).toBe(2);
    const todos = plan.writes.filter((w) => w.table === 'todos').map((w) => w.entity);
    expect(todos.map((t) => t.title)).toEqual(['10:00 회의', '휴가']);
    expect(todos.map((t) => t.order)).toEqual([0, 1]);
    expect(plan.writes[0]?.table).toBe('categories');
  });

  it('이미 있는 "가져온 일정" 카테고리는 재사용한다', () => {
    const cat = makeCategory({ name: IMPORT_CATEGORY_NAME });
    const plan = planIcsImport({
      occurrences: [occ('2026-12-01', 'A')],
      categories: [cat],
      todos: [],
      categoryId: null,
      deps,
    });
    expect(plan.category).toMatchObject({ id: cat.id, isNew: false });
    expect(plan.writes.every((w) => w.table === 'todos')).toBe(true);
  });

  it('같은 카테고리·날짜·제목은 건너뛴다(재가져오기·파일 안 중복)', () => {
    const cat = makeCategory({ seq: 1 });
    const existing = makeTodo({ categoryId: cat.id, date: '2026-12-01', title: '회의' });
    const plan = planIcsImport({
      occurrences: [
        occ('2026-12-01', '회의'),
        occ('2026-12-01', '새 일'),
        occ('2026-12-01', '새 일'),
      ],
      categories: [cat],
      todos: [existing],
      categoryId: cat.id,
      deps,
    });
    expect(plan.created).toBe(1);
    expect(plan.duplicates).toBe(2);
  });

  it('다른 카테고리의 같은 제목은 중복이 아니다', () => {
    const [a, b] = [makeCategory({ seq: 1 }), makeCategory({ seq: 2 })];
    const other = makeTodo({ categoryId: a.id, date: '2026-12-01', title: '회의' });
    const plan = planIcsImport({
      occurrences: [occ('2026-12-01', '회의')],
      categories: [a, b],
      todos: [other],
      categoryId: b.id,
      deps,
    });
    expect(plan.created).toBe(1);
  });

  it('긴 제목은 100자로 자르고 삭제된 카테고리는 대상이 될 수 없다', () => {
    const cat = makeCategory({ seq: 1 });
    const plan = planIcsImport({
      occurrences: [occ('2026-12-01', '가'.repeat(150))],
      categories: [cat],
      todos: [],
      categoryId: cat.id,
      deps,
    });
    expect([...(plan.writes[0]?.entity as { title: string }).title]).toHaveLength(100);
    const gone = makeCategory({ seq: 2, deletedAt: '2026-01-01T00:00:00.000Z' });
    expect(() =>
      planIcsImport({ occurrences: [], categories: [gone], todos: [], categoryId: gone.id, deps }),
    ).toThrow();
  });

  it('상한을 넘으면 overLimit 으로 센다', () => {
    const many = Array.from({ length: MAX_IMPORT_TODOS + 5 }, (_, i) =>
      occ('2026-12-01', `일 ${i}`),
    );
    const plan = planIcsImport({
      occurrences: many,
      categories: [],
      todos: [],
      categoryId: null,
      deps,
    });
    expect(plan.created).toBe(MAX_IMPORT_TODOS);
    expect(plan.overLimit).toBe(5);
  });
});
