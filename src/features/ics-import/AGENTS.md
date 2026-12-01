<!-- 읽기 조건: src/features/ics-import/ 바로 아래(components/store)에 파일을 추가하기 전, 관할만 확인하려고. 규칙 본문은 src/features/AGENTS.md. -->

# src/features/ics-import/ — AGENTS

관할 선언 전용 — 고유 규칙 없음. 규칙 본문: [src/features/AGENTS.md](../AGENTS.md).
가져오기 규칙(파싱·반복 펼치기·중복 판정)은 [src/domain/calendar-import/AGENTS.md](../../domain/calendar-import/AGENTS.md).

**진입 쪽(`index.ts`·`components/IcsImportLauncher.tsx`)에는 버튼과 `lazy()` 만 둔다.** 나머지(다이얼로그·요약·`store/ics-import.ts`)는
전부 지연 청크다 — 진입 폐포 예산이 얇다(CLAUDE.md 상태 블록).

## 관할: components/

## 관할: store/
