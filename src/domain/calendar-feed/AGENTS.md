<!-- 읽기 조건: ICS 피드(캘린더 구독) 직렬화 규칙을 고치기 전. -->

# src/domain/calendar-feed/ — AGENTS

## 목적

할 일·카테고리를 iCalendar(RFC 5545) 텍스트로 바꾸는 **순수 함수**(`ics.ts`). Worker 의 `GET /ics/<token>.ics`
가 부른다(spec: `docs/specs/calendar-feed.md`). `Date`·`crypto` 를 쓰지 않는다 — 현재 시각은 `now`
인자로 받는다.

## 규칙

1. 외부 패키지 0. 줄 접기(75옥텟)·이스케이프·CRLF 는 이 파일이 직접 한다.
2. 이벤트 UID 는 엔티티 id 로 고정한다(`<id>@tasky`) — 같은 항목은 갱신 때마다 같은 UID 여야 캘린더 앱이 중복 없이 덮어쓴다.
3. 모든 export 함수에 단위 테스트.
