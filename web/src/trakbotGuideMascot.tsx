import {useEffect,useState,type CSSProperties} from 'react';
import './trakbotGuideMascot.css';
export type TrakBotPose='idle'|'sleep'|'smile'|'point-right'|'point-left'|'arrive';
const positions:Record<TrakBotPose,string>={idle:'0% 0%',sleep:'50% 0%',smile:'100% 0%',
  'point-right':'0% 100%','point-left':'50% 100%',arrive:'100% 100%'};
export function TrakBotGuideMascot({pose,reactTo, size='regular',ambient=false,title}:{
  pose?:TrakBotPose;reactTo?:string;title?:string;size?:'small'|'regular'|'large';ambient?:boolean;
}){
 const [visible,setVisible]=useState(true);
 const frame=pose??(reactTo==='typing'?'sleep':reactTo==='stop'||reactTo==='warning'?'idle':
   reactTo==='search'||reactTo==='thinking'?'arrive':reactTo?'smile':'idle');
 useEffect(()=>{
   if(!ambient)return;
   const update=()=>setVisible(!document.hidden);
   update();
   document.addEventListener('visibilitychange',update);
   return()=>document.removeEventListener('visibilitychange',update);
 },[ambient]);
 return <span aria-hidden="true" title={title} data-reaction={reactTo} data-pose={frame}
   className={'trakbot-mascot trakbot-mascot--'+size+(reactTo?' trakbot-mascot--'+reactTo:'')+' trakbot-guide-mascot'+(ambient&&visible?' trakbot-guide-mascot--ambient':'')}
   style={{'--trak-guide-frame':positions[frame]} as CSSProperties}>
    <span className="trakbot-mascot-truck trakbot-guide-frame"/>
    {ambient&&frame==='idle'&&<span className="trakbot-guide-frame trakbot-guide-frame--sleep"/>}
 </span>;
}
