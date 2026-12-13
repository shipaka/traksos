import {useEffect,useState} from 'react';
import {get,onEvent} from '../api.ts';
import {pendingQueueSnapshot} from './partnerQueueRefresh20261211.ts';

export type CourierQueueView='active'|'history';
export type CourierQueuePage<T>={view:CourierQueueView;page:number;pageSize:number;total:number;totalUnits:number;items:T[]};
export function useCourierQueueRead<T>(view:CourierQueueView,page:number,number:string){
  const [revision,setRevision]=useState(0);
  const scope=JSON.stringify([view,page,number]);
  const key=JSON.stringify([scope,revision]);
  const [result,setResult]=useState<{key:string;scope:string;data:CourierQueuePage<T>|null;error:boolean}|null>(null);
  useEffect(()=>{
    let live=true;
    const path='/api/courier/jobs/page?'+new URLSearchParams({view,page:String(page),q:number});
    get<CourierQueuePage<T>>(path).then(data=>{
      if(!data||data.view!==view||data.page!==page||data.pageSize!==30||
         !Number.isSafeInteger(data.total)||data.total<0||!Number.isSafeInteger(data.totalUnits)||data.totalUnits<0||
         !Array.isArray(data.items)||data.items.length>30||data.items.length>data.total)
        throw Error('Invalid courier queue');
      if(live)setResult({key,scope,data,error:false});
    }).catch(()=>{if(live)setResult({key,scope,data:null,error:true});});
    return ()=>{live=false;};
  },[key]);
  useEffect(()=>onEvent(e=>{if(e.type==='shop'||(e.type==='connection_restored'&&e.reconnected!==false))setRevision(r=>r+1);}),[]);
  const current=result?.key===key?result:null;
  return {data:current?.data??null,pendingData:pendingQueueSnapshot(result,scope,key),error:current?.error??false,loading:current===null,reload:()=>setRevision(r=>r+1)};
}
