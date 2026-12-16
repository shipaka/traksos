export function retryEventCount(events: unknown): number|null {
  if(!Array.isArray(events)||events.some(e=>!e||typeof e.type!=='string'))return null;
  return events.filter(e=>e.type==='retry').length;
}
export function retryReadback(value: unknown, id: string, before: number|null): 'retried'|'changed'|'uncertain' {
  if(!value||typeof value!=='object')return 'uncertain';
  const o=value as Record<string,unknown>;
  if(o.id!==id||o.you!=='client'||typeof o.status!=='string'||!o.status)return 'uncertain';
  const now=retryEventCount(o.events);
  if(before!==null&&now!==null&&now>before)return 'retried';
  const stages=['searching','accepted','en_route','arrived','working','awaiting_confirmation','completed','cancelled','awaiting_owner','scheduled'];
  return stages.includes(o.status)?'changed':'uncertain';
}
