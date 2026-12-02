import type { Queryable } from '../db/index.ts';

/** Durable inbox only, same transaction as an actual new quality revision.
 * Staff notification is intentionally generic; the protected queue is the
 * source of current case data. No push or contact information is emitted.
 */
export async function storeQualityAppealNotices(q:Queryable,performerId:string,causeId:string,revision:number,previousReviewerId:string|null) {
  await q.query(`insert into notifications(user_id,kind,title,body,data)
    select id,'performer_quality','Обжалование принято','Обращение ожидает независимого рассмотрения.',
      jsonb_build_object('causeId',$2::text,'revision',$3::int,'state','appealed')
    from users where id=$1 and deleted_at is null`,[performerId,causeId,revision]);
  await q.query(`insert into notifications(user_id,kind,title,body,data)
    select id,'performer_quality','Новое обжалование','Проверьте очередь обжалований исполнителей.','{}'::jsonb
    from users where status='active' and deleted_at is null and admin_preview_until is null
      and roles && '{admin,moderator}'::text[] and id<>$1
      and ($2::uuid is null or id<>$2)`,[performerId,previousReviewerId]);
}

export async function storeQualityDecisionNotice(q:Queryable,performerId:string|null,causeId:string,revision:number,state:'confirmed'|'reversed') {
  if(!performerId)return;
  const body=state==='reversed'?'Решение по нарушению отменено.':'По нарушению принято решение. Ознакомьтесь с результатом рассмотрения.';
  await q.query(`insert into notifications(user_id,kind,title,body,data)
    select id,'performer_quality','Решение по нарушению',$4,
      jsonb_build_object('causeId',$2::text,'revision',$3::int,'state',$5::text)
    from users where id=$1 and deleted_at is null`,[performerId,causeId,revision,body,state]);
}
