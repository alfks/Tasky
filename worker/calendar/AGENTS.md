<!-- 읽기 조건: worker/calendar/** 의 어떤 파일이든 읽거나 고치기 전. -->

# worker/calendar/ — AGENTS

## 목적

ICS 캘린더 구독 피드(docs/specs/calendar-feed.md, ADR-0027). `token.ts`(토큰 → 계정 조회, **sub 없이
시작하는 유일한 조회** — `auth/session.ts` 와 같은 이유로 `worker/db/**` 밖) · `handler.ts`(공개
`GET /ics/<token>.ics` 와 인증된 `/api/calendar-feed` 관리 API).

## 규칙 (이 디렉토리에만 적용)

1. 공개 엔드포인트는 쿠키·CORS 없이 토큰만으로 읽는다 — 응답에 계정 식별 정보(sub·email)를 넣지 않는다.
2. 토큰이 없거나 형식이 틀리면 **항상 같은 404** — 존재 여부를 구분해 주지 않는다.
3. 응답은 `Cache-Control: private`·`X-Robots-Tag: noindex`·`Referrer-Policy: no-referrer` 를 붙인다.
4. 피드 본문은 `@/domain/calendar-feed/ics.ts#buildIcs` 가 만든다 — 여기서 직렬화를 다시 구현하지 않는다.
