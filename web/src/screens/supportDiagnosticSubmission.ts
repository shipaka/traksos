import {supportDiagnosticPayload,type SupportDiagnosticDraft} from './supportDiagnosticDraft.ts';

type ApprovedPayload=Extract<ReturnType<typeof supportDiagnosticPayload>,{consent:true}>;
export class SupportDiagnosticRejected extends Error{}
type Result='rejected'|'sent'|'retry_required'|'busy'|'stale'|'not_approved'|'already_sent';
type Transport=(path:string,payload:ApprovedPayload,sessionKey:object)=>Promise<unknown>;
const ticketPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** In-memory lifetime for a single existing ticket and session generation.
 * The caller supplies a transport bound to that exact authenticated session,
 * not a delayed lookup of the current account's bearer token.
 * No ticket creation, background retry, local storage or automatic capture. */
export class SupportDiagnosticSubmission{
  private pending:Readonly<ApprovedPayload>|null=null;
  private busy=false;
  private sent=false;
  private responseUncertain=false;
  private disposed=false;
  constructor(private readonly ticketId:string,private readonly sessionKey:object,
    private readonly currentSession:()=>object|null,private readonly transport:Transport){
    if(!ticketPattern.test(ticketId))throw new Error('invalid_support_ticket');
  }
  private active(){return !this.disposed&&this.currentSession()===this.sessionKey;}
  dispose(){this.disposed=true;this.pending=null;}
  async submit(draft:SupportDiagnosticDraft|null,approved:SupportDiagnosticDraft|null):Promise<Result>{
    if(!this.active())return 'stale';
    if(this.busy)return 'busy';
    if(this.sent)return 'already_sent';
    const payload=supportDiagnosticPayload(draft,approved);
    if(!payload.consent)return 'not_approved';
    if(this.pending&&JSON.stringify(payload)!==JSON.stringify(this.pending))return 'retry_required';
    this.pending=Object.freeze(payload);
    return this.send();
  }
  async retry(draft:SupportDiagnosticDraft|null,approved:SupportDiagnosticDraft|null):Promise<Result>{
    if(!this.active())return 'stale';
    if(this.busy)return 'busy';
    if(this.sent)return 'already_sent';
    const payload=supportDiagnosticPayload(draft,approved);
    if(!payload.consent||!this.pending||JSON.stringify(payload)!==JSON.stringify(this.pending))return 'not_approved';
    return this.send();
  }
  private async send():Promise<Result>{
    if(!this.active()||!this.pending)return 'stale';
    this.busy=true;
    const payload=this.pending;
    try{
      const response=await this.transport('/api/support/'+this.ticketId+'/diagnostic',payload,this.sessionKey);
      if(!this.active())return 'stale';
      if(!response||typeof response!=='object'||(response as {attached?:unknown}).attached!==true){this.responseUncertain=true;return 'retry_required';}
      this.sent=true;this.pending=null;
      return 'sent';
    }catch(error){
      if(!this.active())return 'stale';
      if(error instanceof SupportDiagnosticRejected&&!this.responseUncertain){this.pending=null;return 'rejected';}
      this.responseUncertain=true;return 'retry_required';
    }finally{this.busy=false;}
  }
}
