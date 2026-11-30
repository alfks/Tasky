// 캘린더 앱에 구독 주소를 넘기는 링크 — docs/specs/calendar-feed.md.

/** 캘린더 앱이 여는 `webcal://` 주소 — https 주소의 스킴만 바꾼다. */
export function toWebcal(url: string): string {
  return url.replace(/^https?:\/\//u, 'webcal://');
}

/** 구글 캘린더의 "URL 로 추가" 바로가기. 로컬(비공개) 주소는 구글이 못 가져온다. */
export function googleAddUrl(url: string): string {
  return `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(toWebcal(url))}`;
}
