// Scheduling only, not an authorization grant. Clock must be monotonic.
// Keep the normal 20s refresh; allow at most another 15s to settle
// in-flight reads. Security events never use this gate.
export function createDeadlineRefreshGate(clock:()=>number=()=>performance.now()){
  let start=clock(),generation=0,serial=0;
  const active=new Set<number>();
  return {
    begin(){
      const g=generation,id=++serial;
      active.add(id);
      return ()=>{if(g===generation)active.delete(id);};
    },
    reset(){generation++;active.clear();start=clock();},
    shouldRefresh(){
      const elapsed=clock()-start;
      // Clock anomalies cause a normal refresh rather than extending it.
      if(!Number.isFinite(elapsed)||elapsed<0)return true;
      return elapsed>=35000||(elapsed>=20000&&active.size===0);
    }
  };
}
export type DeadlineRefreshGate=ReturnType<typeof createDeadlineRefreshGate>;
