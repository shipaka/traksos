import type {Discovery} from './platformStaffView.ts';
import {ledgerAccounts,type LedgerAccount} from './platformStaffLedgerView.ts';
import {dailyLedgerWindows,type DailyLedgerWindow} from './platformStaffLedgerDailyView.ts';

export type LedgerPreferences={open:boolean;account:LedgerAccount|'all';window:DailyLedgerWindow|null};
const defaults=():LedgerPreferences=>({open:false,account:'all',window:null});
/** Session-local UI intent only. No financial results, token, phone or storage. */
export class StaffLedgerMemory{
  private generation=0;
  private remembered:{id:string;value:LedgerPreferences}|null=null;
  private authorized:string|null=null;
  refresh(hard:boolean){
    this.generation++;this.authorized=null;
    if(hard)this.remembered=null;
    return this.generation;
  }
  bind(generation:number,discovery:Discovery|null){
    if(generation!==this.generation)return;
    const a=discovery?.enabled&&!discovery.canManage&&discovery.assignments.length===1?discovery.assignments[0]:null;
    const id=a?.role==='accountant'&&a.state==='active'?a.id:null;
    this.authorized=id;
    if(!id||this.remembered?.id!==id)this.remembered=null;
  }
  read(generation:number,id:string):LedgerPreferences{
    if(generation!==this.generation||id!==this.authorized||this.remembered?.id!==id)return defaults();
    return {...this.remembered.value};
  }
  forget(generation:number,id:string){
    if(generation===this.generation&&id===this.authorized)this.remembered=null;
  }
  write(generation:number,id:string,value:LedgerPreferences):boolean{
    if(generation!==this.generation||id!==this.authorized)return false;
    if(typeof value.open!=='boolean'||(value.account!=='all'&&!ledgerAccounts.includes(value.account))||
      (value.window!==null&&!dailyLedgerWindows.includes(value.window)))return false;
    this.remembered={id,value:{open:value.open,account:value.open?value.account:'all',window:value.window}};
    return true;
  }
}
