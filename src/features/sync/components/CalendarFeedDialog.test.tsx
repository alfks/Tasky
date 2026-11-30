// 캘린더 연동 다이얼로그 — 만들기·옵션 변경·다시 만들기·끄기·링크 모양. 메모리 트랜스포트 위에서 돈다.
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { setSyncTransport } from '@/repositories/container';
import { createMemorySyncServer } from '@/repositories/memory/sync-server';
import { createMemorySyncTransport } from '@/repositories/memory/sync-transport';

import { googleAddUrl, toWebcal } from '@/features/sync/components/calendar-feed-links';
import { CalendarFeedDialog } from '@/features/sync/components/CalendarFeedDialog';

import { clearToasts, getToasts } from '@/components/ui/Toast';

function setup(options: { offline?: boolean } = {}) {
  const api = createMemorySyncTransport(
    createMemorySyncServer(),
    { sub: 's', email: 'a@b.c', expiresAt: '2099-01-01T00:00:00.000Z' },
    options,
  );
  setSyncTransport(api);
  const onClose = vi.fn();
  render(<CalendarFeedDialog onClose={onClose} />);
  return { api, onClose };
}

describe('링크 변환', () => {
  it('https 주소를 webcal 로, 구글 추가 주소로 바꾼다', () => {
    expect(toWebcal('https://x.dev/ics/t.ics')).toBe('webcal://x.dev/ics/t.ics');
    expect(googleAddUrl('https://x.dev/ics/t.ics')).toBe(
      'https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fx.dev%2Fics%2Ft.ics',
    );
  });
});

describe('CalendarFeedDialog', () => {
  it('꺼져 있으면 만들기 버튼만 보이고, 누르면 주소와 링크가 나온다', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(await screen.findByRole('button', { name: '구독 주소 만들기' }));
    const input = await screen.findByRole('textbox', { name: '구독 주소' });
    expect((input as HTMLInputElement).value).toMatch(/^https:\/\/memory\.test\/ics\//u);
    expect(screen.getByRole('link', { name: '애플 캘린더에 추가' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^webcal:\/\//u),
    );
    expect(screen.getByRole('link', { name: '구글 캘린더에 추가' })).toBeInTheDocument();
  });

  it('만들기 전에 고른 옵션이 반영된다', async () => {
    const user = userEvent.setup();
    const { api } = setup();
    await user.click(await screen.findByRole('radio', { name: '둘 다' }));
    await user.click(screen.getByRole('checkbox', { name: '공개 카테고리의 할 일만 담기' }));
    await user.click(screen.getByRole('button', { name: '구독 주소 만들기' }));
    await screen.findByRole('textbox', { name: '구독 주소' });
    expect(await api.getCalendarFeed()).toMatchObject({ kind: 'both', publicOnly: true });
  });

  it('켜진 뒤 옵션을 바꾸면 주소는 그대로고 다시 만들기는 확인을 거쳐 주소를 바꾼다', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(await screen.findByRole('button', { name: '구독 주소 만들기' }));
    const input = (await screen.findByRole('textbox', { name: '구독 주소' })) as HTMLInputElement;
    const first = input.value;

    await user.click(screen.getByRole('radio', { name: '둘 다' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: '둘 다' })).toBeChecked());
    expect(input.value).toBe(first);

    await user.click(screen.getByRole('button', { name: '주소 다시 만들기' }));
    expect(screen.getByText('기존 주소는 더 이상 동작하지 않아요.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '다시 만들기' }));
    await waitFor(() => expect(input.value).not.toBe(first));
  });

  it('연동 끄기는 다시 만들기 화면으로 돌아간다', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(await screen.findByRole('button', { name: '구독 주소 만들기' }));
    await user.click(await screen.findByRole('button', { name: '연동 끄기' }));
    expect(await screen.findByRole('button', { name: '구독 주소 만들기' })).toBeInTheDocument();
  });

  it('불러오지 못하면 알리고 닫는다', async () => {
    clearToasts();
    const { onClose } = setup({ offline: true });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(getToasts().some((t) => t.message.includes('불러오지 못했어요'))).toBe(true);
  });
});
