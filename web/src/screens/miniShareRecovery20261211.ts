// Presentation decisions only; do not infer permissions or write success.
export function miniShareInputRejected(status:number):boolean {
  return status===400||status===422;
}
export function retainMiniSharedSnapshot(status:number):boolean {
  return status>=500&&status<600;
}
export function miniKeyIsVisible(sub:{active:boolean,hasKey:boolean}|null,loaded:boolean,busy:boolean,error:boolean):boolean {
  return loaded&&!busy&&!error&&sub?.active===true&&sub.hasKey===true;
}
