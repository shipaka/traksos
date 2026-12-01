// Planning only. Never used as the current order commission resolver.
const services=['electric','air','autonomy','tyre','hydraulics','diag','tow'] as const;
const regions={spb:['spb'],lo:['kad30','gat','tos','vyb','lug','kir','ust']} as const;
const DAY=86400000,HOUR=3600000,MSK=3*HOUR;
export type LocalCampaignDraft={service:typeof services[number];region:keyof typeof regions;zone:string;
  fromMs:number;untilMs:number;hours:{fromHour:number;untilHour:number}|null;workerRateBps:number;reason:string};
export type ExistingCampaign={id:string;service:string|null;fromMs:number;untilMs:number};
const integer=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
export function validateLocalCampaign(d:LocalCampaignDraft){
  if(!d||!services.includes(d.service)||!Object.hasOwn(regions,d.region)||
    !(regions[d.region] as readonly string[]).includes(d.zone)||!integer(d.fromMs,0,8640000000000000)||
    !integer(d.untilMs,0,8640000000000000)||d.untilMs<=d.fromMs||d.untilMs-d.fromMs>31*DAY||
    !integer(d.workerRateBps,0,500)||typeof d.reason!=='string'||d.reason.trim().length<10||d.reason.trim().length>500||
    (d.hours!==null&&(!d.hours||!integer(d.hours.fromHour,0,23)||!integer(d.hours.untilHour,0,23)||
      d.hours.fromHour===d.hours.untilHour)))throw Error('Invalid local commission proposal');
}
export function localCampaignWindows(d:LocalCampaignDraft){
  validateLocalCampaign(d);
  if(d.hours===null)return [{fromMs:d.fromMs,untilMs:d.untilMs}];
  const windows:{fromMs:number;untilMs:number}[]=[];
  // Daily Moscow wall-clock time, current fixed UTC+03 policy. Start the
  // preceding day as well, so a period beginning at 01:00 can intersect
  // the previous day's 22:00–06:00 window. Half-open at every boundary.
  const day0=Math.floor((d.fromMs+MSK)/DAY)*DAY-MSK-DAY;
  const {fromHour,untilHour}=d.hours;
  for(let day=day0;day<d.untilMs;day+=DAY){
    const from=Math.max(d.fromMs,day+fromHour*HOUR);
    const until=Math.min(d.untilMs,day+untilHour*HOUR+(untilHour<fromHour?DAY:0));
    if(until>from)windows.push({fromMs:from,untilMs:until});
  }
  return windows;
}
export function matchesLocalDraft(d:LocalCampaignDraft,order:{service:string;region:string|null;zone:string|null;createdAtMs:number}){
  if(!order||order.service!==d.service||order.region!==d.region||order.zone!==d.zone||
    !integer(order.createdAtMs,0,8640000000000000))return false;
  return localCampaignWindows(d).some(w=>w.fromMs<=order.createdAtMs&&order.createdAtMs<w.untilMs);
}
export function localDraftsOverlap(a:LocalCampaignDraft,b:LocalCampaignDraft){
  const aa=localCampaignWindows(a),bb=localCampaignWindows(b);
  return a.service===b.service&&a.region===b.region&&a.zone===b.zone&&
    aa.some(x=>bb.some(y=>x.fromMs<y.untilMs&&y.fromMs<x.untilMs));
}
/** Existing service-wide campaigns must not silently win or lose a conflict.
 * A draft is NOT a stored campaign, a price quote or permission to activate.
 */
export function previewLocalCampaign(d:LocalCampaignDraft,existing:readonly ExistingCampaign[],complete:boolean){
  const windows=localCampaignWindows(d);
  const flags={activationSupported:false as const,rateApplied:false as const,
    existingOrdersChanged:false as const,clientFeeChanged:false as const};
  if(!complete||existing.length>1000)return {...flags,status:'unknown' as const,reason:'campaign_inventory_incomplete',conflicts:[]};
  const ids=new Set<string>();
  for(const e of existing){
    if(!e||typeof e.id!=='string'||!e.id||ids.has(e.id)||(e.service!==null&&typeof e.service!=='string')||
      !integer(e.fromMs,0,8640000000000000)||!integer(e.untilMs,0,8640000000000000)||e.untilMs<=e.fromMs)
      return {...flags,status:'unknown' as const,reason:'invalid_campaign_inventory',conflicts:[]};
    ids.add(e.id);
  }
  const conflicts=existing.filter(e=>(e.service===null||e.service===d.service)&&
    windows.some(w=>w.fromMs<e.untilMs&&e.fromMs<w.untilMs)).map(e=>e.id).sort();
  return {...flags,status:'preview' as const,scope:{service:d.service,region:d.region,zone:d.zone},
    workerRateBps:d.workerRateBps,fromMs:d.fromMs,untilMs:d.untilMs,hours:d.hours,
    windows,eligibleMinutes:windows.reduce((n,w)=>n+(w.untilMs-w.fromMs)/60000,0),
    conflicts,review:!windows.length?'empty_window':conflicts.length?'existing_campaign_conflict':'no_observed_conflict',
    standardTermsAfterWindow:'existing_order_creation_policy' as const};
}
