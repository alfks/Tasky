// 원시 일정 → 날짜별 항목(반복 펼치기·여러 날 일정 나누기). 순수 함수 — docs/specs/calendar-import.md.
import type { IcsWhen, RawEvent } from '@/domain/calendar-import/ics-parse';
import { addCivilDays, dayOfWeekOf, isValidDateKey } from '@/domain/date/civil';
import type { DateKey } from '@/domain/date/date-key';
import { TODO_MEMO_MAX_LENGTH } from '@/domain/todo/todo.rules';

/** 한 날짜에 놓이는 항목 하나. `time` 이 없으면 종일이다. */
export type Occurrence = { date: DateKey; time?: string; title: string; memo?: string };

export type ExpandOptions = {
  from: DateKey;
  to: DateKey;
  /** UTC 시각(`…Z`)을 사용자의 로컬 날짜·시각으로. 호출부(feature)가 `lib/date` 로 만든다. */
  utcToLocal: (instant: string) => { date: DateKey; time: string };
};

export type ExpandResult = {
  occurrences: Occurrence[];
  /** 지원하지 않는 반복 규칙이라 첫 일정만 가져온 일정 수. */
  simplified: number;
  /** 한 일정에서 상한(400건)을 넘어 잘린 일정 수. */
  capped: number;
};

/** 한 일정이 낳을 수 있는 최대 항목 수·여러 날 일정의 최대 일수·반복 탐색 상한. */
export const MAX_PER_EVENT = 400;
export const MAX_SPAN_DAYS = 31;
const MAX_ITERATIONS = 20_000;

type Resolved = { date: DateKey; time?: string };

function resolve(when: IcsWhen, o: ExpandOptions): Resolved {
  if (when.kind === 'date') return { date: when.date };
  if (when.kind === 'local') return { date: when.date, time: when.time };
  return o.utcToLocal(when.instant);
}

type Rule = {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number;
  count?: number;
  until?: DateKey;
  byday: number[];
  bymonthday: number[];
  unsupported: boolean;
};

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

export function parseRule(text: string): Rule {
  const map = new Map<string, string>();
  for (const part of text.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) map.set(part.slice(0, eq).toUpperCase(), part.slice(eq + 1));
  }
  const freq = map.get('FREQ');
  const rule: Rule = {
    freq:
      freq === 'DAILY' || freq === 'WEEKLY' || freq === 'MONTHLY' || freq === 'YEARLY'
        ? freq
        : 'DAILY',
    interval: Math.max(1, Number(map.get('INTERVAL') ?? '1') || 1),
    byday: [],
    bymonthday: [],
    unsupported: freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY',
  };
  if (map.has('COUNT')) rule.count = Math.max(1, Number(map.get('COUNT')) || 1);
  const until = map.get('UNTIL');
  if (until) {
    const d = /^(\d{4})(\d{2})(\d{2})/u.exec(until);
    const key = d ? `${d[1]}-${d[2]}-${d[3]}` : '';
    if (isValidDateKey(key)) rule.until = key;
  }
  for (const code of (map.get('BYDAY') ?? '').split(',').filter(Boolean)) {
    const idx = WEEKDAYS.indexOf(code.toUpperCase());
    if (idx < 0 || rule.freq !== 'WEEKLY')
      rule.unsupported = true; // 서수(2MO)·비주간 BYDAY
    else rule.byday.push(idx);
  }
  for (const n of (map.get('BYMONTHDAY') ?? '').split(',').filter(Boolean)) {
    const day = Number(n);
    if (!Number.isInteger(day) || day < 1 || rule.freq !== 'MONTHLY') rule.unsupported = true;
    else rule.bymonthday.push(day);
  }
  for (const key of ['BYSETPOS', 'BYWEEKNO', 'BYYEARDAY', 'BYMONTH']) {
    if (map.has(key)) rule.unsupported = true;
  }
  return rule;
}

function ymd(key: DateKey): [number, number, number] {
  const [y = 0, m = 0, d = 0] = key.split('-').map(Number);
  return [y, m, d];
}

function key(y: number, m: number, d: number): DateKey | null {
  const k = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isValidDateKey(k) ? k : null;
}

/** 규칙이 만드는 날짜들(시작일 포함, 오름차순) — `limit` 까지만. 달 말일처럼 없는 날짜는 건너뛴다. */
export function generateDates(start: DateKey, rule: Rule, limit: DateKey): DateKey[] {
  const out: DateKey[] = [];
  const end = rule.until !== undefined && rule.until < limit ? rule.until : limit;
  const push = (d: DateKey | null): boolean => {
    if (d === null || d < start) return true;
    if (d > end || (rule.count !== undefined && out.length >= rule.count)) return false;
    out.push(d);
    return true;
  };
  const [sy, sm, sd] = ymd(start);
  for (let k = 0; k < MAX_ITERATIONS; k += 1) {
    let more = true;
    if (rule.freq === 'DAILY') more = push(addCivilDays(start, k * rule.interval));
    else if (rule.freq === 'WEEKLY' && rule.byday.length === 0) {
      more = push(addCivilDays(start, 7 * rule.interval * k));
    } else if (rule.freq === 'WEEKLY') {
      const day = addCivilDays(start, k);
      const weekIndex = Math.floor((k + ((dayOfWeekOf(start) + 6) % 7)) / 7);
      if (weekIndex % rule.interval === 0 && rule.byday.includes(dayOfWeekOf(day)))
        more = push(day);
      else more = day <= end;
    } else if (rule.freq === 'MONTHLY') {
      const months = sm - 1 + k * rule.interval;
      const [y, m] = [sy + Math.floor(months / 12), (months % 12) + 1];
      const days = rule.bymonthday.length > 0 ? [...rule.bymonthday].sort((a, b) => a - b) : [sd];
      const first = key(y, m, 1);
      if (first === null || first > end) break;
      for (const d of days) more = push(key(y, m, d)) && more;
    } else {
      const y = sy + k * rule.interval;
      if (y * 10_000 > Number(end.replaceAll('-', ''))) break;
      more = push(key(y, sm, sd));
    }
    if (!more) break;
  }
  return out;
}

function spanDays(start: DateKey, endExclusive: DateKey | undefined): number {
  if (endExclusive === undefined || endExclusive <= start) return 1;
  let n = 1;
  while (n < MAX_SPAN_DAYS && addCivilDays(start, n) < endExclusive) n += 1;
  return n;
}

function memoOf(e: RawEvent): string | undefined {
  const parts = [e.location ? `장소: ${e.location}` : '', e.description ?? ''].filter(Boolean);
  const memo = parts.join('\n').slice(0, TODO_MEMO_MAX_LENGTH);
  return memo === '' ? undefined : memo;
}

/** 일정 하나가 낳는 모든 날짜(반복 규칙·여러 날 포함, 창 필터 전). */
function datesOf(
  e: RawEvent,
  o: ExpandOptions,
  first: Resolved,
): { dates: DateKey[]; simplified: boolean } {
  if (e.rrule === undefined) return { dates: [first.date], simplified: false };
  const rule = parseRule(e.rrule);
  if (rule.unsupported) return { dates: [first.date], simplified: true };
  return { dates: generateDates(first.date, rule, o.to), simplified: false };
}

/** 일정들을 `[from, to]` 창 안의 날짜별 항목으로 펼친다. 취소된 일정은 뺀다. */
export function expandEvents(events: readonly RawEvent[], o: ExpandOptions): ExpandResult {
  const overridden = new Map<string, Set<DateKey>>();
  for (const e of events) {
    if (e.recurrenceId === undefined) continue;
    const set = overridden.get(e.uid) ?? new Set<DateKey>();
    set.add(resolve(e.recurrenceId, o).date);
    overridden.set(e.uid, set);
  }
  const occurrences: Occurrence[] = [];
  let simplified = 0;
  let capped = 0;
  for (const e of events) {
    if (e.cancelled) continue;
    const first = resolve(e.start, o);
    const { dates, simplified: wasSimplified } = datesOf(e, o, first);
    if (wasSimplified) simplified += 1;
    const skip = new Set<DateKey>([
      ...e.exdates.map((x) => resolve(x, o).date),
      ...(e.recurrenceId === undefined ? (overridden.get(e.uid) ?? []) : []),
    ]);
    const span =
      first.time === undefined
        ? spanDays(first.date, e.end?.kind === 'date' ? e.end.date : undefined)
        : 1;
    const memo = memoOf(e);
    let made = 0;
    for (const base of dates) {
      if (skip.has(base)) continue;
      for (let i = 0; i < span; i += 1) {
        const date = addCivilDays(base, i);
        if (date < o.from || date > o.to) continue;
        if (made >= MAX_PER_EVENT) {
          capped += made === MAX_PER_EVENT ? 1 : 0;
          made += 1;
          continue;
        }
        made += 1;
        occurrences.push({
          date,
          ...(first.time === undefined ? {} : { time: first.time }),
          title: e.summary === '' ? '(제목 없음)' : e.summary,
          ...(memo === undefined ? {} : { memo }),
        });
      }
    }
  }
  return { occurrences, simplified, capped };
}
