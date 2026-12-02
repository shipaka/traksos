import type { Queryable } from '../db/index.ts';
import type { PushMessage } from '../providers/push.ts';

export type ChatRecipient = { id: string; audience: 'client' | 'performer' };

// Internal SQL fragment. Both callers use fixed orders o / users u aliases;
// no request data is interpolated into this expression.
export const CHAT_RECIPIENT_SCOPE_SQL = `u.status='active' and u.deleted_at is null
      and (u.admin_preview_until is null or u.admin_preview_until>clock_timestamp())
      and (
        (u.id=o.client_id and 'client'=any(u.roles) and u.owner_id is null)
        or (u.id=o.performer_id and u.roles && array['master','tow','service']::text[])
        or (u.id=o.created_by and 'driver'=any(u.roles) and u.owner_id=o.client_id
          and exists(select 1 from vehicles v where v.owner_id=u.owner_id and v.driver_id=u.id
            and (o.vehicle_id is null or v.id=o.vehicle_id)))
      )`;

// Restrict chat fanout independently of generic order notifications. Only
// existing participants; no broadcast to staff or candidates by role alone.
export async function chatRecipients(q: Queryable, orderId: string): Promise<ChatRecipient[]> {
  return q.query<ChatRecipient>(`
    select u.id, case
      when u.id=o.client_id and 'client'=any(u.roles) and u.owner_id is null then 'client'
      when u.id=o.performer_id and u.roles && array['master','tow','service']::text[] then 'performer'
      else 'client' end as audience
    from orders o join users u on u.id in (o.client_id,o.created_by,o.performer_id)
    where o.id=$1 and ${CHAT_RECIPIENT_SCOPE_SQL}`,[orderId]);
}

// The existing historical financial-system-message rule is shared by HTTP
// history and legacy socket delivery. It is not a general DLP classifier.
export function redactPerformerSystemMessage<T extends { body?:unknown; kind?:unknown; sender_role?:unknown }>(message:T):T {
  if(message.kind!=='system' && message.sender_role!=='system')return message;
  const body=String(message.body??'');
  if(body.startsWith('Исполнитель закрыл выезд:') || /^Сумма\s+[\d\s,.]+\s*₽/.test(body))
    return {...message,body:'Клиенту доступен подробный расчёт. Свои удержания и выплаты смотрите в разделе «Финансы».'};
  return message;
}

// Never persist chat text in the notification inbox or send it to a
// third-party push provider. Deep link still undergoes ordinary authorization.
export function chatPushHint(orderId:string):PushMessage {
  return {kind:'normal',title:'TrakSOS',body:'Новое сообщение в чате. Откройте приложение.',data:{orderId}};
}
