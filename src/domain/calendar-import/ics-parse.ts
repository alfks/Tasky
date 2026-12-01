// iCalendar(RFC 5545) 텍스트 → 원시 일정 목록. 순수 함수 — docs/specs/calendar-import.md.
import { isValidDateKey } from '@/domain/date/civil';
import type { DateKey } from '@/domain/date/date-key';

/** 일정 시각. `date` = 종일, `local` = 벽시계 시각(TZID·floating), `utc` = `Z` 접미(절대 시각). */
export type IcsWhen =
  | { kind: 'date'; date: DateKey }
  | { kind: 'local'; date: DateKey; time: string }
  | { kind: 'utc'; instant: string };

export type RawEvent = {
  uid: string;
  summary: string;
  description?: string;
  location?: string;
  start: IcsWhen;
  end?: IcsWhen;
  rrule?: string;
  exdates: IcsWhen[];
  recurrenceId?: IcsWhen;
  cancelled: boolean;
};

export type ParseResult = { events: RawEvent[]; skipped: number };

const DATE_ONLY = /^(\d{4})(\d{2})(\d{2})$/u;
const DATE_TIME = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/u;

/** 접힌 줄(다음 줄이 공백·탭으로 시작)을 편다. CRLF·LF 둘 다 받는다. */
export function unfold(text: string): string[] {
  return text
    .replace(/\r\n|\r/gu, '\n')
    .replace(/\n[ \t]/gu, '')
    .split('\n');
}

/** TEXT 값 이스케이프 해제(RFC 5545 §3.3.11). */
export function unescapeText(value: string): string {
  return value.replace(/\\(.)/gsu, (_m, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

type Prop = { name: string; params: Map<string, string>; value: string };

function parseLine(line: string): Prop | null {
  const colon = findValueColon(line);
  if (colon <= 0) return null;
  const [rawName = '', ...rawParams] = line.slice(0, colon).split(';');
  const params = new Map<string, string>();
  for (const part of rawParams) {
    const eq = part.indexOf('=');
    if (eq > 0) params.set(part.slice(0, eq).toUpperCase(), part.slice(eq + 1).replace(/"/gu, ''));
  }
  return { name: rawName.toUpperCase(), params, value: line.slice(colon + 1) };
}

/** 값 앞의 `:` — 따옴표로 묶은 파라미터 안의 `:` 는 건너뛴다. */
function findValueColon(line: string): number {
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') quoted = !quoted;
    else if (ch === ':' && !quoted) return i;
  }
  return -1;
}

/** 한 값(`20261231` / `20261231T093000` / `…Z`)을 읽는다. 형식이 틀리면 `null`. */
export function parseWhen(value: string, params: Map<string, string>): IcsWhen | null {
  const v = value.trim();
  const dateOnly = DATE_ONLY.exec(v);
  if (dateOnly && (params.get('VALUE') === 'DATE' || !v.includes('T'))) {
    const key = `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`;
    return isValidDateKey(key) ? { kind: 'date', date: key } : null;
  }
  const dt = DATE_TIME.exec(v);
  if (!dt) return null;
  const key = `${dt[1]}-${dt[2]}-${dt[3]}`;
  if (!isValidDateKey(key) || Number(dt[4]) > 23 || Number(dt[5]) > 59) return null;
  if (dt[7] === 'Z') {
    return { kind: 'utc', instant: `${key}T${dt[4]}:${dt[5]}:${dt[6]}.000Z` };
  }
  return { kind: 'local', date: key, time: `${dt[4]}:${dt[5]}` };
}

type Draft = Partial<RawEvent> & { exdates: IcsWhen[]; broken: boolean };

function applyProp(draft: Draft, prop: Prop): void {
  switch (prop.name) {
    case 'UID':
      draft.uid = prop.value.trim();
      break;
    case 'SUMMARY':
      draft.summary = unescapeText(prop.value).trim();
      break;
    case 'DESCRIPTION':
      draft.description = unescapeText(prop.value).trim();
      break;
    case 'LOCATION':
      draft.location = unescapeText(prop.value).trim();
      break;
    case 'RRULE':
      draft.rrule = prop.value.trim();
      break;
    case 'STATUS':
      draft.cancelled = prop.value.trim().toUpperCase() === 'CANCELLED';
      break;
    case 'DTSTART':
    case 'DTEND':
    case 'RECURRENCE-ID': {
      const when = parseWhen(prop.value, prop.params);
      if (when === null) {
        if (prop.name === 'DTSTART') draft.broken = true;
        break;
      }
      if (prop.name === 'DTSTART') draft.start = when;
      else if (prop.name === 'DTEND') draft.end = when;
      else draft.recurrenceId = when;
      break;
    }
    case 'EXDATE':
      for (const part of prop.value.split(',')) {
        const when = parseWhen(part, prop.params);
        if (when !== null) draft.exdates.push(when);
      }
      break;
    default:
      break;
  }
}

function finish(draft: Draft): RawEvent | null {
  if (draft.broken || draft.start === undefined) return null;
  return {
    uid: draft.uid ?? '',
    summary: draft.summary ?? '',
    ...(draft.description ? { description: draft.description } : {}),
    ...(draft.location ? { location: draft.location } : {}),
    start: draft.start,
    ...(draft.end ? { end: draft.end } : {}),
    ...(draft.rrule ? { rrule: draft.rrule } : {}),
    exdates: draft.exdates,
    ...(draft.recurrenceId ? { recurrenceId: draft.recurrenceId } : {}),
    cancelled: draft.cancelled ?? false,
  };
}

/** `.ics` 텍스트에서 VEVENT 를 뽑는다. VALARM 같은 안쪽 컴포넌트와 VTODO·VJOURNAL 은 무시한다. */
export function parseIcs(text: string): ParseResult {
  const events: RawEvent[] = [];
  let skipped = 0;
  let draft: Draft | null = null;
  let nested = 0; // VEVENT 안의 VALARM 등 깊이
  for (const line of unfold(text)) {
    const upper = line.trim().toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      draft = { exdates: [], broken: false };
      nested = 0;
    } else if (draft !== null && upper.startsWith('BEGIN:')) {
      nested += 1;
    } else if (draft !== null && upper === 'END:VEVENT') {
      const event = finish(draft);
      if (event === null) skipped += 1;
      else events.push(event);
      draft = null;
    } else if (draft !== null && upper.startsWith('END:')) {
      nested = Math.max(0, nested - 1);
    } else if (draft !== null && nested === 0) {
      const prop = parseLine(line);
      if (prop !== null) applyProp(draft, prop);
    }
  }
  return { events, skipped };
}
