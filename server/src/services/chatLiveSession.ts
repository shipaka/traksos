import type { Queryable } from '../db/index.ts';
import { HttpError } from '../http/router.ts';

export function requireChatSessionHash(hash: string): void {
  if(typeof hash!=='string' || !/^[a-f0-9]{64}$/.test(hash))
    throw new HttpError(401,'unauthorized','Войдите снова');
}

/** Use only the same transaction that already holds the order/account locks.
 *  FOR SHARE prevents concurrent deletion until transaction completion.
 *  clock_timestamp checks expiry on each read, not only transaction start.
 */
export async function assertChatLiveSession(q: Queryable, actorId: string, hash: string): Promise<void> {
  requireChatSessionHash(hash);
  const session=await q.one<{ok:number}>(`
    select 1 as ok from sessions s join users u on u.id=s.user_id
    where s.token_hash=$1 and s.user_id=$2 and s.expires_at>clock_timestamp()
      and u.status='active' and u.deleted_at is null
      and (u.admin_preview_until is null or u.admin_preview_until>clock_timestamp())
    for share of s`,[hash,actorId]);
  if(!session)throw new HttpError(401,'unauthorized','Войдите снова');
}
