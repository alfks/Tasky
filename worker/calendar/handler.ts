// ICS 피드: 공개 구독 엔드포인트와 인증된 관리 API(docs/specs/calendar-feed.md).
import { buildIcs, FEED_FUTURE_DAYS, FEED_PAST_DAYS, isFeedKind } from '@/domain/calendar-feed/ics';
import type { FeedKind } from '@/domain/calendar-feed/ics';
import type { Category } from '@/domain/category/category';
import { addCivilDays } from '@/domain/date/civil';
import type { DateKey } from '@/domain/date/date-key';
import { readRemoteRow } from '@/domain/sync/remote-rows';
import type { Todo } from '@/domain/todo/todo';

import { findFeedByToken } from './token';
import { randomToken } from '../auth/hmac';
import { forUser, type UserDb } from '../db/user-db';

import type { FeedRow } from '../db/calendar-feed';
import type { Env } from '../env';

const TOKEN_PATH = /^\/ics\/([^/]+)\.ics$/u;

function notFound(): Response {
  return new Response(JSON.stringify({ error: 'not found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function loadSource(
  userDb: UserDb,
  now: string,
): Promise<{ todos: Todo[]; categories: Category[] }> {
  const today = now.slice(0, 10) as DateKey;
  const [todoRows, categoryRows] = await Promise.all([
    userDb.listTodoBodies(
      addCivilDays(today, -FEED_PAST_DAYS),
      addCivilDays(today, FEED_FUTURE_DAYS),
    ),
    userDb.listCategoryBodies(),
  ]);
  const todos: Todo[] = [];
  for (const row of todoRows) {
    const parsed = readParsed('todos', row);
    if (parsed) todos.push(parsed);
  }
  const categories: Category[] = [];
  for (const row of categoryRows) {
    const parsed = readParsed('categories', row);
    if (parsed) categories.push(parsed);
  }
  return { todos, categories };
}

/** 저장된 본문은 이미 쓰기 시점에 검증됐지만 스키마가 진화했을 수 있어 같은 reader 로 한 번 더 본다 — 깨진 행은 건너뛴다. */
function readParsed(tbl: 'todos', row: { id: string; body: string }): Todo | null;
function readParsed(tbl: 'categories', row: { id: string; body: string }): Category | null;
function readParsed(
  tbl: 'todos' | 'categories',
  row: { id: string; body: string },
): Todo | Category | null {
  try {
    const result = readRemoteRow(tbl, row.id, JSON.parse(row.body) as unknown);
    return result.ok ? (result.entity as Todo | Category) : null;
  } catch {
    return null;
  }
}

/** `GET|HEAD /ics/<token>.ics` — 쿠키 없이 토큰만으로. */
export async function handleFeedPublic(request: Request, env: Env, now: string): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return notFound();
  const match = TOKEN_PATH.exec(new URL(request.url).pathname);
  if (!match?.[1]) return notFound();
  const owner = await findFeedByToken(env.DB, match[1]);
  if (!owner) return notFound();

  const { todos, categories } = await loadSource(forUser(env.DB, owner.sub), now);
  const body = buildIcs(todos, categories, { kind: owner.kind, publicOnly: owner.publicOnly, now });
  return new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="tasky.ics"',
      'Cache-Control': 'private, max-age=300',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

function feedJson(request: Request, feed: FeedRow | null): Response {
  const body = feed
    ? {
        enabled: true,
        url: new URL(`/ics/${feed.token}.ics`, request.url).toString(),
        publicOnly: feed.publicOnly,
        kind: feed.kind,
        issuedAt: feed.createdAt,
      }
    : { enabled: false };
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function badRequest(): Response {
  return new Response(JSON.stringify({ error: 'bad request' }), {
    status: 400,
    headers: { 'Content-Type': 'application/json' },
  });
}

type SaveBody = { publicOnly?: boolean; kind?: FeedKind; rotate?: boolean };

function parseSaveBody(value: unknown): SaveBody | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (v.publicOnly !== undefined && typeof v.publicOnly !== 'boolean') return null;
  if (v.rotate !== undefined && typeof v.rotate !== 'boolean') return null;
  if (v.kind !== undefined && !isFeedKind(v.kind)) return null;
  return { publicOnly: v.publicOnly, kind: v.kind, rotate: v.rotate };
}

/**
 * 관리 API(세션·CSRF 검사는 router 가 이미 끝냈다). GET=조회, POST=만들기/옵션 변경/재발급, DELETE=끄기.
 * POST 는 행이 없으면 만들고, 있으면 옵션만 바꾼다 — `rotate:true` 일 때만 토큰이 바뀐다.
 */
export async function handleFeedManage(
  request: Request,
  userDb: UserDb,
  body: unknown,
  now: string,
): Promise<Response> {
  if (request.method === 'GET') return feedJson(request, await userDb.getFeed());
  if (request.method === 'DELETE') {
    await userDb.deleteFeed();
    return new Response(null, { status: 204 });
  }
  const parsed = parseSaveBody(body);
  if (!parsed) return badRequest();
  const existing = await userDb.getFeed();
  const next: FeedRow = {
    token: !existing || parsed.rotate ? randomToken() : existing.token,
    publicOnly: parsed.publicOnly ?? existing?.publicOnly ?? false,
    kind: parsed.kind ?? existing?.kind ?? 'event',
    createdAt: !existing || parsed.rotate ? now : existing.createdAt,
  };
  if (!existing || parsed.rotate) await userDb.replaceFeed(next);
  else await userDb.updateFeedOptions({ publicOnly: next.publicOnly, kind: next.kind });
  return feedJson(request, next);
}
