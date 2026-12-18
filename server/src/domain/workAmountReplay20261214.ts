import type { Extra } from './pricing.ts';

// The caller holds the order row lock and has checked actor, transition and
// emergency freeze. A disputed or incomplete historic bill is not a replay.
type ProposalSnapshot={
  status?:string;amount_proposed_at?:unknown;result?:unknown;result_note?:unknown;
  bill?:{extras?:unknown;end?:unknown;disputed?:unknown}|null;
};
export function sameProposedWorkResult(o:ProposalSnapshot,extras:readonly Extra[],result?:string,note?:string):boolean{
  if(o.status!=='awaiting_confirmation'||!o.amount_proposed_at||!o.bill?.end||o.bill.disputed)return false;
  if((result??o.result)!==o.result||(note??o.result_note)!==o.result_note)return false;
  const saved=o.bill.extras;
  if(!Array.isArray(saved)||saved.length!==extras.length)return false;
  return saved.every((x,i)=>x&&typeof x==='object'&&x.name===extras[i].name&&x.amount===extras[i].amount);
}
