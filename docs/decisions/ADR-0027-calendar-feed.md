<!-- 읽기 조건: ICS 구독 피드의 토큰·저장·노출 방식을 바꾸거나 `calendar_feeds` 테이블을 건드릴 때. -->

# ADR-0027: ICS 캘린더 구독 피드는 비밀 URL 토큰으로 공개 읽기한다

- 상태: accepted
- 날짜: 2026-11-30
- 관련: ADR-0019(Worker·D1), docs/specs/calendar-feed.md

## 맥락

구글·애플 캘린더는 쿠키·로그인 없이 URL 한 개를 주기적으로 가져가는 방식으로만 외부 캘린더를 구독한다. Tasky 의 서버 쪽 자료는 동기화로 D1 `entities` 에 이미 있다.

## 결정

1. 새 D1 테이블 `calendar_feeds(sub PK, token UNIQUE, public_only, kind, created_at)`(마이그레이션 `0004`). 계정당 1행.
2. 인증은 **URL 의 비밀 토큰**(256비트 난수, base64url 43자)뿐이다. 쿠키·CORS·`X-Tasky` 를 요구하지 않는다(캘린더 앱은 보낼 수 없다). 읽기 전용 `GET|HEAD /ics/<token>.ics` 하나다.
3. 토큰은 **해시하지 않고 평문 저장**한다. 같은 D1 의 `entities.body` 가 이미 평문이라 해시의 보안 이득이 없고, 해시하면 사용자가 주소를 다시 볼 수 없다. 노출 사고는 "다시 만들기"(토큰 교체, 옛 주소 즉시 404)로 닫는다.
4. 토큰 → `sub` 조회는 `sub = ?` 바인딩 규칙(`worker/db/**`)과 구조적으로 어긋나므로 `sessions` 조회와 같이 `worker/db/**` 밖(`worker/calendar/token.ts`)에 둔다. 그 이후 모든 읽기는 `forUser(db, sub)` 를 거친다.
5. 직렬화는 외부 패키지 없이 `src/domain/calendar-feed/ics.ts`(순수 함수)에서 한다 — Worker 와 테스트가 같은 함수를 쓴다.
6. `wrangler.jsonc` 의 `run_worker_first` 에 `/ics/*` 를 더한다(정적 자산이 아니라 Worker 가 받는다).
7. 계정 삭제의 원자적 배치(`worker/social/deletion.ts`)에 `calendar_feeds` 삭제를 넣는다.

## 결과 / 감수

- 주소를 아는 사람은 누구나 피드를 읽는다(구글 "비공개 iCal 주소"와 같은 모델). 로그에 URL 이 남을 수 있다 — 응답은 `private`·`noindex`·`no-referrer`.
- 읽기 요청마다 D1 질의 3개(피드·투두·카테고리). 응답은 `max-age=60`(2026-11-30 5분에서 줄임 — 캘린더 앱의 갱신 주기와 겹쳐 반영이 최대 10분까지 늦었다), 범위·건수 상한(스펙 §3-5)으로 묶는다. 속도 제한은 두지 않는다 — 후속.
- 구버전 Worker 에는 이 경로가 없어 UI 가 404/오류를 받는다: **Worker 를 정적 자산과 함께 재배포**해야 하고, 재배포 때 `0004` 마이그레이션이 적용돼야 한다(`scripts/deploy.sh` 가 한다).
