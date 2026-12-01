import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,parse,type Router,type AuthedCtx} from './router.ts';
import {config} from '../config.ts';
import {readLocalCampaignPreview} from '../services/localCommissionPreview.ts';
const base='/api/admin/commission-local-preview';
export const localCommissionInput=z.object({service:z.enum(['electric','air','autonomy','tyre','hydraulics','diag','tow']),
  region:z.enum(['spb','lo']),zone:z.string().min(1).max(20),
  fromMs:z.number().int().min(0).max(8640000000000000),untilMs:z.number().int().min(0).max(8640000000000000),
  hours:z.object({fromHour:z.number().int().min(0).max(23),untilHour:z.number().int().min(0).max(23)}).strict().nullable(),
  workerRateBps:z.number().int().min(0).max(500),reason:z.string().trim().min(10).max(500)}).strict();
export function registerLocalCommissionPreview(r:Router,db:Db,enabled=false,now=()=>new Date()){
  const available=enabled===true&&db.driver==='pg'&&!config.sandboxInstance;
  r.get(base+'/availability',['admin'],()=>({available}));
  if(!available)return;
  r.post(base,['admin'],(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');
    return readLocalCampaignPreview(db,c.user,parse(localCommissionInput,c.body),now);
  });
}
