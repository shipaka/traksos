import {useEffect,useRef,useState} from 'react';
import {get,getSessionEpoch,onEvent} from './api.ts';
import {applyInboxSnapshot,initialInbox,type InboxSnapshot} from './notificationInboxSummary20261216.ts';

/** Single refresh source shared between the existing bell and optional bot dock. */
export function useNotificationInboxSummary(actor:string|null,inInbox:boolean){
  const epoch=getSessionEpoch();
  const viewing=useRef(inInbox);
  viewing.current=inInbox;
  const [last,setLast]=useState<{actor:string|null;epoch:number;summary:InboxSnapshot}>({actor:null,epoch:-1,summary:initialInbox});
  useEffect(()=>{
    if(inInbox)setLast(previous=>previous.summary.delivered?{...previous,summary:{...previous.summary,delivered:false}}:previous);
  },[inInbox]);
  useEffect(()=>{
    if(!actor)return;
    const owner=actor;
    let active=true,generation=0;
    let timer:number|undefined;
    const current=()=>active&&getSessionEpoch()===epoch;
    const load=()=>{
      if(!current())return;
      const request=++generation;
      // The existing one-row read, never a separate request or prompt from the bot.
      void get<{unread:unknown;items?:unknown}>('/api/me/notifications?limit=1').then(result=>{
        if(!current()||request!==generation||!result)return;
        setLast(previous=>{
          if(!current()||request!==generation)return previous;
          const summary=previous.actor===owner&&previous.epoch===epoch?previous.summary:initialInbox;
          return {actor:owner,epoch,summary:applyInboxSnapshot(summary,result,viewing.current)};
        });
      }).catch(()=>{/* Keep this session's last confirmed snapshot on transient errors. */});
    };
    const schedule=()=>{
      if(!current()||timer!==undefined)return;
      timer=window.setTimeout(()=>{timer=undefined;load();},250);
    };
    load();
    const stop=onEvent(schedule);
    window.addEventListener('traksos:notifications-read',schedule);
    window.addEventListener('online',schedule);
    window.addEventListener('focus',schedule);
    return ()=>{
      active=false;stop();
      if(timer!==undefined)window.clearTimeout(timer);
      window.removeEventListener('traksos:notifications-read',schedule);
      window.removeEventListener('online',schedule);
      window.removeEventListener('focus',schedule);
    };
  },[actor,epoch]);
  const summary=actor&&last.actor===actor&&last.epoch===epoch?last.summary:initialInbox;
  return {count:summary.count,delivered:!inInbox&&summary.delivered};
}
