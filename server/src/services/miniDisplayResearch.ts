import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { bad, conflict, forbidden, parse, type Router, type AuthedCtx } from '../http/router.ts';

// Must remain in sync with Android DisplayReferenceEdition / ReferenceSelection.
const editions=["WABCO_VCS2_READER","WABCO_D_READER","WABCO_E_READER","WABCO_CD_BULLETIN","WABCO_D","WABCO_D_SYSTEM","WABCO_E","WABCO_E_OEM_EXACT","WABCO_CAN_ROUTER","WABCO_ELEX","WABCO_E_HUMBAUR","WABCO_E_SYSTEM","SORL_ABS_TESTER_36302900020","VIE_101","WABCO_COMPACT_TESTER","HALDEX_GEN1_2005","HALDEX_GEN2_INFO1","HALDEX_GEN3_INFO1","HALDEX_EB4_DIAG_EXAMPLE","HALDEX_SOFT_DOCKING_GEN3","HALDEX_TPMS2","HALDEX_CAN_HUB","HALDEX_UABS_INFO2","HALDEX_GEN3_DIAG","HALDEX_MODAL_MODULAR","KNORR_TEBS4","KNORR_G2_TD2077","KNORR_G22_PRESSURE","KNORR_G2_EXAMPLE"] as const;
const associations:Record<string,readonly string[]>={
  "zf-tebs-d": [
    "WABCO_D",
    "WABCO_D_SYSTEM",
    "WABCO_D_READER"
  ],
  "zf-tebs-e": [
    "WABCO_E",
    "WABCO_E_SYSTEM",
    "WABCO_E_HUMBAUR",
    "WABCO_E_OEM_EXACT",
    "WABCO_E_READER"
  ],
  "zf-vcs-ii": [
    "WABCO_VCS2_READER"
  ],
  "kb-g22": [
    "KNORR_G22_PRESSURE"
  ],
  "kb-tebs4": [
    "KNORR_TEBS4"
  ],
  "haldex-uabs": [
    "HALDEX_UABS_INFO2"
  ],
  "haldex-eb1": [
    "HALDEX_GEN1_2005"
  ],
  "haldex-eb2": [
    "HALDEX_GEN2_INFO1"
  ],
  "haldex-eb4": [
    "HALDEX_EB4_DIAG_EXAMPLE"
  ],
  "haldex-eb3": [
    "HALDEX_GEN3_INFO1",
    "HALDEX_GEN3_DIAG"
  ],
  "haldex-modal": [
    "HALDEX_MODAL_MODULAR"
  ],
  "haldex-modular": [
    "HALDEX_MODAL_MODULAR"
  ],
  "sorl-trailer-abs": [
    "SORL_ABS_TESTER_36302900020"
  ],
  "vie-tebs": [
    "VIE_101"
  ],
  "vie-tebs-subsystem": [
    "VIE_101"
  ]
};
const code=z.string().min(1).max(32).refine(s=>s===s.trim()&&
  /^[A-Za-zА-Яа-яЁё0-9][A-Za-zА-Яа-яЁё0-9 ./_№-]*$/.test(s)&&
  s.split(/[ ./_№-]+/).every(t=>t.length<=12)&&/[0-9]/.test(s));
export const displayGroup=z.object({
  edition:z.enum(editions),target:z.string().max(48).nullable(),code,
  status:z.enum(['PARTIAL_FIELDS','NOT_FOUND'])
}).strict().refine(v=>v.target===null||(Object.hasOwn(associations,v.target)&&associations[v.target]!.includes(v.edition)));
export const displayImport=z.object({
  schema:z.literal(1),kind:z.literal('DISPLAY_REFERENCE_GAPS'),
  items:z.array(z.object({group:displayGroup,count:z.number().int().min(1).max(2147483647)}).strict()).min(1).max(100)
}).strict().refine(v=>new Set(v.items.map(i=>JSON.stringify(i.group))).size===v.items.length);
const status=z.enum(['NEW','IN_REVIEW','DOCUMENTED','REJECTED']);
export const displayDecision=z.object({group:displayGroup,revision:z.number().int().min(0).max(2147483646),
  status,evidence:z.string().trim().max(800).refine(s=>!/[\u0000-\u001f\u007f]/.test(s))
}).strict().refine(v=>!['DOCUMENTED','REJECTED'].includes(v.status)||v.evidence.length>0);
// Proposals are review artifacts only. They are never installed or interpreted
// as ECU commands. Source URL and locator are claims that require human checking.
const proposalText=(max:number)=>z.string().trim().min(1).max(max).refine(v=>!/[\u0000-\u001f\u007f]/.test(v));
export const displayProposal=z.object({
  group:displayGroup,
  revision:z.number().int().min(1).max(2147483647),
  baseCommit:z.string().regex(/^[0-9a-f]{40}$/).refine(v=>!/^0+$/.test(v)),
  component:proposalText(160),condition:proposalText(500),
  sourceUrl:z.string().max(800).url().refine(v=>{
    try{const u=new URL(v);return u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password;}catch{return false;}
  }),
  document:proposalText(160),locator:proposalText(120)
}).strict().refine(v=>v.component!==v.group.code&&v.condition!==v.group.code);
export function makeDisplayProposal(v:z.infer<typeof displayProposal>,evidence:string){
  return {schema:1,kind:'DISPLAY_REFERENCE_PROPOSAL',publication:'REVIEW_ONLY',
    baseCommit:v.baseCommit,group:v.group,reviewRevision:v.revision,reviewEvidence:evidence,
    candidate:{component:v.component,condition:v.condition,sourceUrl:v.sourceUrl,document:v.document,locator:v.locator}};
}
export function registerMiniDisplayResearch(r:Router,db:Db,disabled:()=>boolean){
  r.post('/api/admin/mini-display-research/import',['admin'],async(c:AuthedCtx)=>{
    if(disabled())throw forbidden();
    if(Buffer.byteLength(c.rawBody,'utf8')>40000)throw bad('mini_display_size');
    const data=parse(displayImport,c.body);
    // Counts are cumulative local snapshots, not unique devices or events.
    // Re-imports only update the maximum, never add or reopen reviewed groups.
    await db.tx(async(q)=>{
      for(const row of data.items)await q.query(
        `insert into mini_display_research(group_key,reported_max) values($1::jsonb,$2)
         on conflict(group_key) do update set reported_max=greatest(mini_display_research.reported_max,excluded.reported_max),
           last_received=now()`,[JSON.stringify(row.group),row.count]);
    });
    return {accepted:data.items.length};
  });
  r.get('/api/admin/mini-display-research/groups',['admin'],async(c:AuthedCtx)=>{
    if(disabled())throw forbidden();
    const page=parse(z.coerce.number().int().min(0).max(10000),c.query.get('page')??0);
    const rows=await db.query('select * from mini_display_research order by last_received desc,group_key limit 51 offset $1',[page*50]);
    return {items:rows.slice(0,50),more:rows.length>50};
  });
  r.post('/api/admin/mini-display-research/proposal',['admin'],async(c:AuthedCtx)=>{
    if(disabled())throw forbidden();
    if(Buffer.byteLength(c.rawBody,'utf8')>8000)throw bad('mini_display_proposal_size');
    const v=parse(displayProposal,c.body);
    return db.tx(async(q)=>{
      const row=await q.one<{status:string,revision:number,evidence:string}>(
        'select status,revision,evidence from mini_display_research where group_key=$1::jsonb for update',[JSON.stringify(v.group)]);
      if(!row||row.status!=='DOCUMENTED'||row.revision!==v.revision||!row.evidence.trim())throw conflict('mini_display_proposal_stale');
      const proposal=makeDisplayProposal(v,row.evidence);
      await q.query('insert into mini_display_research_history(id,group_key,actor_id,action,revision,decision) values($1,$2::jsonb,$3,$4,$5,$6::jsonb)',
        [randomUUID(),JSON.stringify(v.group),c.user.id,'PROPOSAL',v.revision,JSON.stringify({baseCommit:v.baseCommit})]);
      return proposal;
    });
  });
  r.post('/api/admin/mini-display-research/history',['admin'],async(c:AuthedCtx)=>{
    if(disabled())throw forbidden();
    const v=parse(z.object({group:displayGroup,page:z.number().int().min(0).max(10000).default(0)}).strict(),c.body);
    const rows=await db.query(
      'select action,revision,decision,created_at from mini_display_research_history where group_key=$1::jsonb order by created_at desc,id desc limit 51 offset $2',
      [JSON.stringify(v.group),v.page*50]);
    return {items:rows.slice(0,50),more:rows.length>50};
  });
  r.post('/api/admin/mini-display-research/review',['admin'],async(c:AuthedCtx)=>{
    if(disabled())throw forbidden();
    const v=parse(displayDecision,c.body);
    return db.tx(async(q)=>{
      const row=await q.one<{revision:number}>(`update mini_display_research set status=$2,evidence=$3,revision=revision+1
        where group_key=$1::jsonb and revision=$4 returning revision`,[JSON.stringify(v.group),v.status,v.evidence,v.revision]);
      if(!row)throw conflict('mini_display_review_changed');
      await q.query('insert into mini_display_research_history(id,group_key,actor_id,action,revision,decision) values($1,$2::jsonb,$3,$4,$5,$6::jsonb)',
        [randomUUID(),JSON.stringify(v.group),c.user.id,'REVIEW',row.revision,JSON.stringify({status:v.status,evidence:v.evidence})]);
      return row;
    });
  });
}
