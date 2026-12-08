// #335: observe a real existing hourly insurance-reminder worker cycle.
// Sandbox pilot only at the composition root. Never send or repeat a reminder
// here. Success means the worker returned, NOT push/SMS delivery.
import {randomUUID} from 'node:crypto';
import type {IncidentOperationJournal} from './incidentOperationJournal.ts';

type Journal=Pick<IncidentOperationJournal,'start'|'observe'>;
type Observation='succeeded'|'unknown';
const deadlineMs=10*60*1000; // provisional pilot observation window, not a delivery SLA
const maxTimestampMs=253402300799999; // same bound as the incident journal
function validTimestamp(ms:number):boolean{
  return Number.isSafeInteger(ms)&&ms>=0&&ms<=maxTimestampMs;
}
type Stage='start'|'observe';
function warn(stage:Stage){console.warn('[incident-insurance-source]',stage,'journal_unavailable');}

export async function observeInsuranceReminderCycle<T>(journal:Journal,run:()=>Promise<T>,
  now:()=>number=Date.now,onJournalError:(stage:Stage)=>void=warn):Promise<T>{
  const correlationId=randomUUID();
  const report=(stage:Stage)=>{try{onJournalError(stage);}catch{/* monitoring must not mask business result */}};
  let registeredStart:number|null=null;
  try{
    const startedMs=now();
    if(!validTimestamp(startedMs)||!validTimestamp(startedMs+deadlineMs))throw Error('incident_invalid_time');
    await journal.start({correlationId,eventId:randomUUID(),component:'insurance',operationKind:'other',
      startedMs,deadlineMs:startedMs+deadlineMs});
    registeredStart=startedMs;
  }catch{report('start');}
  const finish=async(outcome:Observation)=>{
    if(registeredStart===null)return;
    try{
      const atMs=now();
      // Do not fabricate a timestamp on clock rollback. Leave the durable
      // operation for the deadline monitor rather than assert false evidence.
      if(!validTimestamp(atMs)||atMs<registeredStart)throw Error('incident_invalid_time');
      await journal.observe({correlationId,eventId:randomUUID(),atMs,outcome});
    }
    catch{report('observe');}
  };
  let result:T;
  try{result=await run();}
  catch(error){
    // A throw can occur after some durable reminders were committed. Do not
    // infer a confirmed failed outcome or authorize replay.
    await finish('unknown');
    throw error;
  }
  await finish('succeeded');
  return result;
}
