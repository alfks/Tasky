import { describe, expect, it } from 'vitest';

import { expandEvents, generateDates, parseRule } from '@/domain/calendar-import/ics-expand';
import { parseIcs } from '@/domain/calendar-import/ics-parse';

const wrap = (body: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}END:VCALENDAR\r\n`;
const ev = (lines: string) => `BEGIN:VEVENT\r\nUID:u\r\nSUMMARY:일정\r\n${lines}END:VEVENT\r\n`;
// 테스트용 UTC→로컬: +9시간(서울)을 흉내 낸다.
const utcToLocal = (instant: string) => {
  const h = Number(instant.slice(11, 13)) + 9;
  const day = Number(instant.slice(8, 10)) + (h >= 24 ? 1 : 0);
  return {
    date: `${instant.slice(0, 8)}${String(day).padStart(2, '0')}` as `${number}-${number}-${number}`,
    time: `${String(h % 24).padStart(2, '0')}:${instant.slice(14, 16)}`,
  };
};
const run = (body: string, from = '2026-12-01', to = '2027-12-31') =>
  expandEvents(parseIcs(wrap(body)).events, {
    from: from as `${number}-${number}-${number}`,
    to: to as `${number}-${number}-${number}`,
    utcToLocal,
  });
const dates = (r: ReturnType<typeof run>) => r.occurrences.map((o) => o.date);

describe('parseRule', () => {
  it('지원 규칙은 unsupported 가 아니고 서수 BYDAY·BYSETPOS 는 unsupported 다', () => {
    expect(parseRule('FREQ=WEEKLY;BYDAY=MO,WE;INTERVAL=2').unsupported).toBe(false);
    expect(parseRule('FREQ=MONTHLY;BYDAY=2MO').unsupported).toBe(true);
    expect(parseRule('FREQ=MONTHLY;BYSETPOS=-1;BYDAY=FR').unsupported).toBe(true);
    expect(parseRule('FREQ=HOURLY').unsupported).toBe(true);
  });
});

describe('generateDates', () => {
  it('매일·COUNT·UNTIL', () => {
    expect(generateDates('2026-12-30', parseRule('FREQ=DAILY;COUNT=3'), '2027-12-31')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
    expect(
      generateDates('2026-12-01', parseRule('FREQ=DAILY;UNTIL=20261203'), '2027-12-31'),
    ).toHaveLength(3);
  });
  it('격주·BYDAY(월·수) 주간 반복', () => {
    // 2026-12-01 은 화요일. 월(MO)·수(WE) 격주.
    expect(
      generateDates(
        '2026-12-02',
        parseRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=4'),
        '2027-12-31',
      ),
    ).toEqual(['2026-12-02', '2026-12-14', '2026-12-16', '2026-12-28']);
  });
  it('매월 31일은 없는 달을 건너뛴다', () => {
    expect(generateDates('2026-01-31', parseRule('FREQ=MONTHLY;COUNT=3'), '2027-12-31')).toEqual([
      '2026-01-31',
      '2026-03-31',
      '2026-05-31',
    ]);
  });
  it('매년 2/29 는 평년을 건너뛴다', () => {
    expect(generateDates('2024-02-29', parseRule('FREQ=YEARLY;COUNT=2'), '2040-12-31')).toEqual([
      '2024-02-29',
      '2028-02-29',
    ]);
  });
  it('매월 BYMONTHDAY 목록', () => {
    expect(
      generateDates('2026-12-01', parseRule('FREQ=MONTHLY;BYMONTHDAY=1,15;COUNT=3'), '2027-12-31'),
    ).toEqual(['2026-12-01', '2026-12-15', '2027-01-01']);
  });
});

describe('expandEvents', () => {
  it('종일 여러 날(DTEND 배타)은 날마다 하나씩', () => {
    const r = run(ev('DTSTART;VALUE=DATE:20261224\r\nDTEND;VALUE=DATE:20261227\r\n'));
    expect(dates(r)).toEqual(['2026-12-24', '2026-12-25', '2026-12-26']);
    expect(r.occurrences[0]?.time).toBeUndefined();
  });
  it('UTC 시각은 로컬로 바꾸고, 날짜가 넘어가면 날짜도 바뀐다', () => {
    const r = run(ev('DTSTART:20261201T170000Z\r\n'));
    expect(r.occurrences[0]).toMatchObject({ date: '2026-12-02', time: '02:00' });
  });
  it('창 밖은 뺀다', () => {
    const r = run(ev('DTSTART;VALUE=DATE:20250101\r\n'));
    expect(r.occurrences).toHaveLength(0);
  });
  it('취소된 일정은 뺀다', () => {
    expect(run(ev('STATUS:CANCELLED\r\nDTSTART;VALUE=DATE:20261205\r\n')).occurrences).toHaveLength(
      0,
    );
  });
  it('EXDATE 는 그 날만 빼고, RECURRENCE-ID 가 있는 수정본은 원래 날짜를 대체한다', () => {
    const r = run(
      ev(
        'DTSTART;VALUE=DATE:20261201\r\nRRULE:FREQ=DAILY;COUNT=4\r\nEXDATE;VALUE=DATE:20261202\r\n',
      ) + ev('RECURRENCE-ID;VALUE=DATE:20261203\r\nDTSTART;VALUE=DATE:20261220\r\n'),
    );
    expect(dates(r).sort()).toEqual(['2026-12-01', '2026-12-04', '2026-12-20']);
  });
  it('지원하지 않는 반복은 첫 일정만 가져오고 simplified 로 센다', () => {
    const r = run(ev('DTSTART;VALUE=DATE:20261201\r\nRRULE:FREQ=MONTHLY;BYDAY=2MO\r\n'));
    expect(dates(r)).toEqual(['2026-12-01']);
    expect(r.simplified).toBe(1);
  });
  it('한 일정이 400건을 넘으면 자르고 capped 로 센다', () => {
    const r = run(
      ev('DTSTART;VALUE=DATE:20261201\r\nRRULE:FREQ=DAILY\r\n'),
      '2026-12-01',
      '2028-12-31',
    );
    expect(r.occurrences).toHaveLength(400);
    expect(r.capped).toBe(1);
  });
  it('위치·설명은 메모로 합치고 제목이 비면 (제목 없음)', () => {
    const r = run(
      'BEGIN:VEVENT\r\nUID:z\r\nDTSTART;VALUE=DATE:20261201\r\nLOCATION:3층\r\nDESCRIPTION:안건\r\nEND:VEVENT\r\n',
    );
    expect(r.occurrences[0]).toMatchObject({ title: '(제목 없음)', memo: '장소: 3층\n안건' });
  });
});
