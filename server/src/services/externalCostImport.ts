import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {bad,conflict,forbidden,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';
import type {ExpenseFact,ExpenseScope} from '../domain/externalCostEvidence.ts';
import {buildExpenseManifest,expenseManifestMatches,validExpenseManifest,type ExpenseManifest} from '../domain/externalCostManifest.ts';

type Posting = Pick<ExpenseFact,'operationKey'|'sourceRef'|'state'|'category'|'kind'|'amountMinor'>;
interface BaseInput extends ExpenseScope {
  batchKey:string; day:string; reason:string;
}
export interface ImportInput extends BaseInput { postings:readonly Posting[] }
export interface ConfirmInput extends BaseInput {
  expectedRevision:number; reconciliationRef:string; manifest:ExpenseManifest; usage:{unit:string;count:number}|null;
}
type ScopeRow={id:string;accountingKey:string};
type StoredPosting=Posting & {scopeId:string;day:string};
type DayRow={complete:boolean;revision:number;reconciliationRef:string;usageUnit:string|null;usageCount:number|null};
export type ImportResult={inserted:number;promoted:number;unchanged:number;revision:number|null;complete:boolean};
export type ConfirmResult={revision:number;complete:true};

const safe=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const key=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128&&v.trim()===v;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
function validDay(v:unknown):v is string{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const ms=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v;
}
function base(input:BaseInput,now:()=>Date){
  if(!input||!id(input.accountingKey)||!id(input.serviceKey)||!id(input.batchKey)||
     typeof input.currency!=='string'||!/^[A-Z]{3}$/.test(input.currency)||
     !validDay(input.day)||input.day>=now().toISOString().slice(0,10)||
     typeof input.reason!=='string'||input.reason.trim().length<10||input.reason.trim().length>500)
    throw bad('invalid_expense_import','Некорректная область, дата или причина.');
  return {accountingKey:input.accountingKey,serviceKey:input.serviceKey,currency:input.currency,
    batchKey:input.batchKey,day:input.day,reason:input.reason.trim()};
}
function posting(p:Posting):Posting{
  if(!p||!key(p.operationKey)||!key(p.sourceRef)||!safe(p.amountMinor)||
     !['reconciled','pending','estimate'].includes(p.state)||
     !['fixed','variable','unclassified'].includes(p.category)||!['charge','credit'].includes(p.kind))
    throw bad('invalid_expense_posting','Некорректная расходная операция.');
  return {operationKey:p.operationKey,sourceRef:p.sourceRef,state:p.state,category:p.category,kind:p.kind,amountMinor:p.amountMinor};
}
function hash(v:unknown){return createHash('sha256').update(JSON.stringify(v)).digest('hex');}
function same(a:Posting,b:Posting){
  return a.operationKey===b.operationKey&&a.sourceRef===b.sourceRef&&a.state===b.state&&
    a.category===b.category&&a.kind===b.kind&&a.amountMinor===b.amountMinor;
}
async function authorize(q:Queryable,actor:AuthUser,input:BaseInput):Promise<ScopeRow>{
  const live=await q.one<{id:string}>(`select id from users where id=$1 and status='active'
    and deleted_at is null and 'admin'=any(roles) and admin_preview_until is null for share`,[actor.id]);
  if(!live)throw forbidden();
  // Lock the canonical scope before reading grants, postings or revision.
  const scope=await q.one<ScopeRow>(`select id,accounting_key as "accountingKey" from external_expense_scopes
    where accounting_key=$1 and service_key=$2 and currency=$3 and enabled for update`,
    [input.accountingKey,input.serviceKey,input.currency]);
  if(!scope)throw forbidden();
  const grant=await q.one(`select scope_id from external_expense_write_grants
    where scope_id=$1 and user_id=$2 and revoked_at is null for share`,[scope.id,actor.id]);
  if(!grant)throw forbidden();
  return scope;
}
async function run<T>(
  db:Db,actor:AuthUser,input:BaseInput,action:'import'|'confirm',digest:string,
  work:(q:Queryable,scope:ScopeRow)=>Promise<{result:T;changes:unknown}>,
):Promise<T>{
  if(config.sandboxInstance||!actor||actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  return db.tx(async q=>{
    const scope=await authorize(q,actor,input);
    const previous=await q.one<{actorId:string;action:string;requestHash:string;result:T}>(
      `select actor_id as "actorId",action,request_hash as "requestHash",result
      from external_expense_import_audit where scope_id=$1 and batch_key=$2`,[scope.id,input.batchKey]);
    if(previous){
      if(previous.actorId!==actor.id||previous.action!==action||previous.requestHash!==digest)
        throw conflict('expense_batch_conflict','Ключ операции уже использован для другого запроса.');
      return previous.result;
    }
    const {result,changes}=await work(q,scope);
    await q.query(`insert into external_expense_import_audit(scope_id,batch_key,actor_id,action,request_hash,reason,result,changes)
      values($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)`,
      [scope.id,input.batchKey,actor.id,action,digest,input.reason,JSON.stringify(result),JSON.stringify(changes)]);
    return result;
  });
}
async function readDay(q:Queryable,scopeId:string,day:string):Promise<DayRow|null>{
  return q.one<DayRow>(`select complete,revision::float8 as revision,reconciliation_ref as "reconciliationRef",
    usage_unit as "usageUnit",usage_count::float8 as "usageCount" from external_expense_day_coverage
    where scope_id=$1 and accounting_day=$2::date for update`,[scopeId,day]);
}

/** Internal only. Inputs must come from the approved canonical accounting importer.
 * This module cannot establish authenticity of an invoice from a supplied reference.
 */
export async function importExternalExpenseDay(db:Db,actor:AuthUser,input:ImportInput,now=()=>new Date()){
  const b=base(input,now);
  if(!Array.isArray(input.postings)||input.postings.length<1||input.postings.length>200)
    throw bad('invalid_expense_batch','От 1 до 200 операций в пакете.');
  const postings=(input.postings as readonly Posting[]).map(posting).sort((a,b)=>a.operationKey<b.operationKey?-1:a.operationKey>b.operationKey?1:0);
  if(new Set(postings.map(p=>p.operationKey)).size!==postings.length)
    throw bad('duplicate_expense_posting','Повтор идентификатора операции.');
  return run<ImportResult>(db,actor,b,'import',hash({b,postings}),async(q,scope)=>{
    const changes:{before:StoredPosting|null;after:Posting}[]=[];
    let inserted=0,promoted=0,unchanged=0;
    for(const p of postings){
      const old=await q.one<StoredPosting>(`select scope_id as "scopeId",to_char(accounting_day,'YYYY-MM-DD') as day,
        operation_key as "operationKey",source_ref as "sourceRef",state,category,kind,amount_minor::float8 as "amountMinor"
        from external_expense_facts where accounting_key=$1 and operation_key=$2 for update`,
        [scope.accountingKey,p.operationKey]);
      if(old){
        if(old.scopeId!==scope.id||old.day!==b.day)
          throw conflict('expense_posting_scope','Операция уже относится к другой области или дате.');
        if(same(old,p)){unchanged++;continue;}
        if(old.state==='reconciled'||p.state!=='reconciled')
          throw conflict('expense_posting_immutable','Подтверждённая операция неизменна; требуется корректирующая проводка.');
        await q.query(`update external_expense_facts set source_ref=$3,state=$4,category=$5,kind=$6,amount_minor=$7,recorded_at=now()
          where accounting_key=$1 and operation_key=$2`,[scope.accountingKey,p.operationKey,p.sourceRef,p.state,p.category,p.kind,p.amountMinor]);
        promoted++;
      }else{
        await q.query(`insert into external_expense_facts(scope_id,accounting_key,operation_key,source_ref,accounting_day,state,category,kind,amount_minor)
          values($1,$2,$3,$4,$5::date,$6,$7,$8,$9)`,[scope.id,scope.accountingKey,p.operationKey,p.sourceRef,b.day,p.state,p.category,p.kind,p.amountMinor]);
        inserted++;
      }
      changes.push({before:old,after:p});
    }
    const day=await readDay(q,scope.id,b.day);
    return {result:{inserted,promoted,unchanged,revision:day?.revision??null,complete:day?.complete??false},changes:{day:b.day,postings:changes}};
  });
}

/** Explicit certification of the exact revision by an authorized accounting actor.
 * The trusted caller must validate the external reconciliation reference and coverage,
 * including the zero-spend case, before calling. No automatic certification on import.
 */
export async function confirmExternalExpenseDay(db:Db,actor:AuthUser,input:ConfirmInput,now=()=>new Date()){
  const b=base(input,now);
  if(!safe(input.expectedRevision)||!validExpenseManifest(input.manifest)||!key(input.reconciliationRef)||input.reconciliationRef.startsWith('unverified:')||
     (input.usage!==null&&(!input.usage||!key(input.usage.unit)||!safe(input.usage.count))))
    throw bad('invalid_expense_confirmation','Некорректное подтверждение сверки.');
  const confirmation={expectedRevision:input.expectedRevision,reconciliationRef:input.reconciliationRef,
    manifest:{count:input.manifest.count,chargesMinor:input.manifest.chargesMinor,creditsMinor:input.manifest.creditsMinor,digest:input.manifest.digest},
    usage:input.usage===null?null:{unit:input.usage.unit,count:input.usage.count}};
  return run<ConfirmResult>(db,actor,b,'confirm',hash({b,confirmation}),async(q,scope)=>{
    // Create a revision-zero incomplete anchor for a genuinely empty day.
    await q.query(`insert into external_expense_day_coverage(scope_id,accounting_day,complete,reconciliation_ref)
      values($1,$2::date,false,'unverified:empty-day') on conflict(scope_id,accounting_day) do nothing`,[scope.id,b.day]);
    const old=await readDay(q,scope.id,b.day);
    if(!old||old.revision!==confirmation.expectedRevision)
      throw conflict('expense_revision_changed','Данные изменились, повторите сверку.');
    const pending=await q.one(`select 1 from external_expense_facts where scope_id=$1 and accounting_day=$2::date and state='pending' limit 1`,[scope.id,b.day]);
    if(pending)throw conflict('expense_unreconciled','Есть неподтверждённые операции.');
    const stored=await q.query<Posting>(`select operation_key as "operationKey",source_ref as "sourceRef",state,category,kind,amount_minor::float8 as "amountMinor"
      from external_expense_facts where scope_id=$1 and accounting_day=$2::date order by operation_key limit 100001`,[scope.id,b.day]);
    const actual=buildExpenseManifest(b,stored);
    if(!expenseManifestMatches(confirmation.manifest,actual))
      throw conflict('expense_manifest_mismatch','Состав или суммы операций не совпадают с подтверждённой первичкой.');
    if(old.revision===Number.MAX_SAFE_INTEGER)throw conflict('expense_revision_limit','Исчерпан диапазон ревизий.');
    const updated=await q.one<{revision:number}>(`update external_expense_day_coverage set complete=true,
      reconciliation_ref=$3,usage_unit=$4,usage_count=$5,revision=revision+1,recorded_at=now()
      where scope_id=$1 and accounting_day=$2::date and revision=$6 returning revision::float8 as revision`,
      [scope.id,b.day,confirmation.reconciliationRef,confirmation.usage?.unit??null,confirmation.usage?.count??null,old.revision]);
    if(!updated)throw conflict('expense_revision_changed','Данные изменились, повторите сверку.');
    return {result:{revision:updated.revision,complete:true},changes:{day:b.day,before:old,after:confirmation}};
  });
}
