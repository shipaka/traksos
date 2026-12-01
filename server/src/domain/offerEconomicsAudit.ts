import type { Settings } from './defaults.ts';
import { contractEconomyAnnex } from './economicsGuide.ts';

export const ECONOMICS_MARKER = '\n\n<!-- TRAKSOS-ECONOMICS-ANNEX:V1 -->';
export type EconomicAudience = 'client'|'performer'|'insurer'|'inspection';
export interface AuditOffer {
  version: string;
  body?: string|null;
  effective_at?: Date|string|null;
}
type Status = 'missing'|'draft'|'unstructured'|'different'|'matching';
type Section = { name:string; body:string };
function sections(text:string):Section[] {
  const result:Section[]=[];
  let name='Введение', lines:string[]=[];
  for(const line of text.split('\n')) {
    if(line.startsWith('### ')) {
      result.push({name,body:lines.join('\n')});
      name=line.slice(4); lines=[];
    } else lines.push(line);
  }
  result.push({name,body:lines.join('\n')});
  return result;
}
function changedSections(actual:string, expected:string):string[] {
  const a=sections(actual), e=sections(expected);
  // Return only known canonical labels, never arbitrary document contents.
  const changed=e.filter((s,i)=>a[i]?.name!==s.name||a[i]?.body!==s.body).map(s=>s.name);
  if(a.length!==e.length) changed.push('Структура приложения');
  return changed;
}
export function auditEconomicEdition(cfg:Settings,audience:EconomicAudience,offer:AuditOffer|null,at?:Date) {
  const expected=contractEconomyAnnex(cfg,audience,at);
  let status:Status='missing';
  let changes:string[]=[];
  if(offer) {
    const body=typeof offer.body==='string'?offer.body:'';
    const parts=body.split(ECONOMICS_MARKER);
    if(parts.length===2) changes=changedSections(parts[1],expected);
    if(/черновик|draft/i.test(offer.version)) status='draft';
    else if(parts.length!==2) status='unstructured';
    else status=parts[1]===expected?'matching':'different';
  }
  const effective=offer?.effective_at==null?null:new Date(offer.effective_at);
  return {
    version:offer?.version??null,
    effectiveAt:effective&&Number.isFinite(effective.getTime())?effective.toISOString():null,
    status,
    changedSections:changes,
    upToDate:status==='matching',
    requiresReview:status!=='matching',
    coverage:'generated_economics_annex_only' as const,
  };
}
