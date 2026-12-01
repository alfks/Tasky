// 읽기 조건: `.ics` 가져오기(캘린더 파일 → 내 할 일)를 고칠 때.
//
// 실제 브라우저·IndexedDB 위에서 파일을 올려 미리보기 → 가져오기 → 화면에 할 일이 나타나는 것까지,
// 그리고 같은 파일을 다시 올려도 중복이 생기지 않는 것을 확인한다(docs/specs/calendar-import.md).
import { expect, test } from './fixtures/stub-login';
import { closeSidebarDrawer, openSidebarDrawer } from './sidebar';

import type { Page } from '@playwright/test';

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const TODAY = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Apple Inc.//macOS//EN',
  'BEGIN:VEVENT',
  'UID:dentist@example.com',
  'SUMMARY:치과 예약',
  `DTSTART;TZID=Asia/Seoul:${TODAY}T140000`,
  `DTEND;TZID=Asia/Seoul:${TODAY}T150000`,
  'LOCATION:강남 치과',
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  'DESCRIPTION:알람',
  'TRIGGER:-PT15M',
  'END:VALARM',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:weekly@example.com',
  'SUMMARY:주간\\, 팀 회의',
  `DTSTART;VALUE=DATE:${TODAY}`,
  'RRULE:FREQ=WEEKLY;COUNT=3',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:cancelled@example.com',
  'SUMMARY:취소된 일정',
  'STATUS:CANCELLED',
  `DTSTART;VALUE=DATE:${TODAY}`,
  'END:VEVENT',
  'END:VCALENDAR',
  '',
].join('\r\n');

async function openImport(page: Page) {
  await openSidebarDrawer(page);
  await page.getByRole('button', { name: '캘린더 파일 가져오기' }).click();
  const dialog = page.getByRole('dialog', { name: '캘린더 파일 가져오기' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('.ics 파일을 올리면 미리보기 뒤 "가져온 일정"에 할 일이 생기고, 다시 올려도 중복되지 않는다', async ({
  page,
}) => {
  await page.waitForSelector('main#shell-main');

  let dialog = await openImport(page);
  await dialog.getByLabel('.ics 파일').setInputFiles({
    name: 'calendar.ics',
    mimeType: 'text/calendar',
    buffer: Buffer.from(ICS, 'utf-8'),
  });
  // 일정 3건 중 취소 1건 제외 → 치과(1) + 주간 회의(오늘 포함 3주 중 창 안 3개) = 4개
  await expect(dialog.getByText(/일정 3건에서 할 일 4개를 만들어요/u)).toBeVisible();
  await dialog.getByRole('button', { name: '가져오기' }).click();
  await expect(dialog).toHaveCount(0);

  await closeSidebarDrawer(page, page.getByRole('dialog', { name: 'Tasky', exact: true }));
  const group = page.getByRole('region', { name: '가져온 일정' });
  await expect(group.getByRole('checkbox', { name: '14:00 치과 예약' })).toBeVisible();
  await expect(group.getByRole('checkbox', { name: '주간, 팀 회의' })).toBeVisible();
  // 취소된 일정과 알람(VALARM)의 제목은 들어오지 않는다.
  await expect(page.getByText('취소된 일정')).toHaveCount(0);
  await expect(page.getByText('알람')).toHaveCount(0);

  // 새로고침해도 남는다(IndexedDB).
  await page.reload();
  await expect(
    page
      .getByRole('region', { name: '가져온 일정' })
      .getByRole('checkbox', { name: '14:00 치과 예약' }),
  ).toBeVisible();

  // 같은 파일을 다시 올리면 오늘 항목은 전부 이미 있어 건너뛴다(미래 주 항목도 같은 기준).
  dialog = await openImport(page);
  await dialog.getByLabel('.ics 파일').setInputFiles({
    name: 'calendar.ics',
    mimeType: 'text/calendar',
    buffer: Buffer.from(ICS, 'utf-8'),
  });
  await expect(dialog.getByText(/할 일 0개를 만들어요/u)).toBeVisible();
  await expect(dialog.getByRole('button', { name: '가져오기' })).toBeDisabled();
});

test('일정이 없는 파일은 오류를 보인다', async ({ page }) => {
  await page.waitForSelector('main#shell-main');
  const dialog = await openImport(page);
  await dialog.getByLabel('.ics 파일').setInputFiles({
    name: 'bad.ics',
    mimeType: 'text/calendar',
    buffer: Buffer.from('hello', 'utf-8'),
  });
  await expect(dialog.getByRole('alert')).toContainText('일정을 찾지 못했어요');
});
