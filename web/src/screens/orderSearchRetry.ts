export function retryEventCount(events: unknown): number|null {
  if(!Array.isArray(events)||events.some(e=>!e||typeof e.type!=='string'))return null;
  return events.filter(e=>e.type==='retry').length;
}
const changedStages=['searching','accepted','en_route','arrived','working','awaiting_confirmation','completed','cancelled','awaiting_owner','scheduled'];
export function retryReadback(value: unknown, id: string, before: number|null): 'retried'|'changed'|'uncertain' {
  if(!value||typeof value!=='object')return 'uncertain';
  const o=value as Record<string,unknown>;
  if(o.id!==id||o.you!=='client'||typeof o.status!=='string'||(o.status!=='no_performer'&&!changedStages.includes(o.status)))return 'uncertain';
  const now=retryEventCount(o.events);
  if(before!==null&&Number.isSafeInteger(before)&&before>=0&&now!==null&&now>before)return 'retried';
  return changedStages.includes(o.status)?'changed':'uncertain';
}
