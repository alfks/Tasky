import { describe, expect, it } from 'vitest';

import { parseIcs, parseWhen, unescapeText, unfold } from '@/domain/calendar-import/ics-parse';

const wrap = (body: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}END:VCALENDAR\r\n`;

describe('unfold / unescapeText', () => {
  it('접힌 줄을 펴고 LF·CRLF 를 모두 받는다', () => {
    expect(unfold('A:1\r\n 2\r\nB:3\n\t4')).toEqual(['A:12', 'B:34']);
  });
  it('이스케이프를 푼다', () => {
    expect(unescapeText('a\\,b\;c\\\\d\\ne')).toBe('a,b;c\\d\ne');
  });
});

describe('parseWhen', () => {
  it('날짜·로컬·UTC·잘못된 값을 구분한다', () => {
    expect(parseWhen('20261231', new Map([['VALUE', 'DATE']]))).toEqual({
      kind: 'date',
      date: '2026-12-31',
    });
    expect(parseWhen('20261231T093000', new Map())).toEqual({
      kind: 'local',
      date: '2026-12-31',
      time: '09:30',
    });
    expect(parseWhen('20261231T093000Z', new Map())).toEqual({
      kind: 'utc',
      instant: '2026-12-31T09:30:00.000Z',
    });
    expect(parseWhen('20261301', new Map())).toBeNull();
    expect(parseWhen('20261231T250000', new Map())).toBeNull();
    expect(parseWhen('nope', new Map())).toBeNull();
  });
});

describe('parseIcs', () => {
  it('종일·시간·TZID·메모·장소를 읽는다', () => {
    const { events, skipped } = parseIcs(
      wrap(
        'BEGIN:VEVENT\r\nUID:a@x\r\nSUMMARY:회의\\, 중요\r\nDTSTART;TZID=Asia/Seoul:20261201T100000\r\n' +
          'DESCRIPTION:첫 줄\\n둘째 줄\r\nLOCATION:3층\r\nEND:VEVENT\r\n' +
          'BEGIN:VEVENT\r\nUID:b@x\r\nSUMMARY:휴가\r\nDTSTART;VALUE=DATE:20261224\r\nDTEND;VALUE=DATE:20261226\r\nEND:VEVENT\r\n',
      ),
    );
    expect(skipped).toBe(0);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      uid: 'a@x',
      summary: '회의, 중요',
      description: '첫 줄\n둘째 줄',
      location: '3층',
      start: { kind: 'local', date: '2026-12-01', time: '10:00' },
    });
    expect(events[1]?.end).toEqual({ kind: 'date', date: '2026-12-26' });
  });

  it('VALARM 안쪽 속성은 일정 속성으로 읽지 않는다', () => {
    const { events } = parseIcs(
      wrap(
        'BEGIN:VEVENT\r\nSUMMARY:진짜\r\nDTSTART:20261201T100000Z\r\nBEGIN:VALARM\r\nSUMMARY:알람\r\nDESCRIPTION:알람 설명\r\nEND:VALARM\r\nEND:VEVENT\r\n',
      ),
    );
    expect(events[0]?.summary).toBe('진짜');
    expect(events[0]?.description).toBeUndefined();
  });

  it('DTSTART 가 없거나 깨진 일정은 건너뛰고 센다. 취소·EXDATE·RECURRENCE-ID·RRULE 을 담는다', () => {
    const { events, skipped } = parseIcs(
      wrap(
        'BEGIN:VEVENT\r\nSUMMARY:시작 없음\r\nEND:VEVENT\r\n' +
          'BEGIN:VEVENT\r\nSUMMARY:깨짐\r\nDTSTART:abc\r\nEND:VEVENT\r\n' +
          'BEGIN:VEVENT\r\nUID:r\r\nSUMMARY:매주\r\nSTATUS:CANCELLED\r\nDTSTART;VALUE=DATE:20261201\r\n' +
          'RRULE:FREQ=WEEKLY;COUNT=3\r\nEXDATE;VALUE=DATE:20261208,20261215\r\nRECURRENCE-ID;VALUE=DATE:20261201\r\nEND:VEVENT\r\n',
      ),
    );
    expect(skipped).toBe(2);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ cancelled: true, rrule: 'FREQ=WEEKLY;COUNT=3' });
    expect(events[0]?.exdates).toHaveLength(2);
    expect(events[0]?.recurrenceId).toEqual({ kind: 'date', date: '2026-12-01' });
  });

  it('VEVENT 가 없는 텍스트는 빈 결과다', () => {
    expect(parseIcs('hello')).toEqual({ events: [], skipped: 0 });
  });
});
