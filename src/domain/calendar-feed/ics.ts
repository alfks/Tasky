// iCalendar(RFC 5545) 피드 직렬화 — docs/specs/calendar-feed.md. 순수 함수: 입력만으로 문자열을 만든다.
import type { Category } from '@/domain/category/category';
import { categoryVisibility } from '@/domain/category/visibility';
import { addCivilDays } from '@/domain/date/civil';
import type { DateKey } from '@/domain/date/date-key';
import type { Todo } from '@/domain/todo/todo';

/** 피드에 담을 항목 형태. `event`=종일 일정(VEVENT), `todo`=할 일(VTODO), `both`=둘 다. */
export type FeedKind = 'event' | 'todo' | 'both';

export function isFeedKind(value: unknown): value is FeedKind {
  return value === 'event' || value === 'todo' || value === 'both';
}

export type FeedOptions = {
  kind: FeedKind;
  /** true 면 공개 범위가 `public` 인 카테고리의 할 일만 담는다. */
  publicOnly: boolean;
  /** 현재 시각(ISO UTC). 창(window) 계산과 빈 피드의 기준이다. */
  now: string;
};

/** 오늘 기준 과거 180일 ~ 미래 365일만 담는다 — 피드 크기를 묶고, 캘린더 앱이 오래된 기록을 끌어오지 않게 한다. */
export const FEED_PAST_DAYS = 180;
export const FEED_FUTURE_DAYS = 365;
/** 안전 상한. 창 안에 이보다 많으면 날짜가 가까운 쪽부터 자른다. */
export const FEED_MAX_ITEMS = 5000;

const CRLF = '\r\n';
const encoder = new TextEncoder();

/** TEXT 값 이스케이프(RFC 5545 §3.3.11) — 백슬래시·세미콜론·쉼표·줄바꿈. */
export function escapeText(value: string): string {
  return value
    .replace(/\\/gu, '\\\\')
    .replace(/;/gu, '\;')
    .replace(/,/gu, '\\,')
    .replace(/\r\n|\r|\n/gu, '\\n');
}

/** 한 줄을 75옥텟 단위로 접는다(§3.1). UTF-8 문자 중간에서 자르지 않는다. 이어지는 줄은 공백 하나로 시작한다. */
export function foldLine(line: string): string {
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = 75;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (currentBytes + size > limit) {
      parts.push(current);
      current = '';
      currentBytes = 0;
      limit = 74; // 앞 공백 1옥텟
    }
    current += char;
    currentBytes += size;
  }
  parts.push(current);
  return parts.join(CRLF + ' ');
}

function dateValue(key: DateKey): string {
  return key.replace(/-/gu, '');
}

/** `2026-11-30T09:00:00.000Z` → `20261130T090000Z`. */
function stamp(instant: string): string {
  return instant.replace(/[-:]/gu, '').replace(/\.\d{3}Z$/u, 'Z');
}

function categoryLabel(category: Category | undefined): string | undefined {
  if (!category) return undefined;
  return category.emoji ? `${category.emoji} ${category.name}` : category.name;
}

function summaryOf(todo: Todo, category: Category | undefined): string {
  const label = categoryLabel(category);
  const base = label ? `[${label}] ${todo.title}` : todo.title;
  return todo.done ? `✓ ${base}` : base;
}

function commonLines(todo: Todo, category: Category | undefined, now: string): string[] {
  const lines = [`UID:${todo.id}@tasky`, `DTSTAMP:${stamp(todo.updatedAt || now)}`];
  lines.push(`SUMMARY:${escapeText(summaryOf(todo, category))}`);
  if (todo.memo) lines.push(`DESCRIPTION:${escapeText(todo.memo)}`);
  if (category) lines.push(`CATEGORIES:${escapeText(category.name)}`);
  return lines;
}

function eventLines(todo: Todo, category: Category | undefined, now: string): string[] {
  return [
    'BEGIN:VEVENT',
    ...commonLines(todo, category, now),
    `DTSTART;VALUE=DATE:${dateValue(todo.date)}`,
    `DTEND;VALUE=DATE:${dateValue(addCivilDays(todo.date, 1))}`,
    // 종일 일정이 "바쁨"으로 잡혀 다른 일정 잡기를 막지 않게 한다.
    'TRANSP:TRANSPARENT',
    `STATUS:${todo.done ? 'CONFIRMED' : 'TENTATIVE'}`,
    'END:VEVENT',
  ];
}

function todoLines(todo: Todo, category: Category | undefined, now: string): string[] {
  const lines = [
    'BEGIN:VTODO',
    // VEVENT 와 같은 id 를 쓰면 일부 앱이 같은 UID 의 서로 다른 컴포넌트를 충돌로 본다.
    ...commonLines(todo, category, now).map((l) =>
      l.startsWith('UID:') ? `UID:${todo.id}-todo@tasky` : l,
    ),
    `DUE;VALUE=DATE:${dateValue(todo.date)}`,
    `STATUS:${todo.done ? 'COMPLETED' : 'NEEDS-ACTION'}`,
  ];
  if (todo.done) {
    lines.push('PERCENT-COMPLETE:100');
    if (todo.doneAt) lines.push(`COMPLETED:${stamp(todo.doneAt)}`);
  }
  lines.push('END:VTODO');
  return lines;
}

/**
 * 피드 한 개를 만든다. 삭제된(툼스톤) 항목과 창 밖 항목은 호출 전에 걸러져 있지 않아도 여기서 제외한다.
 * 카테고리가 없는(삭제된) 항목은 `publicOnly` 일 때 비공개로 간주해 뺀다.
 */
export function buildIcs(
  todos: readonly Todo[],
  categories: readonly Category[],
  options: FeedOptions,
): string {
  const byId = new Map(categories.map((c) => [c.id, c] as const));
  const today = options.now.slice(0, 10) as DateKey;
  const from = addCivilDays(today, -FEED_PAST_DAYS);
  const to = addCivilDays(today, FEED_FUTURE_DAYS);

  const picked = todos
    .filter((t) => t.deletedAt === undefined && t.date >= from && t.date <= to)
    .filter((t) => {
      if (!options.publicOnly) return true;
      const category = byId.get(t.categoryId);
      return (
        category !== undefined &&
        category.deletedAt === undefined &&
        categoryVisibility(category) === 'public'
      );
    })
    .sort((a, b) => (a.date === b.date ? a.order - b.order : a.date < b.date ? -1 : 1))
    .slice(0, FEED_MAX_ITEMS);

  const body: string[] = [];
  for (const todo of picked) {
    const category = byId.get(todo.categoryId);
    if (options.kind !== 'todo') body.push(...eventLines(todo, category, options.now));
    if (options.kind !== 'event') body.push(...todoLines(todo, category, options.now));
  }

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Tasky//Calendar Feed//KO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Tasky',
    // 캘린더 앱에 "하루에 한 번쯤 갱신" 힌트. 앱이 무시해도 무해하다.
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...body,
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join(CRLF) + CRLF;
}
