// `calendar_feeds` 행과 피드 원천 로우(todos·categories) 조회 — 모든 문장이 `sub = ?` 를 직접 바인딩한다
// (`scripts/check-worker-sql.sh`). 토큰 → sub 조회는 sub 없이 시작하므로 이 디렉토리 밖
// (`worker/calendar/token.ts`)에 있다 — `auth/session.ts` 의 sessions 조회와 같은 이유.
import { sql } from './sql';

export type FeedKindValue = 'event' | 'todo' | 'both';

export type FeedRow = {
  token: string;
  publicOnly: boolean;
  kind: FeedKindValue;
  createdAt: string;
};

type RawFeedRow = { token: string; public_only: number; kind: FeedKindValue; created_at: string };

function toFeedRow(raw: RawFeedRow | null): FeedRow | null {
  return raw === null
    ? null
    : {
        token: raw.token,
        publicOnly: raw.public_only === 1,
        kind: raw.kind,
        createdAt: raw.created_at,
      };
}

export async function getFeed(db: D1Database, sub: string): Promise<FeedRow | null> {
  const raw = await db
    .prepare(sql`SELECT token, public_only, kind, created_at FROM calendar_feeds WHERE sub = ?`)
    .bind(sub)
    .first<RawFeedRow>();
  return toFeedRow(raw);
}

/** 새 토큰으로 만든다. 이미 있으면 토큰·옵션·생성 시각을 통째로 바꾼다(= 재발급). */
export async function replaceFeed(db: D1Database, sub: string, feed: FeedRow): Promise<void> {
  await db
    .prepare(
      sql`INSERT INTO calendar_feeds (sub, token, public_only, kind, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
        ON CONFLICT(sub) DO UPDATE SET token = excluded.token, public_only = excluded.public_only,
          kind = excluded.kind, created_at = excluded.created_at`,
    )
    .bind(sub, feed.token, feed.publicOnly ? 1 : 0, feed.kind, feed.createdAt)
    .run();
}

/** 토큰은 두고 옵션만 바꾼다. 행이 없으면 아무 일도 없다. */
export async function updateFeedOptions(
  db: D1Database,
  sub: string,
  options: { publicOnly: boolean; kind: FeedKindValue },
): Promise<void> {
  await db
    .prepare(sql`UPDATE calendar_feeds SET public_only = ?, kind = ? WHERE sub = ?`)
    .bind(options.publicOnly ? 1 : 0, options.kind, sub)
    .run();
}

export async function deleteFeed(db: D1Database, sub: string): Promise<void> {
  await db
    .prepare(sql`DELETE FROM calendar_feeds WHERE sub = ?`)
    .bind(sub)
    .run();
}

const SOURCE_LIMIT = 10_000;

/** 살아 있는 투두 본문 JSON — 날짜 창은 SQL 에서 자른다(`date` 는 `YYYY-MM-DD` 라 문자열 비교가 곧 날짜 비교). */
export async function listTodoBodies(
  db: D1Database,
  sub: string,
  fromDate: string,
  toDate: string,
): Promise<{ id: string; body: string }[]> {
  const rows = await db
    .prepare(
      sql`SELECT id, body FROM entities WHERE sub = ? AND tbl = 'todos' AND deleted = 0
        AND json_extract(body, '$.date') BETWEEN ? AND ? LIMIT ?`,
    )
    .bind(sub, fromDate, toDate, SOURCE_LIMIT)
    .all<{ id: string; body: string }>();
  return rows.results;
}

export async function listCategoryBodies(
  db: D1Database,
  sub: string,
): Promise<{ id: string; body: string }[]> {
  const rows = await db
    .prepare(
      sql`SELECT id, body FROM entities WHERE sub = ? AND tbl = 'categories' AND deleted = 0 LIMIT ?`,
    )
    .bind(sub, SOURCE_LIMIT)
    .all<{ id: string; body: string }>();
  return rows.results;
}
