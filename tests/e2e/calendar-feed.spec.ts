// 읽기 조건: 캘린더 연동(ICS 구독 피드)을 고칠 때.
//
// 실제 Worker(wrangler dev + 로컬 D1, 마이그레이션 0004 포함)와 브라우저로 끝까지 돈다 —
// UI 로 구독 주소를 만들고, 쿠키 없는 별도 클라이언트(= 캘린더 앱의 입장)로 그 주소를 읽는다.
// 구글·애플 캘린더 자체는 이 환경에서 못 띄운다(docs/specs/calendar-feed.md §5).
import { writeFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { randomAccount, stubLogin } from './fixtures/stub-login';
import { createCategory, openSidebarDrawer } from './sidebar';

const CATEGORY = '피드확인';
const TODO = '캘린더에서 볼 일';

test('구독 주소를 만들면 쿠키 없이 ICS 가 읽히고, 옵션·재발급·끄기가 서버에 반영된다', async ({
  page,
  playwright,
}) => {
  test.setTimeout(120_000);
  await stubLogin(page, randomAccount());
  await page.waitForSelector('main#shell-main');

  await createCategory(page, CATEGORY);
  const group = page.getByRole('region', { name: CATEGORY });
  const uploaded = page.waitForResponse(
    (r) => r.url().endsWith('/api/sync') && r.request().method() === 'POST' && r.ok(),
  );
  await group.getByRole('button', { name: '+ 할 일 추가' }).click();
  await page.getByRole('textbox', { name: `${CATEGORY}에 할 일 추가` }).fill(TODO);
  await page.keyboard.press('Enter');
  await expect(group.getByRole('checkbox', { name: TODO })).toBeVisible();
  await uploaded;
  await expect(page.getByText('● 동기화됨'))
    .toBeVisible({ timeout: 15_000 })
    .catch(() => {});

  // 서버로 올라갔는지 먼저 확인(사이드바가 닫혀 있어도 되도록 드로어를 연다).
  await openSidebarDrawer(page);
  await expect(page.getByText('● 동기화됨')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: '캘린더 연동' }).click();
  const dialog = page.getByRole('dialog', { name: '캘린더 연동' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '구독 주소 만들기' }).click();
  const input = dialog.getByRole('textbox', { name: '구독 주소' });
  await expect(input).toBeVisible();
  const url = await input.inputValue();
  expect(url).toMatch(/\/ics\/[A-Za-z0-9_-]{43}\.ics$/u);
  await expect(dialog.getByRole('link', { name: '애플 캘린더에 추가' })).toHaveAttribute(
    'href',
    /^webcal:\/\//u,
  );

  // 캘린더 앱의 입장: 쿠키 없는 새 클라이언트.
  const anon = await playwright.request.newContext();
  const first = await anon.get(url);
  expect(first.status()).toBe(200);
  expect(first.headers()['content-type']).toContain('text/calendar');
  const body = await first.text();
  if (process.env.ICS_DUMP) writeFileSync(process.env.ICS_DUMP, body);
  expect(body).toContain('BEGIN:VCALENDAR');
  expect(body).toContain(`SUMMARY:[${CATEGORY}] ${TODO}`);
  expect(body).toContain('BEGIN:VEVENT');
  expect(body).not.toContain('BEGIN:VTODO'); // 기본은 종일 일정만

  // 옵션 변경은 같은 주소에 반영된다.
  await dialog.getByRole('radio', { name: '둘 다' }).check();
  await expect
    .poll(async () => (await (await anon.get(url)).text()).includes('BEGIN:VTODO'))
    .toBe(true);

  // 공개 카테고리만 — 이 카테고리는 비공개라 빠진다.
  await dialog.getByRole('checkbox', { name: '공개 카테고리의 할 일만 담기' }).check();
  await expect.poll(async () => (await (await anon.get(url)).text()).includes(TODO)).toBe(false);

  // 다시 만들기: 옛 주소 404, 새 주소 200.
  await dialog.getByRole('button', { name: '주소 다시 만들기' }).click();
  await dialog.getByRole('button', { name: '다시 만들기' }).click();
  await expect.poll(async () => input.inputValue()).not.toBe(url);
  const rotated = await input.inputValue();
  expect((await anon.get(url)).status()).toBe(404);
  expect((await anon.get(rotated)).status()).toBe(200);

  // 끄기: 새 주소도 404.
  await dialog.getByRole('button', { name: '연동 끄기' }).click();
  await expect(dialog.getByRole('button', { name: '구독 주소 만들기' })).toBeVisible();
  expect((await anon.get(rotated)).status()).toBe(404);
  await anon.dispose();
});
