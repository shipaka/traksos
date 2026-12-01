import {type ConnectivityNote,parseNote,sameNote} from './roadConnectivityNote.ts';

export type RoadAutoTicket=Readonly<{note:ConnectivityNote}>;
export type RoadAutoAttempt=Readonly<{signal:AbortSignal;finish:()=>void}>;

/** Memory-only consent, per mounted view. Object identity prevents a stale
 * reconnect from consuming consent re-issued later for the same note. */
export function createRoadAutoConsent(){
  let armed:RoadAutoTicket|null=null;
  let active:{ticket:RoadAutoTicket;controller:AbortController}|null=null;
  const revoke=()=>{
    armed=null;
    const previous=active;active=null;previous?.controller.abort();
  };
  return {
    arm(note:ConnectivityNote|null,allowed:boolean):boolean{
      revoke();
      if(!allowed||!note)return false;
      const clean=parseNote(note,note);
      if(!clean)return false;
      armed=Object.freeze({note:Object.freeze(clean)});
      return true;
    },
    peek:()=>armed,
    inFlight:()=>active!==null,
    revoke,
    validate(note:ConnectivityNote|null,allowed:boolean):boolean{
      const ticket=armed??active?.ticket;
      if(!ticket)return false;
      if(!allowed||!note||!sameNote(ticket.note,note)){revoke();return false;}
      return true;
    },
    take(ticket:RoadAutoTicket,note:ConnectivityNote,allowed:boolean):RoadAutoAttempt|null{
      if(armed!==ticket)return null;
      if(!allowed||!sameNote(ticket.note,note)){revoke();return null;}
      armed=null;
      const attempt={ticket,controller:new AbortController()};
      active=attempt;
      return {signal:attempt.controller.signal,finish:()=>{if(active===attempt)active=null;}};
    }
  };
}
