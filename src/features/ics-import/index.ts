// 공개 API 배럴 — 셸(`ShellSidebar`)이 사이드바에 붙이는 진입점 하나만 내보낸다.
// 다른 feature(특히 `calendar` 의 D-day 모듈)를 끌어오지 않도록 일부러 독립 슬라이스로 뒀다 —
// 진입 폐포 예산이 얇아 배럴 하나가 정적 청크를 늘리는 것을 실측했다(docs/specs/calendar-import.md §6).
export { IcsImportLauncher } from '@/features/ics-import/components/IcsImportLauncher';
