import { describe, expect, it } from 'vitest';

import { ACTOR_A, ACTOR_B, VECTOR_NOW } from '@/domain/social/social-vectors';

import { createSocialActor } from './actor';
import { previewInvite, tokenHash } from './invite-command';
import { createD1Fixture } from '../test/d1-harness';

const A = { ok: true as const, sub: 'user-a', sid: 'sid-a', expiresAt: '2099-01-01T00:00:00.000Z' };
const B = { ok: true as const, sub: 'user-b', sid: 'sid-b', expiresAt: '2099-01-01T00:00:00.000Z' };
const TOKEN_OF_B = 'b'.repeat(64);
const TOKEN_OF_A = 'a'.repeat(64);
const DAY = 86_400_000;

async function fixture(withProfileForA: boolean) {
  const fx = await createD1Fixture();
  const statements = [A, B].flatMap((user) => [
    fx.db
      .prepare('INSERT INTO users(sub,email,created_at) VALUES (?,?,?)')
      .bind(user.sub, `${user.sub}@example.test`, user.expiresAt),
    fx.db
      .prepare('INSERT INTO sessions(sid,sub,created_at,expires_at) VALUES (?,?,?,?)')
      .bind(user.sid, user.sub, '2020-01-01T00:00:00.000Z', user.expiresAt),
  ]);
  const profile = (id: string, sub: string, nickname: string) =>
    fx.db
      .prepare('INSERT INTO social_profiles(id,sub,nickname,version,created_at) VALUES (?,?,?,?,?)')
      .bind(id, sub, nickname, 0, VECTOR_NOW);
  statements.push(profile(ACTOR_B, B.sub, 'Bob'));
  if (withProfileForA) statements.push(profile(ACTOR_A, A.sub, 'Alice'));
  const invite = async (owner: string, token: string) =>
    fx.db
      .prepare(
        'INSERT INTO social_invites(hash,owner,expires_at,status,created_at) VALUES (?,?,?,?,?)',
      )
      .bind(await tokenHash(token), owner, VECTOR_NOW + DAY, 'active', VECTOR_NOW);
  statements.push(await invite(ACTOR_B, TOKEN_OF_B));
  if (withProfileForA) statements.push(await invite(ACTOR_A, TOKEN_OF_A));
  await fx.db.batch(statements);
  const actor = await createSocialActor(fx.db, A, VECTOR_NOW);
  const setPair = (state: string, requester: string | null, requestedAt: number | null) =>
    fx.db
      .prepare('DELETE FROM social_pairs WHERE lo = ? AND hi = ?')
      .bind(ACTOR_A, ACTOR_B)
      .run()
      .then(() =>
        fx.db
          .prepare(
            'INSERT INTO social_pairs(lo,hi,state,requester,version,requested_at) VALUES (?,?,?,?,?,?)',
          )
          .bind(ACTOR_A, ACTOR_B, state, requester, 1, requestedAt)
          .run(),
      );
  const preview = (token: string) => previewInvite(actor, 'secret', { token });
  return { ...fx, setPair, preview };
}

describe('invite preview relation', () => {
  it('열람자와 초대 주인의 관계를 다섯 값으로 가른다', async () => {
    const fx = await fixture(true);
    try {
      const relation = async (token = TOKEN_OF_B) => {
        const result = await fx.preview(token);
        if (!result.ok) throw new Error(result.code);
        return result.value.relation;
      };
      expect(await relation()).toBe('none');
      expect(await relation(TOKEN_OF_A)).toBe('self');
      await fx.setPair('accepted', null, null);
      expect(await relation()).toBe('friends');
      await fx.setPair('pending', ACTOR_B, VECTOR_NOW);
      expect(await relation()).toBe('incoming');
      await fx.setPair('pending', ACTOR_A, VECTOR_NOW);
      expect(await relation()).toBe('outgoing');
      // consumeInvite 와 같은 7일 만료 규칙: 오래된 대기 요청은 관계가 아니다.
      await fx.setPair('pending', ACTOR_B, VECTOR_NOW - 8 * DAY);
      expect(await relation()).toBe('none');
      await fx.setPair('none', null, null);
      expect(await relation()).toBe('none');
    } finally {
      await fx.dispose();
    }
  }, 20_000);

  it('프로필이 없는 열람자는 관계 없음이고 별명·만료 외 다른 정보를 받지 않는다', async () => {
    const fx = await fixture(false);
    try {
      expect(await fx.preview(TOKEN_OF_B)).toEqual({
        ok: true,
        value: { nickname: 'Bob', expiresAt: VECTOR_NOW + DAY, relation: 'none' },
      });
    } finally {
      await fx.dispose();
    }
  });
});
