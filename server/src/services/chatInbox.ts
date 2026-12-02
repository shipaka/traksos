import type { Queryable } from '../db/index.ts';
import { notFound } from '../http/router.ts';
import { CHAT_RECIPIENT_SCOPE_SQL, chatPushHint } from './chatRecipients.ts';

// Existing notification data may be null or malformed. Never cast arbitrary
// historical text to UUID without checking its format first.
const UUID_PATTERN='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
const CHAT_ORDER_ID_SQL=`case when (n.data->>'orderId') ~* '${UUID_PATTERN}'
  then (n.data->>'orderId')::uuid else null end`;
const VISIBLE_SQL=`n.user_id=$1 and (
  coalesce(n.kind,'') not in ('chat','chat_push')
  or exists(select 1 from orders o join users u on u.id=n.user_id
    where o.id=(${CHAT_ORDER_ID_SQL}) and (${CHAT_RECIPIENT_SCOPE_SQL}))
)`;

type InboxRow = {
  id:number; kind:string; title:string; body:string; data:unknown;
  created_at:unknown; read_at:unknown; unread_total:number;
};

// The SQL filters before counting and limiting; inaccessible history cannot
// displace visible rows. Count and page are from the same statement snapshot.
export async function readChatScopedInbox(q:Queryable,userId:string){
  const rows=await q.query<InboxRow>(`
    select n.id::int as id,n.kind,n.body,n.data,n.created_at,n.read_at,n.title,
      (count(*) filter(where n.read_at is null) over())::int as unread_total
    from notifications n where ${VISIBLE_SQL}
    order by n.id desc limit 100`,[userId]);
  return {
    unread:rows[0]?.unread_total??0,
    items:rows.map(({unread_total:_total,...row})=>{
      if(row.kind!=='chat' && row.kind!=='chat_push')return row;
      const orderId=(row.data as {orderId?:unknown}|null)?.orderId;
      // Defense in depth: no unvalidated link or arbitrary JSON is exposed.
      if(typeof orderId!=='string' || !new RegExp(UUID_PATTERN,'i').test(orderId))
        throw new Error('Invalid scoped chat notification');
      const hint=chatPushHint(orderId.toLowerCase());
      return {...row,title:hint.title,body:hint.body,data:hint.data};
    }),
  };
}

export async function markChatScopedNotificationRead(q:Queryable,userId:string,id:number){
  const changed=await q.one<{id:number;read_at:string}>(`
    update notifications n set read_at=now()
    where ${VISIBLE_SQL} and n.id=$2 and n.read_at is null
    returning n.id,n.read_at`,[userId,id]);
  if(changed)return {ok:true,id,readAt:changed.read_at};
  const previous=await q.one<{read_at:string|null}>(`
    select n.read_at from notifications n where ${VISIBLE_SQL} and n.id=$2`,[userId,id]);
  if(!previous)throw notFound('Уведомление не найдено');
  return {ok:true,id,readAt:previous.read_at};
}

export async function markChatScopedInboxRead(q:Queryable,userId:string){
  await q.query(`update notifications n set read_at=now()
    where ${VISIBLE_SQL} and n.read_at is null`,[userId]);
  return {ok:true};
}
