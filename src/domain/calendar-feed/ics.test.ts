import { describe, expect, it } from 'vitest';

import { buildIcs, escapeText, foldLine } from '@/domain/calendar-feed/ics';

import { makeCategory } from '@/test/fixtures/category';
import { makeTodo } from '@/test/fixtures/todo';

const NOW = '2026-11-30T09:00:00.000Z';
const base = { kind: 'event', publicOnly: false, now: NOW } as const;

describe('escapeText', () => {
  it('백슬래시·세미콜론·쉼표·줄바꿈을 이스케이프한다', () => {
    expect(escapeText('a\\b;c,d\ne')).toBe('a\\\\b\;c\\,d\\ne');
  });
});

describe('foldLine', () => {
  it('75옥텟 이하는 그대로 둔다', () => {
    expect(foldLine('A'.repeat(75))).toBe('A'.repeat(75));
  });
  it('한글을 문자 중간에서 자르지 않고 접는다', () => {
    const folded = foldLine('SUMMARY:' + '가'.repeat(60));
    for (const [i, part] of folded.split('\r\n').entries()) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
      if (i > 0) expect(part.startsWith(' ')).toBe(true);
    }
    expect(folded.replace(/\r\n /gu, '')).toBe('SUMMARY:' + '가'.repeat(60));
  });
});

describe('buildIcs', () => {
  const cat = makeCategory({ id: 'c1', name: '공부', emoji: '📚' });

  it('종일 VEVENT 로 내보내고 DTEND 는 다음 날이다', () => {
    const ics = buildIcs(
      [makeTodo({ id: 't1', categoryId: 'c1', date: '2026-12-31', title: '책 읽기' })],
      [cat],
      base,
    );
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('UID:t1@tasky');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231');
    expect(ics).toContain('DTEND;VALUE=DATE:20270101');
    expect(ics).toContain('SUMMARY:[📚 공부] 책 읽기');
    expect(ics).toContain('CATEGORIES:공부');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('완료 항목은 ✓ 접두와 완료 상태를 갖는다', () => {
    const ics = buildIcs(
      [
        makeTodo({
          id: 't1',
          categoryId: 'c1',
          date: '2026-12-01',
          done: true,
          doneAt: '2026-12-01T01:02:03.000Z',
        }),
      ],
      [cat],
      { ...base, kind: 'both' },
    );
    expect(ics).toContain('SUMMARY:✓ ');
    expect(ics).toContain('STATUS:CONFIRMED');
    expect(ics).toContain('STATUS:COMPLETED');
    expect(ics).toContain('COMPLETED:20261201T010203Z');
    expect(ics).toContain('UID:t1-todo@tasky');
  });

  it('kind=todo 는 VTODO 만, kind=event 는 VEVENT 만 낸다', () => {
    const todos = [makeTodo({ id: 't1', categoryId: 'c1', date: '2026-12-01' })];
    expect(buildIcs(todos, [cat], { ...base, kind: 'todo' })).not.toContain('VEVENT');
    expect(buildIcs(todos, [cat], { ...base, kind: 'event' })).not.toContain('VTODO');
  });

  it('삭제된 항목과 창 밖 날짜는 제외한다', () => {
    const ics = buildIcs(
      [
        makeTodo({ id: 'gone', categoryId: 'c1', date: '2026-12-01', deletedAt: NOW }),
        makeTodo({ id: 'old', categoryId: 'c1', date: '2020-01-01' }),
        makeTodo({ id: 'far', categoryId: 'c1', date: '2030-01-01' }),
      ],
      [cat],
      base,
    );
    expect(ics).not.toContain('BEGIN:VEVENT');
  });

  it('publicOnly 는 공개 카테고리 항목만 남긴다(카테고리 없음은 제외)', () => {
    const pub = makeCategory({ id: 'p', name: '공개', visibility: 'public' });
    const ics = buildIcs(
      [
        makeTodo({ id: 'a', categoryId: 'p', date: '2026-12-01' }),
        makeTodo({ id: 'b', categoryId: 'c1', date: '2026-12-01' }),
        makeTodo({ id: 'c', categoryId: 'missing', date: '2026-12-01' }),
      ],
      [cat, pub],
      { ...base, publicOnly: true },
    );
    expect(ics).toContain('UID:a@tasky');
    expect(ics).not.toContain('UID:b@tasky');
    expect(ics).not.toContain('UID:c@tasky');
  });

  it('메모는 DESCRIPTION 으로, 특수문자는 이스케이프한다', () => {
    const ics = buildIcs(
      [makeTodo({ id: 't', categoryId: 'c1', date: '2026-12-01', memo: '일;이,삼\n사' })],
      [cat],
      base,
    );
    expect(ics).toContain('DESCRIPTION:일\;이\\,삼\\n사');
  });
});
