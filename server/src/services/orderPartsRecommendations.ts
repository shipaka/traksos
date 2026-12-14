import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, notFound, HttpError, type AuthUser } from '../http/router.ts';
import { validatePartsRecommendation, validatePartsRecommendationReview, type PartsRecommendation, type PartsRecommendationReview } from '../domain/orderPartsRecommendation.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Scope = { id: string; client_id: string; performer_id: string; vehicle_id: string; assignment: string; status: string; service: string };
type Stored = PartsRecommendation & { author: string; payer: string; vehicle: string; assignment: string };
const columns = 'proposal_id as id, order_id as "orderId", revision, rows, author_id as author, payer_id as payer, vehicle_id as vehicle, assignment_at::text as assignment';

function orderKey(value: string) {
  if (typeof value !== 'string' || !uuid.test(value)) throw bad('parts_invalid_order');
  return value.toLowerCase();
}
function proposal(input: unknown, scope: Scope) {
  try { return validatePartsRecommendation(input, {orderId: scope.id, allowedVehicleIds: [scope.vehicle_id]}); }
  catch { throw bad('parts_invalid_recommendation'); }
}
function review(input: unknown, current: PartsRecommendation) {
  try { return validatePartsRecommendationReview(input, current); }
  catch (e) { if (e instanceof Error && e.message === 'stale_recommendation') throw conflict('parts_stale_revision'); throw bad('parts_invalid_review'); }
}
function visible(stored: Stored): PartsRecommendation {
  return {id:stored.id, orderId:stored.orderId, revision:stored.revision, rows:stored.rows};
}
function decisionOrder(rows: PartsRecommendationReview['rows']) {
  return [...rows].sort((a,b)=>a.id.localeCompare(b.id));
}

/** Isolated service: never creates a purchase, changes prices, or updates an order.
 * Active writes and completed-order readback use the same direct-participant scope. */
export class OrderPartsRecommendations {
  constructor(private db: Db) {}
  private async scope(q: Queryable, actor: AuthUser, orderId: string, mode: 'master'|'payer'|'read'|'archive') {
    const key = orderKey(orderId);
    if (!uuid.test(actor.id) || actor.status !== 'active') throw forbidden();
    const user = await q.one<{roles:string[]}>(
      "select roles from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share", [actor.id]);
    if (!user) throw forbidden();
    const o = await q.one<Scope>('select id,client_id,performer_id,vehicle_id,accepted_at::text as assignment,status,service from orders where id=$1 for update',[key]);
    if (!o) throw notFound();
    const master = o.performer_id === actor.id && actor.roles.includes('master') && user.roles.includes('master');
    const payer = o.client_id === actor.id && actor.roles.includes('client') && user.roles.includes('client');
    if (!(mode==='master'?master:mode==='payer'?payer:master||payer)) throw forbidden();
    const allowedStatus=mode==='archive'?o.status==='completed':['arrived','working','awaiting_confirmation'].includes(o.status);
    if (['tow','consult'].includes(o.service) || !o.performer_id || !o.vehicle_id || !o.assignment || !allowedStatus) throw conflict('parts_order_unavailable');
    if (!await q.one('select id from vehicles where id=$1 and owner_id=$2 for share',[o.vehicle_id,o.client_id])) throw conflict('parts_vehicle_unavailable');
    return o;
  }
  private async latest(q: Queryable, scope: Scope) {
    const row = await q.one<Stored>('select '+columns+' from order_parts_recommendation_revisions where order_id=$1 order by revision desc limit 1',[scope.id]);
    if (row && (row.author!==scope.performer_id || row.payer!==scope.client_id || row.vehicle!==scope.vehicle_id || row.assignment!==scope.assignment)) throw conflict('parts_assignment_changed');
    return row;
  }
  private async getReview(q: Queryable, current: Stored) {
    return q.one<{reviewer:string;decisions:PartsRecommendationReview['rows']}>('select reviewer_id as reviewer,decisions from order_parts_recommendation_reviews where order_id=$1 and revision=$2',[current.orderId,current.revision]);
  }
  /** Advisory capability only: every actual read/write repeats the live checks. */
  async available(actor: AuthUser, orderId: string, mode: 'master'|'payer') {
    try {
      return await this.db.tx(async q=>{
        const scope=await this.scope(q,actor,orderId,mode);
        await this.latest(q,scope);
        return true;
      });
    } catch(error) {
      if (!(error instanceof HttpError && [400,403,404,409].includes(error.status))) {
        // Optional module failure must not make the canonical order inaccessible.
        console.warn('order parts recommendation capability unavailable');
      }
      return false;
    }
  }
  async archiveAvailable(actor: AuthUser, orderId: string) {
    try {
      return await this.db.tx(async q=> Boolean(await this.latest(q,await this.scope(q,actor,orderId,'archive'))));
    } catch(error) {
      if (!(error instanceof HttpError && [400,403,404,409].includes(error.status)))
        console.warn('archived parts recommendation capability unavailable');
      return false;
    }
  }
  async current(actor: AuthUser, orderId: string) { return this.read(actor,orderId,'read'); }
  async archive(actor: AuthUser, orderId: string) { return this.read(actor,orderId,'archive'); }
  private async read(actor: AuthUser, orderId: string, context:'read'|'archive') {
    return this.db.tx(async q=>{
      const scope = await this.scope(q,actor,orderId,context);
      const current = await this.latest(q,scope);
      if (!current) return null;
      const existing = await this.getReview(q,current);
      return {recommendation:visible(current), decisions:existing?.decisions??null};
    });
  }
  async submit(actor: AuthUser, orderId: string, input: unknown) {
    return this.db.tx(async q=>{
      const scope = await this.scope(q,actor,orderId,'master');
      const next = proposal(input,scope);
      const current = await this.latest(q,scope);
      if (current && current.id===next.id && current.revision===next.revision &&
          JSON.stringify(proposal(visible(current),scope))===JSON.stringify(next)) return {recommendation:visible(current),replayed:true};
      if (current ? next.id!==current.id || next.revision!==current.revision+1 : next.revision!==1) throw conflict('parts_stale_revision');
      const inserted = await q.one<Stored>('insert into order_parts_recommendation_revisions(order_id,proposal_id,revision,author_id,payer_id,vehicle_id,assignment_at,rows) values($1,$2,$3,$4,$5,$6,$7,$8::jsonb) on conflict do nothing returning '+columns,
        [scope.id,next.id,next.revision,actor.id,scope.client_id,scope.vehicle_id,scope.assignment,JSON.stringify(next.rows)]);
      if (!inserted) throw conflict('parts_revision_conflict');
      return {recommendation:visible(inserted),replayed:false};
    });
  }
  async decide(actor: AuthUser, orderId: string, input: unknown) {
    return this.db.tx(async q=>{
      const scope = await this.scope(q,actor,orderId,'payer');
      const current = await this.latest(q,scope);
      if (!current) throw notFound();
      const value = review(input,visible(current));
      const decisions = decisionOrder(value.rows);
      const prior = await this.getReview(q,current);
      if (prior) {
        const normalized = review({proposalId:current.id,revision:current.revision,rows:prior.decisions},visible(current));
        if (prior.reviewer!==actor.id || JSON.stringify(decisionOrder(normalized.rows))!==JSON.stringify(decisions)) throw conflict('parts_review_already_recorded');
        return {review:{...value,rows:decisions},replayed:true};
      }
      await q.query('insert into order_parts_recommendation_reviews(order_id,revision,reviewer_id,decisions) values($1,$2,$3,$4::jsonb)',[scope.id,current.revision,actor.id,JSON.stringify(decisions)]);
      return {review:{...value,rows:decisions},replayed:false};
    });
  }
}
