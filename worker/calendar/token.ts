// 토큰 → 피드 행 조회. 구조적으로 `sub` 없이 시작하므로 `worker/db/**`(sub=? 강제) 밖에 둔다
// (worker/auth/session.ts 의 sessions 조회와 같은 이유, worker/calendar/AGENTS.md).
import type { FeedKindValue } from '../db/calendar-feed';

export const FEED_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

export type FeedOwner = { sub: string; publicOnly: boolean; kind: FeedKindValue };

export async function findFeedByToken(db: D1Database, token: string): Promise<FeedOwner | null> {
  if (!FEED_TOKEN_PATTERN.test(token)) return null;
  const row = await db
    .prepare('SELECT sub, public_only, kind FROM calendar_feeds WHERE token = ?')
    .bind(token)
    .first<{ sub: string; public_only: number; kind: FeedKindValue }>();
  return row === null ? null : { sub: row.sub, publicOnly: row.public_only === 1, kind: row.kind };
}
