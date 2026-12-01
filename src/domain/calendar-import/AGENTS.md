<!-- 읽기 조건: .ics 가져오기(캘린더 파일 → 내 할 일) 규칙을 고치기 전. -->

# src/domain/calendar-import/ — AGENTS

## 목적

`.ics` 텍스트를 읽어(`ics-parse.ts`) 날짜별 항목으로 펼치고(`ics-expand.ts`) 할 일·카테고리 쓰기 계획으로
바꾼다(`plan-ics-import.ts`). 전부 **순수 함수**다 — `Date`·`crypto` 를 쓰지 않는다. 타임존 변환이 필요한 UTC
시각은 호출부가 `utcToLocal` 로 주입한다(feature 쪽 `lib/date`). spec: `docs/specs/calendar-import.md`.

## 규칙

1. 외부 패키지 0. 잘못된 입력은 던지지 않고 건너뛰고 개수를 센다(사용자에게 "N건 건너뜀"을 보인다).
2. 지원하지 않는 반복 규칙은 **첫 일정만** 가져오고 `simplified` 로 센다 — 조용히 틀린 날짜를 만들지 않는다.
3. 같은 파일을 다시 가져와도 중복이 생기지 않는다: 같은 카테고리·날짜·제목은 건너뛴다(스키마 변경 없이).
4. 모든 export 함수에 단위 테스트.
