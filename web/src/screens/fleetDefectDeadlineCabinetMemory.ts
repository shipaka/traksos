import {validDeadlineCabinetScope,type DeadlineCabinetScope} from './fleetDefectDeadlineCapabilityView.ts';
import {applyDeadlinePeriod,type DeadlinePeriod} from './fleetDefectDeadlinePeriod.ts';
type Choice={opened:true;period:DeadlinePeriod|null};
const keyOf=(s:DeadlineCabinetScope)=>JSON.stringify([s.organizationId,s.membershipId,s.audience]);
const copy=(c:Choice):Choice=>({opened:true,period:c.period?{...c.period}:null});
// One instance per live account/bearer Session. Never store report rows,
// credentials, permissions, capability receipts, or data in browser storage.
export function createDeadlineCabinetMemory(){
  let generation=0;
  const choices=new Map<string,Choice>(),drafts=new Map<string,DeadlinePeriod>();
  const validDraft=(p:DeadlinePeriod)=>[p.from,p.to].every(v=>typeof v==='string'&&(v===''||/^\d{4}-\d{2}-\d{2}$/.test(v)));
  const current=(g:number)=>g===generation;
  return {
    isCurrent:current,
    advance(preserve:boolean){generation++;if(!preserve){choices.clear();drafts.clear();}return generation;},
    retain(g:number,scopes:readonly DeadlineCabinetScope[]){
      if(!current(g))return;
      const allowed=new Set(scopes.filter(validDeadlineCabinetScope).map(keyOf));
      for(const key of choices.keys())if(!allowed.has(key)){choices.delete(key);drafts.delete(key);}
    },
    read(g:number,s:DeadlineCabinetScope){
      if(!current(g)||!validDeadlineCabinetScope(s))return null;
      const c=choices.get(keyOf(s));return c?copy(c):null;
    },
    open(g:number,s:DeadlineCabinetScope){
      if(!current(g)||!validDeadlineCabinetScope(s))return false;
      const key=keyOf(s);
      // The current staff pilot exposes at most two contexts.
      if(!choices.has(key)&&choices.size>=2)return false;
      if(!choices.has(key))choices.set(key,{opened:true,period:null});
      return true;
    },
    apply(g:number,s:DeadlineCabinetScope,p:DeadlinePeriod){
      if(!current(g)||!validDeadlineCabinetScope(s)||!applyDeadlinePeriod(s,p)||!choices.has(keyOf(s)))return false;
      choices.set(keyOf(s),{opened:true,period:{from:p.from,to:p.to}});return true;
    },
    saveDraft(g:number,s:DeadlineCabinetScope,p:DeadlinePeriod){
      if(!current(g)||!validDeadlineCabinetScope(s)||!choices.has(keyOf(s))||!validDraft(p))return false;
      drafts.set(keyOf(s),{from:p.from,to:p.to});return true;
    },
    readDraft(g:number,s:DeadlineCabinetScope){
      if(!current(g)||!validDeadlineCabinetScope(s))return null;
      const p=drafts.get(keyOf(s));return p?{...p}:null;
    },
    forget(g:number,s:DeadlineCabinetScope){
      if(current(g)&&validDeadlineCabinetScope(s)){choices.delete(keyOf(s));drafts.delete(keyOf(s));}
    }
  };
}
export type DeadlineCabinetMemory=ReturnType<typeof createDeadlineCabinetMemory>;
