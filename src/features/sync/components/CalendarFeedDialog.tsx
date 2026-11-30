'use client';

// 캘린더 연동 다이얼로그(docs/specs/calendar-feed.md) — 구글·애플 캘린더가 "URL 로 구독"하는 ICS 피드의
// 주소를 만들고·복사하고·옵션을 바꾸고·다시 만들고·끈다. 지연 청크다(`AccountBlock` 이 `lazy()` 로 연다) —
// 진입 폐포 예산이 얇아(CLAUDE.md 상태 블록) 진입 쪽(`AccountBlock`)에는 열기 버튼과 `lazy()` 만 두고 나머지는 전부 여기에 둔다.
import { useCallback, useEffect, useRef, useState } from 'react';

import { getSyncTransport } from '@/repositories/container';
import type { CalendarFeedInfo, CalendarFeedInput } from '@/repositories/sync-transport';

import { CalendarFeedLinks } from '@/features/sync/components/CalendarFeedLinks';
import { CalendarFeedOptions } from '@/features/sync/components/CalendarFeedOptions';

import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { pushToast } from '@/components/ui/Toast';

type CalendarFeedDialogProps = {
  onClose: () => void;
};

const notify = (message: string): void => void pushToast({ message });

export function CalendarFeedDialog({ onClose }: CalendarFeedDialogProps) {
  const api = getSyncTransport();
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const [feed, setFeed] = useState<CalendarFeedInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  // 아직 만들기 전의 선택. 켜져 있으면 서버 값이 단일 소스다.
  const [pending, setPending] = useState<CalendarFeedInput>({});
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let alive = true;
    api
      .getCalendarFeed()
      .then((next) => {
        if (alive) setFeed(next);
      })
      .catch(() => {
        if (!alive) return;
        notify('캘린더 연동 정보를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
        onCloseRef.current();
      });
    return () => {
      alive = false;
    };
  }, [api]);

  const save = useCallback(
    async (input: CalendarFeedInput) => {
      setBusy(true);
      // 옵션 변경은 눌린 즉시 보이게 한다(서버 응답을 기다리지 않는다). 주소 재발급은 서버 값이 필요해 제외.
      if (input.rotate !== true) {
        setFeed((prev) => (prev?.enabled === true ? { ...prev, ...input } : prev));
      }
      try {
        setFeed(await api.saveCalendarFeed(input));
      } catch {
        notify('저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
        // 낙관적으로 바꾼 화면을 서버 값으로 되돌린다.
        await api.getCalendarFeed().then(setFeed, () => undefined);
      } finally {
        setBusy(false);
      }
    },
    [api],
  );

  const turnOff = async () => {
    setBusy(true);
    try {
      await api.deleteCalendarFeed();
      setFeed({ enabled: false });
      setConfirmRotate(false);
    } catch {
      notify('연동을 끄지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      notify('구독 주소를 복사했어요.');
    } catch {
      notify('복사하지 못했어요. 주소를 길게 눌러 직접 복사해 주세요.');
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="캘린더 연동"
      description="구글·애플 캘린더에서 Tasky 할 일을 볼 수 있어요. 캘린더 앱이 주소를 구독해 주기적으로 가져가는 읽기 전용 연동이에요."
      initialFocusRef={closeRef}
      className="max-w-[460px]"
      footer={
        <Button ref={closeRef} variant="outline" onClick={onClose}>
          닫기
        </Button>
      }
    >
      {feed === null ? (
        <p role="status" className="text-sm text-muted">
          불러오는 중…
        </p>
      ) : (
        <div className="flex flex-col gap-[var(--space-3)] text-sm">
          <CalendarFeedOptions
            kind={feed.enabled ? feed.kind : (pending.kind ?? 'event')}
            publicOnly={feed.enabled ? feed.publicOnly : (pending.publicOnly ?? false)}
            disabled={busy}
            onChange={(next) => {
              if (feed.enabled) void save(next);
              else setPending((p) => ({ ...p, ...next }));
            }}
          />

          {feed.enabled ? (
            <>
              <label className="flex flex-col gap-[var(--space-1)]">
                <span className="font-medium text-text">구독 주소</span>
                <input
                  readOnly
                  value={feed.url}
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-[var(--control-height)] rounded-[var(--radius-md)] border border-border bg-surface px-[var(--space-3)] text-text"
                />
              </label>
              <div className="flex flex-wrap gap-[var(--space-2)]">
                <Button size="sm" onClick={() => void copy(feed.url)}>
                  주소 복사
                </Button>
                <CalendarFeedLinks url={feed.url} />
              </div>
              <p className="text-xs text-muted">
                이 주소를 아는 사람은 누구나 할 일을 볼 수 있어요. 공유하지 마세요. 구글 캘린더는
                반영에 길게는 하루쯤 걸릴 수 있어요.
              </p>
              <div className="flex flex-wrap gap-[var(--space-2)]">
                {confirmRotate ? (
                  <>
                    <span className="self-center text-xs text-muted">
                      기존 주소는 더 이상 동작하지 않아요.
                    </span>
                    <Button
                      size="sm"
                      variant="danger"
                      loading={busy}
                      onClick={() => {
                        setConfirmRotate(false);
                        void save({ rotate: true });
                      }}
                    >
                      다시 만들기
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setConfirmRotate(false)}>
                      취소
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => setConfirmRotate(true)}
                    >
                      주소 다시 만들기
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => void turnOff()}
                    >
                      연동 끄기
                    </Button>
                  </>
                )}
              </div>
            </>
          ) : (
            <Button loading={busy} onClick={() => void save(pending)}>
              구독 주소 만들기
            </Button>
          )}
        </div>
      )}
    </Dialog>
  );
}
