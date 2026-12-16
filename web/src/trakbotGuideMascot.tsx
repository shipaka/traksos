import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react';
import './trakbotGuideMascot.css';
import {useTrakBotMotion} from './trakbotMotion.ts';
export type TrakBotPose='idle'|'sleep'|'smile'|'point-right'|'point-left'|'arrive';
// Root-relative deployed asset, not a local stylesheet dependency.
const atlas='url("/trakbot-model02-atlas.webp")';
const positions:Record<TrakBotPose,string>={idle:'0% 0%',sleep:'50% 0%',smile:'100% 0%',
  'point-right':'0% 100%','point-left':'50% 100%',arrive:'100% 100%'};
type Presence='awake'|'asleep'|'leaving'|'parked'|'waking'|'returning';
const NAP=38_000, PARK=125_000, WAKE=640, RETURN=820, DEPART=880;
function useTrakBotPresence(ambient:boolean):Presence {
  const [present,setPresent]=useState<Presence>('awake');
  useEffect(()=>{
    if(!ambient){setPresent('awake');return;}
    let state:Presence='awake',last=Date.now(),timer:ReturnType<typeof setTimeout>|undefined,
      motion:ReturnType<typeof setTimeout>|undefined;
    const set=(value:Presence)=>{if(state!==value){state=value;setPresent(value);}};
    const clear=()=>{if(timer!==undefined)clearTimeout(timer);timer=undefined;};
    const clearMotion=()=>{if(motion!==undefined)clearTimeout(motion);motion=undefined;};
    const schedule=()=>{
      clear();if(document.hidden)return;
      const age=Date.now()-last;
      if(age>=PARK){clearMotion();set('leaving');motion=setTimeout(()=>set('parked'),DEPART);return;}
      if(age>=NAP){clearMotion();set('asleep');timer=setTimeout(schedule,Math.max(1,PARK-age));return;}
      timer=setTimeout(schedule,Math.max(1,NAP-age));
    };
    const activate=(immediate:boolean)=>{
      if(document.hidden)return;
      const now=Date.now(),age=now-last;
      if(!immediate&&state==='awake'&&age<1000)return;
      const was=state;
      last=now;
      if(was==='leaving'){
        clearMotion();set('waking');motion=setTimeout(()=>set('awake'),WAKE);
      }else if(was==='parked'||(immediate&&age>=PARK)){
        clearMotion();set('returning');motion=setTimeout(()=>set('awake'),RETURN);
      }else if(was==='asleep'||(immediate&&age>=NAP&&was==='awake')){
        clearMotion();set('waking');motion=setTimeout(()=>set('awake'),WAKE);
      }
      schedule();
    };
    const activity=()=>activate(false);
    const visibility=()=>{if(document.hidden){clear();clearMotion();if(state==='leaving')set('parked');else if(state==='waking'||state==='returning')set('awake');}else activate(true);};
    const names=['pointermove','pointerdown','keydown','scroll'] as const;
    for(const name of names)window.addEventListener(name,activity,{capture:true,passive:true});
    document.addEventListener('visibilitychange',visibility);
    schedule();
    return()=>{clear();clearMotion();for(const name of names)window.removeEventListener(name,activity,true);document.removeEventListener('visibilitychange',visibility);};
  },[ambient]);
  return ambient?present:'awake';
}
export function TrakBotGuideMascot({pose,reactTo,size='regular',ambient=false,title}:{
  pose?:TrakBotPose;reactTo?:string;title?:string;size?:'small'|'regular'|'large';ambient?:boolean;
}){
 const frame=pose??(reactTo==='typing'?'sleep':reactTo==='stop'||reactTo==='warning'?'idle':
   reactTo==='search'||reactTo==='thinking'?'arrive':reactTo?'smile':'idle');
 const motion=useTrakBotMotion();
 const isAmbient=ambient&&frame==='idle';
 const presence=useTrakBotPresence(isAmbient&&motion);
 const previous=useRef(frame);
 const [lowering,setLowering]=useState<'point-left'|'point-right'|null>(null);
 useLayoutEffect(()=>{
  const old=previous.current;
  previous.current=frame;
  if(!motion||old===frame||(old!=='point-left'&&old!=='point-right')){setLowering(null);return;}
  setLowering(old);
  const timer=setTimeout(()=>setLowering(null),360);
  return ()=>clearTimeout(timer);
 },[frame,motion]);
 return <span aria-hidden="true" title={title} data-reaction={reactTo} data-pose={frame} data-presence={presence}
   className={'trakbot-mascot trakbot-mascot--'+size+(reactTo?' trakbot-mascot--'+reactTo:'')+' trakbot-guide-mascot'+(isAmbient?' trakbot-guide-mascot--ambient':'')}
   style={{'--trak-guide-atlas':atlas,'--trak-guide-frame':positions[frame]} as CSSProperties}>
    <span className="trakbot-guide-scene">
      <span className="trakbot-mascot-truck trakbot-guide-frame"/>
      {lowering&&motion&&<span className="trakbot-guide-frame trakbot-guide-arm" data-retract={lowering}
        style={{'--trak-guide-frame':positions[lowering]} as CSSProperties}/>}
      {isAmbient&&<><span className="trakbot-guide-frame trakbot-guide-frame--sleep"/>
        <span className="trakbot-guide-frame trakbot-guide-frame--arrive"/>
        <span className="trakbot-guide-glint"/></>}
    </span>
    {isAmbient&&<span className="trakbot-guide-parking-mark">T</span>}
 </span>;
}
