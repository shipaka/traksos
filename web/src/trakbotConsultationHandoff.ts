// One explicit, in-memory transfer; never a URL parameter, payment or order.
// A different account, refresh or expired transfer cannot read the draft.
let pending: { actor: string; question: string; expires: number } | null = null;
export function prepareTrakbotConsultation(actor: string, question: string) {
  pending = { actor, question: question.slice(0, 700), expires: Date.now() + 60_000 };
}
export function readTrakbotConsultation(actor?: string): string {
  if (!actor || !pending || pending.actor !== actor || pending.expires <= Date.now()) return '';
  return pending.question;
}
export function clearTrakbotConsultation() { pending = null; }
for (const event of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired']) {
  window.addEventListener(event, ()=>{
    clearTrakbotConsultation();
    try {
      for(let i=sessionStorage.length-1;i>=0;i--){
        const key=sessionStorage.key(i);
        if(key?.startsWith('traksos.trakbotVehicle:'))sessionStorage.removeItem(key);
      }
    } catch { /* Storage unavailable. */ }
  });
}
