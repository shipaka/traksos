import type {Db,Queryable} from '../db/index.ts';
// Metadata only. This is not permission or schema certification, and never
// runs a migration or queries private vehicle/defect records.
const required={
  sessions:['token_hash','user_id','expires_at'],
  users:['id','status','deleted_at','delete_requested_at','admin_preview_until','owner_id','roles'],
  fleet_organizations:['id','created_by'],
  fleet_organization_memberships:['id','organization_id','user_id','member_role','ended_at'],
  fleet_organization_vehicle_scopes:['id','membership_id','vehicle_id','legacy_owner_id','revoked_at','invalidated_at'],
  vehicles:['id','owner_id','brand','model','year'],
  fleet_defects:['organization_id','vehicle_id','defect_id'],
  fleet_defect_events:['organization_id','vehicle_id','defect_id','sequence','event_id','actor_id','at_ms','payload'],
  fleet_defect_read_grants:['id','revision','organization_id','membership_id','owner_membership_id','actor_id','owner_id','audience','issued_at','ended_at','end_reason','ended_by'],
  fleet_defect_read_grant_vehicles:['grant_id','vehicle_id','scope_id']
} as const;
type Relation=keyof typeof required;
type ColumnRow={relation:string;column_name:string};
export type DeadlineReadiness={metadataReady:boolean;missing:string[];releaseReady:false;reason:'metadata_only'|'not_pg'|'metadata_unavailable'};
export async function inspectDefectDeadlineRelations(q:Queryable):Promise<DeadlineReadiness>{
  const rows=await q.query<ColumnRow>(`select c.relname as relation,a.attname as column_name
    from pg_class c join pg_attribute a on a.attrelid=c.oid
    where c.relname=any($1::text[]) and c.oid=to_regclass(quote_ident(c.relname))
      and c.relkind in ('r','p') and a.attnum>0 and not a.attisdropped
      and has_table_privilege(c.oid,'SELECT')`,[Object.keys(required)]);
  const present=new Set(rows.map(r=>r.relation+'.'+r.column_name));
  const missing=Object.entries(required).flatMap(([relation,columns])=>columns.filter(c=>!present.has(relation+'.'+c)).map(c=>relation+'.'+c));
  return {metadataReady:missing.length===0,missing,releaseReady:false,reason:'metadata_only'};
}
export async function inspectFleetDefectDeadlineReadiness(db:Db):Promise<DeadlineReadiness>{
  if(db.driver!=='pg')return {metadataReady:false,missing:[],releaseReady:false,reason:'not_pg'};
  try{return await db.tx(async q=>{
    await q.query('set transaction isolation level repeatable read read only');
    return inspectDefectDeadlineRelations(q);
  });}catch{return {metadataReady:false,missing:[],releaseReady:false,reason:'metadata_unavailable'};}
}
