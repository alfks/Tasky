// ICS 피드 계약 — 실 D1 위에서 관리 API(세션·CSRF)와 공개 구독 엔드포인트를 끝까지 돈다.
import { describe, expect, it } from 'vitest';

import { makeCategory } from '@/test/fixtures/category';
import { makeTodo } from '@/test/fixtures/todo';

import { createSession } from '../auth/session';
import { handleRequest } from '../router';
import { createD1Fixture, type D1Fixture } from '../test/d1-harness';

import type { Env } from '../env';

const ORIGIN = 'https://tasky.example.workers.dev';
const NOW = '2026-11-30T09:00:00.000Z';

function envOf(fx: D1Fixture): Env {
  return {
    DB: fx.db,
    ASSETS: {} as Fetcher,
    GOOGLE_CLIENT_ID: 'x',
    GOOGLE_CLIENT_SECRET: 'x',
    SESSION_SECRET: 'test-secret',
  };
}

async function login(fx: D1Fixture, sub: string): Promise<string> {
  await fx.db
    .prepare('INSERT INTO users (sub, email, created_at) VALUES (?, ?, ?)')
    .bind(sub, `${sub}@x.com`, NOW)
    .run();
  const { signedSid } = await createSession(envOf(fx), sub, NOW);
  return `tasky_session=${encodeURIComponent(signedSid)}`;
}

async function putRow(
  fx: D1Fixture,
  sub: string,
  tbl: string,
  id: string,
  body: object,
  seq: number,
) {
  await fx.db
    .prepare(
      `INSERT INTO entities (sub, tbl, id, seq, deleted, device_id, updated_at, body)
       VALUES (?, ?, ?, ?, 0, 'd', ?, ?)`,
    )
    .bind(sub, tbl, id, seq, NOW, JSON.stringify(body))
    .run();
}

function manage(cookie: string, method: string, body?: object): Request {
  return new Request(`${ORIGIN}/api/calendar-feed`, {
    method,
    headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-Tasky': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('관리 API /api/calendar-feed', () => {
  it('세션이 없으면 401, CSRF 헤더가 없는 POST·DELETE 는 403', async () => {
    const fx = await createD1Fixture();
    try {
      const env = envOf(fx);
      expect(
        (await handleRequest(new Request(`${ORIGIN}/api/calendar-feed`), env, NOW)).status,
      ).toBe(401);
      for (const method of ['POST', 'DELETE']) {
        const res = await handleRequest(
          new Request(`${ORIGIN}/api/calendar-feed`, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: method === 'POST' ? '{}' : undefined,
          }),
          env,
          NOW,
        );
        expect(res.status).toBe(403);
      }
    } finally {
      await fx.dispose();
    }
  });

  it('처음엔 꺼져 있고, POST 로 만들면 URL 이 오며, 옵션만 바꾸면 토큰이 유지되고 rotate 하면 바뀐다', async () => {
    const fx = await createD1Fixture();
    try {
      const env = envOf(fx);
      const cookie = await login(fx, 'u1');
      const off = (await (await handleRequest(manage(cookie, 'GET'), env, NOW)).json()) as {
        enabled: boolean;
      };
      expect(off.enabled).toBe(false);

      const created = (await (
        await handleRequest(manage(cookie, 'POST', {}), env, NOW)
      ).json()) as {
        enabled: boolean;
        url: string;
        kind: string;
        publicOnly: boolean;
      };
      expect(created.enabled).toBe(true);
      expect(created.url).toMatch(
        /^https:\/\/tasky\.example\.workers\.dev\/ics\/[A-Za-z0-9_-]{43}\.ics$/u,
      );
      expect(created.kind).toBe('event');
      expect(created.publicOnly).toBe(false);

      const changed = (await (
        await handleRequest(manage(cookie, 'POST', { kind: 'both', publicOnly: true }), env, NOW)
      ).json()) as typeof created;
      expect(changed.url).toBe(created.url);
      expect(changed.kind).toBe('both');
      expect(changed.publicOnly).toBe(true);

      const rotated = (await (
        await handleRequest(manage(cookie, 'POST', { rotate: true }), env, NOW)
      ).json()) as typeof created;
      expect(rotated.url).not.toBe(created.url);
      expect(rotated.kind).toBe('both'); // 재발급은 옵션을 유지한다

      const old = await handleRequest(new Request(created.url), env, NOW);
      expect(old.status).toBe(404);
    } finally {
      await fx.dispose();
    }
  });

  it('잘못된 본문은 400, DELETE 는 피드를 끈다', async () => {
    const fx = await createD1Fixture();
    try {
      const env = envOf(fx);
      const cookie = await login(fx, 'u1');
      expect((await handleRequest(manage(cookie, 'POST', { kind: 'nope' }), env, NOW)).status).toBe(
        400,
      );
      const created = (await (
        await handleRequest(manage(cookie, 'POST', {}), env, NOW)
      ).json()) as { url: string };
      expect((await handleRequest(manage(cookie, 'DELETE'), env, NOW)).status).toBe(204);
      expect((await handleRequest(new Request(created.url), env, NOW)).status).toBe(404);
    } finally {
      await fx.dispose();
    }
  });
});

describe('공개 구독 GET /ics/<token>.ics', () => {
  async function seeded(fx: D1Fixture) {
    const cookie = await login(fx, 'u1');
    const cat = makeCategory({ name: '공개', visibility: 'public' });
    const priv = makeCategory({ name: '비공개', seq: 2 });
    await putRow(fx, 'u1', 'categories', cat.id, cat, 1);
    await putRow(fx, 'u1', 'categories', priv.id, priv, 2);
    const a = makeTodo({
      seq: 1,
      categoryId: cat.id,
      date: '2026-12-01',
      title: '공개 할 일',
    });
    const b = makeTodo({
      categoryId: priv.id,
      date: '2026-12-01',
      title: '비공개 할 일',
      seq: 2,
    });
    await putRow(fx, 'u1', 'todos', a.id, a, 3);
    await putRow(fx, 'u1', 'todos', b.id, b, 4);
    return cookie;
  }

  it('쿠키 없이 토큰만으로 text/calendar 를 돌려주고 보안 헤더가 붙는다', async () => {
    const fx = await createD1Fixture();
    try {
      const env = envOf(fx);
      const cookie = await seeded(fx);
      const { url } = (await (
        await handleRequest(manage(cookie, 'POST', {}), env, NOW)
      ).json()) as { url: string };
      const res = await handleRequest(new Request(url), env, NOW);
      expect(res.status).toBe(200);
      expect(res.headers.get('Content-Type')).toContain('text/calendar');
      expect(res.headers.get('X-Robots-Tag')).toContain('noindex');
      expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
      expect(res.headers.get('Cache-Control')).toBe('private, max-age=60');
      const text = await res.text();
      expect(text).toContain('BEGIN:VCALENDAR');
      expect(text).toContain('SUMMARY:[공개] 공개 할 일');
      expect(text).toContain('SUMMARY:[비공개] 비공개 할 일');
      expect(text).not.toContain('u1');
    } finally {
      await fx.dispose();
    }
  });

  it('publicOnly 피드에는 비공개 카테고리 할 일이 없다', async () => {
    const fx = await createD1Fixture();
    try {
      const env = envOf(fx);
      const cookie = await seeded(fx);
      const { url } = (await (
        await handleRequest(manage(cookie, 'POST', { publicOnly: true }), env, NOW)
      ).json()) as { url: string };
      const text = await (await handleRequest(new Request(url), env, NOW)).text();
      expect(text).toContain('공개 할 일');
      expect(text).not.toContain('비공개 할 일');
    } finally {
      await fx.dispose();
    }
  });

  it('다른 사용자의 데이터는 섞이지 않는다', async () => {
    const fx = await createD1Fixture();
    try {
      const env = envOf(fx);
      await seeded(fx);
      const cookie2 = await login(fx, 'u2');
      const { url } = (await (
        await handleRequest(manage(cookie2, 'POST', {}), env, NOW)
      ).json()) as { url: string };
      const text = await (await handleRequest(new Request(url), env, NOW)).text();
      expect(text).not.toContain('BEGIN:VEVENT');
    } finally {
      await fx.dispose();
    }
  });

  it('형식이 틀리거나 없는 토큰·POST 는 같은 404', async () => {
    const fx = await createD1Fixture();
    try {
      const env = envOf(fx);
      for (const path of ['/ics/abc.ics', `/ics/${'A'.repeat(43)}.ics`, '/ics/']) {
        expect((await handleRequest(new Request(`${ORIGIN}${path}`), env, NOW)).status).toBe(404);
      }
      expect(
        (
          await handleRequest(
            new Request(`${ORIGIN}/ics/${'A'.repeat(43)}.ics`, { method: 'POST' }),
            env,
            NOW,
          )
        ).status,
      ).toBe(404);
    } finally {
      await fx.dispose();
    }
  });

  it('계정 삭제는 피드 행을 지운다', async () => {
    const fx = await createD1Fixture();
    try {
      const env = envOf(fx);
      const cookie = await login(fx, 'u1');
      const { url } = (await (
        await handleRequest(manage(cookie, 'POST', {}), env, NOW)
      ).json()) as { url: string };
      const del = await handleRequest(
        new Request(`${ORIGIN}/api/account/delete`, {
          method: 'POST',
          headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-Tasky': '1' },
          body: '{}',
        }),
        env,
        NOW,
      );
      expect(del.status).toBe(204);
      expect((await handleRequest(new Request(url), env, NOW)).status).toBe(404);
      const row = await fx.db
        .prepare('SELECT COUNT(*) c FROM calendar_feeds WHERE sub = ?')
        .bind('u1')
        .first<{ c: number }>();
      expect(row?.c).toBe(0);
    } finally {
      await fx.dispose();
    }
  });
});
