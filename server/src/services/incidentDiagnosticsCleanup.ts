// #335: opt-in adapter for the existing 30-day diagnostics housekeeping query.
// Journal wait is bounded; the actual underlying promise retains its slot.
// A thrown cleanup query is uncertain, not proof of rollback.
import {randomUUID} from 'node:crypto';
import type {Db} from '../db/index.ts';
import {IncidentOperationJournal} from './incidentOperationJournal.ts';
import {DiagnosticWriteBudget,type DiagnosticWriteResult} from './diagnosticWriteBudget.ts';

type CleanupResult={correlationId:string;outcome:'succeeded'|'unknown';
  journal:'recorded'|'unavailable';journalWrite:DiagnosticWriteResult};
export class IncidentDiagnosticsCleanup {
  private readonly journal:IncidentOperationJournal;
  private readonly budget:DiagnosticWriteBudget;
  private active:Promise<CleanupResult>|undefined;
  constructor(private readonly db:Db,private readonly deadlineMs:number,
    private readonly now:()=>number=Date.now,journalWaitMs=250){
    if(!Number.isSafeInteger(deadlineMs)||deadlineMs<1000||deadlineMs>86400000)
      throw new Error('incident_cleanup_invalid_deadline');
    this.journal=new IncidentOperationJournal(db);
    this.budget=new DiagnosticWriteBudget(journalWaitMs,1);
  }
  runOnce():Promise<CleanupResult>{
    if(this.active)return this.active.then(r=>({...r}));
    const work=Promise.resolve().then(()=>this.run());
    this.active=work;
    void work.then(()=>{if(this.active===work)this.active=undefined;},
      ()=>{if(this.active===work)this.active=undefined;});
    return work.then(r=>({...r}));
  }
  private async run():Promise<CleanupResult>{
    const correlationId=randomUUID(),startedMs=this.now();
    let journalWrite=await this.budget.run(()=>this.journal.start({
      correlationId,eventId:randomUUID(),component:'worker',
      operationKind:'other',sourceKey:'diagnostics_cleanup',startedMs,
      deadlineMs:startedMs+this.deadlineMs}));
    let outcome:'succeeded'|'unknown'='unknown';
    try{
      await this.db.query("delete from diagnostic_events where occurred_at < now() - interval '30 days'");
      outcome='succeeded';
    }catch{/* Never replay a possibly committed cleanup. */}
    // A timed-out start may commit later. Do not assume it exists or queue an
    // observation behind it; leave that operation for the deadline monitor.
    if(journalWrite==='stored'){
      const atMs=this.now(),eventId=randomUUID();
      journalWrite=await this.budget.run(()=>this.journal.observe({correlationId,eventId,atMs,outcome}));
    }
    return {correlationId,outcome,journal:journalWrite==='stored'?'recorded':'unavailable',journalWrite};
  }
}
