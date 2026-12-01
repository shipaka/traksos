import type {Router,AuthedCtx} from './router.ts';
import {bad} from './router.ts';
import type {ComponentReminderPreferenceStore} from '../services/componentReminderPreferenceStore.ts';
export function registerComponentReminderPreferenceRoutes(r:Router,store?:ComponentReminderPreferenceStore){
  if(!store)return false;
  const path='/api/fleet/organizations/:organizationId/component-reminder-preferences';
  r.get(path,true,(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_reminder_query');return store.read(c.user,c.params.organizationId);
  });
  r.put(path,true,(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_reminder_query');return store.put(c.user,c.params.organizationId,c.body);
  });
  return true;
}
