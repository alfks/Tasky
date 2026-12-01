// `.ics` 가져오기 다이얼로그 — 파일 고르기 → 미리보기 → 가져오기를 메모리 저장소 위에서 끝까지 돈다.
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setRepositories, getRepositories } from '@/repositories/container';
import { createMemoryRepositories } from '@/repositories/memory/repositories';

import { IcsImportDialog } from '@/features/ics-import/components/IcsImportDialog';

import { clearToasts, getToasts } from '@/components/ui/Toast';

import { addDays, todayKey } from '@/lib/date';

const compact = (key: string) => key.replaceAll('-', '');

function ics(body: string): File {
  const text = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}END:VCALENDAR\r\n`;
  return new File([text], 'cal.ics', { type: 'text/calendar' });
}

function event(uid: string, summary: string, dateKey: string, time?: string): string {
  const start =
    time === undefined
      ? `DTSTART;VALUE=DATE:${compact(dateKey)}`
      : `DTSTART:${compact(dateKey)}T${time}00`;
  return `BEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${summary}\r\n${start}\r\nEND:VEVENT\r\n`;
}

beforeEach(() => {
  setRepositories(createMemoryRepositories());
  clearToasts();
});

describe('IcsImportDialog', () => {
  it('파일을 고르면 미리보기가 나오고, 가져오면 "가져온 일정" 카테고리에 할 일이 생긴다', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<IcsImportDialog onClose={onClose} />);
    const day = addDays(todayKey(), 3);
    await user.upload(
      screen.getByLabelText('.ics 파일'),
      ics(event('a', '팀 회의', day, '1030') + event('b', '휴가', day)),
    );
    expect(await screen.findByText(/일정 2건에서 할 일 2개를 만들어요/u)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '가져오기' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());

    const repos = getRepositories();
    const todos = await repos.todos.listAll();
    expect(todos.map((t) => t.title).sort()).toEqual(['10:30 팀 회의', '휴가']);
    const categories = await repos.categories.list({ includeClosed: true });
    expect(categories.map((c) => c.name)).toContain('가져온 일정');
    expect(getToasts().some((t) => t.message.includes('할 일 2개'))).toBe(true);
  });

  it('같은 파일을 다시 가져오면 중복이라 만들 것이 없다', async () => {
    const user = userEvent.setup();
    const day = addDays(todayKey(), 2);
    const file = () => ics(event('a', '치과', day, '0900'));
    const first = render(<IcsImportDialog onClose={() => {}} />);
    await user.upload(screen.getByLabelText('.ics 파일'), file());
    await user.click(await screen.findByRole('button', { name: '가져오기' }));
    await waitFor(async () => expect(await getRepositories().todos.listAll()).toHaveLength(1));
    first.unmount();

    render(<IcsImportDialog onClose={() => {}} />);
    await user.upload(screen.getByLabelText('.ics 파일'), file());
    expect(await screen.findByText(/할 일 0개를 만들어요/u)).toBeInTheDocument();
    expect(screen.getByText(/이미 있어서 건너뛰는 항목 1개/u)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '가져오기' })).toBeDisabled();
  });

  it('일정이 없는 파일은 오류를 보이고 가져오기는 막혀 있다', async () => {
    const user = userEvent.setup();
    render(<IcsImportDialog onClose={() => {}} />);
    await user.upload(screen.getByLabelText('.ics 파일'), new File(['hello'], 'x.ics'));
    expect(await screen.findByRole('alert')).toHaveTextContent('일정을 찾지 못했어요');
    expect(screen.getByRole('button', { name: '가져오기' })).toBeDisabled();
  });

  it('기존 카테고리를 골라 거기에 넣을 수 있다', async () => {
    const user = userEvent.setup();
    const repos = getRepositories();
    const { createCategory } = await import('@/domain/category/category.rules');
    const cat = createCategory(
      { name: '업무', color: '#7CC6FF', existing: [] },
      { now: () => '2026-01-01T00:00:00.000Z', id: () => '20000000-0000-4000-8000-000000000001' },
    );
    await repos.dataset.write([{ table: 'categories', entity: cat }]);
    render(<IcsImportDialog onClose={() => {}} />);
    await user.upload(
      screen.getByLabelText('.ics 파일'),
      ics(event('a', '보고', addDays(todayKey(), 1))),
    );
    await screen.findByRole('combobox', { name: '넣을 카테고리' });
    await user.selectOptions(screen.getByRole('combobox', { name: '넣을 카테고리' }), '업무');
    await user.click(screen.getByRole('button', { name: '가져오기' }));
    await waitFor(async () => expect(await repos.todos.listAll()).toHaveLength(1));
    expect((await repos.todos.listAll())[0]?.categoryId).toBe(cat.id);
    expect((await repos.categories.list({ includeClosed: true })).map((c) => c.name)).toEqual([
      '업무',
    ]);
  });
});
