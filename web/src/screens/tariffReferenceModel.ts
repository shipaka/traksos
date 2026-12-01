import {AUDIT_AUDIENCES} from './offerAuditModel.ts';
const failures=['disabled','unconfigured','invalid_envelope','digest_mismatch','signature_invalid','invalid_reference','outside_validity'] as const;
type Failure=typeof failures[number];
const ruleStates=['matching','different','current_unknown','reference_unknown'] as const;
type RuleState=typeof ruleStates[number];
const bindingStates=['current_missing','reference_unbound','current_unverifiable','current_draft','different','matching_stored_record'] as const;
type BindingState=typeof bindingStates[number];
type Row={id:string;status:Exclude<RuleState,'matching'>};
type Binding={audience:typeof AUDIT_AUDIENCES[number];status:BindingState;externalContent:'not_checked'|'not_referenced'};
export type ReferenceView={state:Failure}|{
 state:'verified';asOf:string;effectiveAt:string;expiresAt:string;consistency:'repeatable_read'|'advisory_non_atomic';
 counts:Record<RuleState,number>;differences:Row[];offerBindings:Binding[];
};
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const iso=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
export const REFERENCE_STATUS:Record<Failure,string>={
 disabled:'Подписанный эталон не подключён',unconfigured:'Источник эталона не настроен',
 invalid_envelope:'Некорректный пакет',digest_mismatch:'Контрольная сумма не совпадает',
 signature_invalid:'Подпись не прошла проверку',invalid_reference:'Некорректный эталон',
 outside_validity:'Эталон вне срока действия',
};
export const BINDING_STATUS:Record<BindingState,string>={
 current_missing:'Нет действующей редакции',reference_unbound:'Нет привязки эталона',
 current_unverifiable:'Редакция не поддаётся сверке',current_draft:'Черновик',
 different:'Редакция отличается',matching_stored_record:'Запись совпадает',
};
export const RULE_STATUS:Record<RuleState,string>={
 matching:'Совпадает',different:'Отличается',current_unknown:'Текущие данные неизвестны',reference_unknown:'Нет значения в эталоне',
};
export function decodeReferenceView(x:unknown):ReferenceView|null{
 if(!record(x))return null;
 if(failures.includes(x.state as Failure))return {state:x.state as Failure};
 if(x.state!=='verified'||x.coverage!=='selected_rules_only'||x.taxCoverage!=='not_assessed'||x.legalValidity!=='not_assessed'||
  !iso(x.asOf)||!iso(x.effectiveAt)||!iso(x.expiresAt)||x.effectiveAt>x.asOf||x.expiresAt<=x.asOf||
  (x.consistency!=='repeatable_read'&&x.consistency!=='advisory_non_atomic')||
  !record(x.counts)||!Array.isArray(x.differences)||!Array.isArray(x.offerBindings))return null;
 const counts={} as Record<RuleState,number>;
 for(const state of ruleStates){
   const n=x.counts[state];
   if(typeof n!=='number'||!Number.isSafeInteger(n)||n<0||n>49)return null;
   counts[state]=n;
 }
 // Schema v1 covers exactly 49 canonical fields, no success for partial lists.
 if(Object.values(counts).reduce((a,b)=>a+b,0)!==49||x.differences.length!==49-counts.matching||x.offerBindings.length!==AUDIT_AUDIENCES.length)return null;
 const differences:Row[]=[];
 for(const raw of x.differences){
   if(!record(raw)||typeof raw.id!=='string'||!/^[a-zA-Z][a-zA-Z0-9.]{0,99}$/.test(raw.id)||
    raw.status==='matching'||!ruleStates.includes(raw.status as RuleState)||differences.some(r=>r.id===raw.id))return null;
   differences.push({id:raw.id,status:raw.status as Row['status']});
 }
 for(const s of ruleStates.filter(s=>s!=='matching'))if(differences.filter(r=>r.status===s).length!==counts[s])return null;
 const offerBindings:Binding[]=[];
 for(const raw of x.offerBindings){
   if(!record(raw)||!AUDIT_AUDIENCES.includes(raw.audience as Binding['audience'])||
    !bindingStates.includes(raw.status as BindingState)||offerBindings.some(r=>r.audience===raw.audience)||
    (raw.externalContent!=='not_checked'&&raw.externalContent!=='not_referenced'))return null;
   offerBindings.push({audience:raw.audience as Binding['audience'],status:raw.status as BindingState,externalContent:raw.externalContent});
 }
 return {state:'verified',asOf:x.asOf,effectiveAt:x.effectiveAt,expiresAt:x.expiresAt,consistency:x.consistency,counts,differences,offerBindings};
}
