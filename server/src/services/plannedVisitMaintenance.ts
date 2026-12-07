import type {Db} from '../db/index.ts';
import type {Notifier} from './notify.ts';
import {ReservationAlerts} from './reservationAlerts.ts';
import {ReservationDeadlineSweep} from './reservationDeadlineSweep.ts';

type Result={expiredProposals:number;expiredMoves:number;reviewRequired:number;storedAlerts:number};
/** Existing PG pilot only. A bounded tick expires before delivering so that
 * obsolete invitations cannot be emitted after their deadline. Concurrent
 * calls on one app share the in-flight promise; database locks coordinate
 * across processes. No timers or financial/order operations here. */
export function createPlannedVisitMaintenance(db:Db,notifier:Pick<Notifier,'deliverStored'>,now:()=>Date,enabled:boolean){
  if(!enabled||db.driver!=='pg')return null;
  const sweep=new ReservationDeadlineSweep(db,now);
  const alerts=new ReservationAlerts(db,notifier,now);
  let running:Promise<Result>|null=null;
  return {
    tick():Promise<Result>{
      if(running)return running;
      running=(async()=>{
        const expired=await sweep.sweep(50,'linked');
        const storedAlerts=await alerts.flush(100,'linked');
        return {...expired,storedAlerts};
      })().finally(()=>{running=null;});
      return running;
    }
  };
}
