-- ICS 캘린더 구독 피드(docs/specs/calendar-feed.md, ADR-0027). 계정당 최대 1행.
-- token 은 `GET /ics/<token>.ics` 의 비밀 경로 — entities 본문과 같은 D1 안의 평문이라 해시하지 않는다
-- (해시하면 "URL 다시 보기"가 불가능해지는 대신 얻는 보안 이득이 없다: D1 이 새면 본문이 이미 샌다).
-- 재발급은 같은 sub 행의 token 을 바꾸는 것이다 — 옛 URL 은 즉시 404.
CREATE TABLE calendar_feeds (
  sub         TEXT PRIMARY KEY REFERENCES users(sub) ON DELETE CASCADE,
  token       TEXT NOT NULL UNIQUE,
  public_only INTEGER NOT NULL DEFAULT 0 CHECK (public_only IN (0,1)),
  kind        TEXT NOT NULL DEFAULT 'event' CHECK (kind IN ('event','todo','both')),
  created_at  TEXT NOT NULL
);
