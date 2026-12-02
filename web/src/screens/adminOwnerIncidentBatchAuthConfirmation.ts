export type ConfirmedBatchAuth={actorId:string;token:string;confirmation:string};
type Ticket={readonly sequence:number;readonly token:string};
type Env={token:()=>string|null;visible:()=>boolean;online:()=>boolean;generation:()=>string};
const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const stamp=/^[A-Za-z0-9_-]{1,128}$/;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
/** This observer does not request /me. The app supplies only the successful,
 * latest canonical network response, never cached identity or a role guess. */
export class IncidentBatchAuthConfirmation{
 private sequence=0;
 private pending:Ticket|null=null;
 private value:ConfirmedBatchAuth|null=null;
 private issued=new Set<string>();
 private closed=false;
 private listeners=new Set<()=>void>();
 constructor(private readonly env:Env){}
 subscribe(f:()=>void){this.listeners.add(f);return ()=>{this.listeners.delete(f);};}
 private emit(){for(const f of [...this.listeners]){try{f();}catch{/* observers cannot grant */}}}
 private live(token:string){try{return this.env.token()===token&&this.env.visible()&&this.env.online();}catch{return false;}}
 snapshot():ConfirmedBatchAuth|null{
   return !this.closed&&this.value&&this.live(this.value.token)?{...this.value}:null;
 }
 invalidate(){
   this.pending=null;this.value=null;this.sequence++;this.emit();
 }
 begin(token:string|null):Ticket|null{
   this.invalidate();
   if(this.closed||typeof token!=='string'||!tokenPattern.test(token)||!this.live(token))return null;
   const ticket=Object.freeze({sequence:this.sequence,token});this.pending=ticket;return ticket;
 }
 fail(ticket:Ticket|null){
   if(ticket&&ticket===this.pending)this.invalidate();
 }
 accept(ticket:Ticket|null,me:unknown):boolean{
   if(this.closed||!ticket||ticket!==this.pending||ticket.sequence!==this.sequence)return false;
   this.pending=null;
   if(!this.live(ticket.token)||!obj(me)||typeof me.id!=='string'||!uuid.test(me.id)||
     me.owner_id!==null||!Array.isArray(me.roles)||me.roles.length!==1||me.roles[0]!=='admin'){
     this.value=null;this.emit();return false;
   }
   let confirmation:string;
   try{confirmation=this.env.generation();}catch{this.emit();return false;}
   if(typeof confirmation!=='string'||!stamp.test(confirmation)||this.issued.has(confirmation)||this.issued.size>=1024){
     this.closed=true;this.invalidate();return false;
   }
   if(!this.live(ticket.token)||ticket.sequence!==this.sequence)return false;
   this.issued.add(confirmation);this.value={actorId:me.id,token:ticket.token,confirmation};this.emit();return true;
 }
 dispose(){this.closed=true;this.invalidate();this.listeners.clear();}
}
