import type {Preference,SaveCommand} from './shopBrandPreferenceView.ts';

const copy=(cmd:SaveCommand):SaveCommand=>({
  category:cmd.category,expectedVersion:cmd.expectedVersion,requestId:cmd.requestId,brands:[...cmd.brands],
});
const same=(a:SaveCommand,b:SaveCommand)=>a.category===b.category&&a.expectedVersion===b.expectedVersion&&
  a.requestId===b.requestId&&a.brands.length===b.brands.length&&a.brands.every((v,i)=>v===b.brands[i]);

/** One command in the mounted personal session, never a global cache or
 * storage. Host clears it on auth/scope change and unmount. Recovery requires
 * the host to have passed a fresh authorized GET through its session fence.
 */
export class PersonalPreferencePending{
  private command:SaveCommand|null=null;
  constructor(private readonly category:string){}
  remember(cmd:SaveCommand):boolean{
    if(cmd.category!==this.category||(this.command&&!same(this.command,cmd)))return false;
    this.command=copy(cmd);
    return true;
  }
  hasPending(){return this.command!==null;}
  recover(current:Preference):SaveCommand|null{
    return this.command&&current.category===this.category?copy(this.command):null;
  }
  clear(){this.command=null;}
}

/** If the current revision moved, only historical receipt reconciliation
 * remains available; never rebase or generate a new request automatically.
 */
export function canRetryPersonalPreference(current:Preference,cmd:SaveCommand):boolean{
  return current.category===cmd.category&&current.version===cmd.expectedVersion;
}
