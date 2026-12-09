export function verifyCatalogBatch(value: unknown, size: number, dryRun: boolean): boolean {
  if (!value || typeof value !== 'object' || !Number.isSafeInteger(size) || size <= 0) return false;
  const r=value as Record<string,unknown>;
  const n=r.newRows, e=r.existingRows;
  return r.dryRun===dryRun && r.processed===size && r.published===0 &&
    typeof n==='number' && Number.isSafeInteger(n) && n>=0 &&
    typeof e==='number' && Number.isSafeInteger(e) && e>=0 && n+e===size;
}
export function lastCatalogPage(total: number, limit: number): number {
  return Number.isSafeInteger(total) && total>=0 && Number.isSafeInteger(limit) && limit>0
    ? Math.max(0,Math.ceil(total/limit)-1) : 0;
}
export function catalogCategoryHint(categories: Record<string,string>): string {
  return Object.entries(categories).map(([code,label])=>code+' — '+label).join('; ') || 'не загружены';
}
