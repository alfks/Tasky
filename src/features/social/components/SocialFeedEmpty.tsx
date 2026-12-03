import { useSocialResource } from '@/features/social/hooks/useSocialResource';

import { Button } from '@/components/ui/Button';

type SocialFeedEmptyProps = { onShare: () => void; onFriends: () => void };

/** 친구 피드가 비었을 때만 마운트한다 — 친구 유무로 안내와 행동을 가른다(social.md §2 상태 표). */
export function SocialFeedEmpty({ onShare, onFriends }: SocialFeedEmptyProps) {
  const friends = useSocialResource((repository) => repository.friends({}));
  const known = !friends.busy && friends.error === null;
  const hasFriends = known && friends.items.length > 0;
  return (
    <div className="flex flex-col items-start gap-[var(--space-2)]">
      <p className="text-muted">
        {hasFriends ? '아직 공유한 기록이 없어요' : '친구를 초대해 완료한 일을 나눠 보세요'}
      </p>
      {known ? (
        <Button variant="outline" onClick={hasFriends ? onShare : onFriends}>
          {hasFriends ? '기록 공유' : '친구 초대'}
        </Button>
      ) : null}
    </div>
  );
}
