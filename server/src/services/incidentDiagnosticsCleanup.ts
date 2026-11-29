// #335: opt-in adapter for the existing 30-day diagnostics housekeeping query.
// A journal failure must not suppress privacy cleanup, and a thrown query is
// an uncertain outcome, not proof that a deletion was rolled back.
import {randomUUID} from 'node:crypto';
import type {Db} from '../db/index.ts';
import {IncidentOperationJournal} from './incidentOperationJournal.ts';

export class IncidentDiagnosticsCleanup {
  private readonly journal:IncidentOperationJournal;
  constructor(private readonly db:Db,private readonly deadlineMs:number,
    private readonly now:()=>number=Date.now){
    if(!Number.isSafeInteger(deadlineMs)||deadlineMs<1000||deadlineMs>86400000)
      throw new Error('incident_cleanup_invalid_deadline');
    this.journal=new IncidentOperationJournal(db);
  }
  async runOnce(){
    const correlationId=randomUUID(),startedMs=this.now();
    let registered=false;
    try{
      await this.journal.start({correlationId,eventId:randomUUID(),component:'worker',
        operationKind:'other',sourceKey:'diagnostics_cleanup',startedMs,
        deadlineMs:startedMs+this.deadlineMs});
      registered=true;
    }catch{/* Return explicit journal state; never expose database error text. */}
    let outcome:'succeeded'|'unknown'='unknown';
    try{
      await this.db.query("delete from diagnostic_events where occurred_at < now() - interval '30 days'");
      outcome='succeeded';
    }catch{/* Do not repeat a possibly committed operation. */}
    let journal:'recorded'|'unavailable'='unavailable';
    if(registered){
      try{
        await this.journal.observe({correlationId,eventId:randomUUID(),atMs:this.now(),outcome});
        journal='recorded';
      }catch{/* No false success of the journal, including stale/expired observations. */}
    }
    return {correlationId,outcome,journal};
  }
}
