import type {Db} from '../db/index.ts';

/** Explicit operator/release evidence; presence of tables alone is not approval.
 * The caller supplies verified evidence for the current immutable build and
 * deployment. Never derive these values from user input or a single env flag. */
export type CustomerPartsReleaseEvidence={
  primaryDeployment:boolean;approvedBuild:boolean;schemaAndPrivilegesReviewed:boolean;
  authorityWritersReviewed:boolean;privacyRetentionReviewed:boolean;
  ingressLimitsInstalled:boolean;workerIsolationVerified:boolean;keyCustodyVerified:boolean;
  browserAndroidAccepted:boolean;ciGreen:boolean;
};
const required:readonly (keyof CustomerPartsReleaseEvidence)[]=[
  'primaryDeployment','approvedBuild','schemaAndPrivilegesReviewed','authorityWritersReviewed',
  'privacyRetentionReviewed','ingressLimitsInstalled','workerIsolationVerified','keyCustodyVerified',
  'browserAndroidAccepted','ciGreen'
];
export function approvedCustomerPartsRelease(e:CustomerPartsReleaseEvidence|null|undefined){
  return !!e&&required.every(k=>e[k]===true);
}
const columns:Record<string,readonly string[]>={
  orders:['customer_parts_scope_nonce','customer_parts_assignment_nonce','garage_trailer_id','trailer_snapshot'],
  users:['customer_parts_authority_nonce','delete_requested_at','admin_preview_until'],
  vehicles:['customer_parts_authority_nonce'],
  performer_profiles:['customer_parts_authority_nonce'],
  customer_supplied_part_events:['order_id','scope_epoch','revision','request_id','event'],
  customer_supplied_part_photos:['id','order_id','scope_epoch','uploader_id','request_id','key_id','sha256','size_bytes','iv','tag','ciphertext'],
  customer_parts_admission:['account_id','lane','bucket','used'],
  customer_parts_ingress_admission:['lane','slot','bucket','used'],
};
const triggers:Record<string,string>={
  orders:'customer_parts_order_nonce_guard',users:'customer_parts_user_nonce_guard',
  vehicles:'customer_parts_vehicle_nonce_guard',performer_profiles:'customer_parts_profile_nonce_guard'
};
type CatalogRow={table_name:string;column_name:string};
type TriggerRow={table_name:string;trigger_name:string;function_name:string;enabled:string;function_schema:string};
type GrantRow={table_name:string;owner_member:boolean;select_ok:boolean;insert_ok:boolean;update_ok:boolean;
  delete_ok:boolean;truncate_ok:boolean;trigger_ok:boolean};
export function checkCustomerPartsCatalog(c:readonly CatalogRow[],t:readonly TriggerRow[],g:readonly GrantRow[]){
  for(const [table,names] of Object.entries(columns)){
    if(names.some(name=>c.filter(r=>r.table_name===table&&r.column_name===name).length!==1))return false;
  }
  for(const [table,name] of Object.entries(triggers)){
    const rows=t.filter(r=>r.table_name===table&&r.trigger_name===name);
    if(rows.length!==1||rows[0].function_name!==name||rows[0].function_schema!=='public'||
      !['O','A'].includes(rows[0].enabled))return false;
  }
  for(const table of ['customer_supplied_part_events','customer_supplied_part_photos','customer_parts_admission','customer_parts_ingress_admission']){
    const rows=g.filter(r=>r.table_name===table);
    if(rows.length!==1)return false;
    const r=rows[0];
    if(r.owner_member!==false||r.select_ok!==true||r.insert_ok!==true||r.update_ok!==(['customer_parts_admission','customer_parts_ingress_admission'].includes(table))||
      r.delete_ok!==false||r.truncate_ok!==false||r.trigger_ok!==false)return false;
  }
  return true;
}
/** Read-only structural smoke gate, not a proof of trigger bodies, role
 * inheritance, column-level grants, RLS or full schema/privilege integrity. */
export async function inspectCustomerPartsCatalog(db:Db):Promise<boolean>{
  if(db.driver!=='pg')return false;
  try{return await db.tx(async q=>{
    const env=await q.one<{schema:string;replication:string;unsafe:boolean}>(`select current_schema() as schema,
      current_setting('session_replication_role') as replication,
      (rolsuper or rolcreaterole or rolbypassrls) as unsafe from pg_roles where rolname=current_user`);
    if(env?.schema!=='public'||env.replication!=='origin'||env.unsafe!==false)return false;
    const names=Object.keys(columns);
    const c=await q.query<CatalogRow>(`select c.relname as table_name,a.attname as column_name from pg_class c
      join pg_namespace n on n.oid=c.relnamespace join pg_attribute a on a.attrelid=c.oid
      where n.nspname='public' and c.relkind='r' and c.relname=any($1::text[]) and a.attnum>0 and not a.attisdropped`,[names]);
    const t=await q.query<TriggerRow>(`select c.relname as table_name,t.tgname as trigger_name,p.proname as function_name,
      t.tgenabled as enabled,pn.nspname as function_schema from pg_trigger t join pg_class c on c.oid=t.tgrelid
      join pg_namespace n on n.oid=c.relnamespace join pg_proc p on p.oid=t.tgfoid join pg_namespace pn on pn.oid=p.pronamespace
      where n.nspname='public' and c.relname=any($1::text[]) and not t.tgisinternal`,[Object.keys(triggers)]);
    const g=await q.query<GrantRow>(`select c.relname as table_name,pg_has_role(current_user,c.relowner,'MEMBER') as owner_member,
      has_table_privilege(current_user,c.oid,'SELECT') as select_ok,has_table_privilege(current_user,c.oid,'INSERT') as insert_ok,
      has_table_privilege(current_user,c.oid,'UPDATE') as update_ok,has_table_privilege(current_user,c.oid,'DELETE') as delete_ok,
      has_table_privilege(current_user,c.oid,'TRUNCATE') as truncate_ok,has_table_privilege(current_user,c.oid,'TRIGGER') as trigger_ok
      from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'
      and c.relname=any($1::text[])`,[['customer_supplied_part_events','customer_supplied_part_photos','customer_parts_admission','customer_parts_ingress_admission']]);
    return checkCustomerPartsCatalog(c,t,g);
  });}catch{return false;}
}
