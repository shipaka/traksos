import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound } from '../http/router.ts';
import { changeContactPreference, contactAdvice, type ContactPreference } from '../domain/orderContactPreference.ts';

type User = { id: string; roles: string[]; owner_id: string | null; status: string; deleted_at: Date | null; admin_preview_until: Date | null; fleet: any };
type Intent = { id: string; owner_id: string; created_by: string; vehicle_id: string; service: string; starts_at: Date | string; status: string };
type Vehicle = { id: string; owner_id: string; driver_id: string | null };
type Revision = { revision: number; request_id: string; start_at: Date | string | null; end_at: Date | string | null; time_zone: string | null };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fields = 'revision,request_id,start_at,end_at,time_zone';
function preference(row: Revision | null): ContactPreference | null {
  if (!row) return null;
  return { revision: row.revision, requestId: row.request_id, window: row.start_at === null ? null : {
    startUtc: new Date(row.start_at).toISOString(), endUtc: new Date(row.end_at!).toISOString(), timeZone: row.time_zone!,
  }};
}
function active(u: User | undefined): u is User {
  return !!u && u.status === 'active' && !u.deleted_at && u.admin_preview_until === null;
}
function owner(u: User | undefined): u is User {
  return active(u) && u.roles.includes('client') && !u.roles.includes('driver') && u.owner_id === null;
}
type Change = { expectedRevision: number; requestId: string; window: unknown };
/** Internal candidate. Session authentication is the future route's responsibility.
 * No contact suppression, payment, dispatch, reservation or intent status changes. */
export class PlannedContactPreferenceService {
  constructor(private db: Db, private now: () => Date = () => new Date()) {}
  private async scoped(q: Queryable, actorId: string, intentId: string, sessionHash?: string) {
    if (!uuid.test(actorId) || !uuid.test(intentId)) throw notFound();
    const initial = await q.one<Intent>('select * from planned_order_intents where id=$1 and (owner_id=$2 or created_by=$2)', [intentId,actorId]);
    if (!initial) throw notFound();
    // Same lock order as PlannedOrderIntentService: vehicle, users, intent.
    const v = await q.one<Vehicle>('select id,owner_id,driver_id from vehicles where id=$1 for share', [initial.vehicle_id]);
    if (!v || v.owner_id !== initial.owner_id) throw forbidden();
    const users = await q.query<User>('select id,roles,owner_id,status,deleted_at,admin_preview_until,fleet from users where id=any($1::uuid[]) order by id for share', [[initial.owner_id,actorId]]);
    const o = users.find(u => u.id === initial.owner_id), a = users.find(u => u.id === actorId);
    if (!owner(o) || !active(a)) throw forbidden();
    if (actorId !== o.id && (actorId !== initial.created_by || !a.roles.includes('driver') ||
      a.owner_id !== o.id || v.driver_id !== a.id || o.fleet?.allow?.[initial.service === 'tow' ? 'tow' : 'repair'] === false)) throw forbidden();
    if (sessionHash !== undefined) {
      if (!/^[a-f0-9]{64}$/.test(sessionHash)) throw forbidden('Сессия больше не действует');
      const session = await q.one('select 1 from sessions where token_hash=$1 and user_id=$2 and expires_at>now() for share',[sessionHash,actorId]);
      if (!session) throw forbidden('Сессия больше не действует');
    }
    const intent = await q.one<Intent>('select * from planned_order_intents where id=$1 for update', [intentId]);
    if (!intent || intent.owner_id !== initial.owner_id || intent.vehicle_id !== initial.vehicle_id ||
      intent.created_by !== initial.created_by || intent.service !== initial.service) throw conflict('contact_changed','Обновите обращение');
    return intent;
  }
  private async latest(q: Queryable, id: string) {
    return preference(await q.one<Revision>('select '+fields+' from planned_contact_preference_revisions where intent_id=$1 order by revision desc limit 1',[id]));
  }
  private async editable(q: Queryable, intent: Intent, nowMs: number) {
    if (!['awaiting_owner','owner_allowed'].includes(intent.status) || new Date(intent.starts_at).getTime() <= nowMs) return false;
    // Once negotiation is linked, defer to its lifecycle; do not silently
    // change a preference after it might have been relied upon by a partner.
    return !(await q.one('select 1 from performer_time_reservations where planned_intent_id=$1 limit 1',[intent.id]));
  }
  async read(actorId: string, intentId: string, sessionHash?: string) {
    if (this.db.driver !== 'pg') throw conflict('contact_unavailable','Функция недоступна');
    return this.db.tx(async q => {
      const intent = await this.scoped(q,actorId,intentId,sessionHash);
      const current = await this.latest(q,intent.id), nowMs = this.now().getTime();
      return { revision: current?.revision ?? 0, editable: await this.editable(q,intent,nowMs),
        advice: contactAdvice(false,current,nowMs) };
    });
  }
  async change(actorId: string, intentId: string, input: Change, sessionHash?: string) {
    if (this.db.driver !== 'pg') throw conflict('contact_unavailable','Функция недоступна');
    if (!input || typeof input !== 'object' || Object.keys(input).sort().join(',') !== 'expectedRevision,requestId,window' ||
      typeof input.requestId !== 'string' || !/^[A-Za-z0-9._:-]{8,100}$/.test(input.requestId) ||
      !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw bad('contact_invalid','Проверьте поля');
    return this.db.tx(async q => {
      const intent = await this.scoped(q,actorId,intentId,sessionHash);
      const nowMs = this.now().getTime(), current = await this.latest(q,intent.id);
      if (!await this.editable(q,intent,nowMs)) throw conflict('contact_closed','Изменение недоступно');
      const old = preference(await q.one<Revision>('select '+fields+' from planned_contact_preference_revisions where intent_id=$1 and actor_id=$2 and request_id=$3',[intent.id,actorId,input.requestId]));
      if (old) {
        const replay = changeContactPreference(old,input,{isUrgent:false,editable:true,nowMs});
        if (!replay.ok || !replay.replay) throw conflict('contact_request_conflict','Ключ использован для другого изменения');
        // Return current state, not obsolete preference; acknowledge exact replay.
        return { appliedRevision: old.revision, revision: current!.revision, replay: true, advice: contactAdvice(false,current,nowMs) };
      }
      // Request IDs belong to the actor. Avoid mistaking another actor's
      // identical ID for a replay of the latest revision.
      const basis = current ? {...current,requestId:''} : null;
      const result = changeContactPreference(basis,input,{isUrgent:false,editable:true,nowMs});
      if (!result.ok) {
        if (result.reason === 'invalid') throw bad('contact_invalid','Проверьте интервал');
        throw conflict('contact_'+result.reason,'Обновите обращение');
      }
      const p = result.value;
      if (p.revision > 2147483647) throw conflict('contact_revision_limit','Изменение недоступно');
      await q.query('insert into planned_contact_preference_revisions(intent_id,revision,actor_id,request_id,start_at,end_at,time_zone,recorded_at) values($1,$2,$3,$4,$5,$6,$7,$8)',
        [intent.id,p.revision,actorId,p.requestId,p.window?.startUtc??null,p.window?.endUtc??null,p.window?.timeZone??null,new Date(nowMs)]);
      return { appliedRevision: p.revision, revision: p.revision, replay: false, advice: contactAdvice(false,p,nowMs) };
    });
  }
}
