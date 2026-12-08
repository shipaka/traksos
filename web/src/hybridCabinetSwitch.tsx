import {useEffect,useRef} from 'react';
import {hybridCabinetChoices,type CabinetMode} from './cabinetMode.ts';
import './hybridCabinetSwitch.css';

let pendingFocus:CabinetMode|null=null;
export function HybridCabinetSwitch({roles,mode,performerKind,onChoose}:{
  roles:readonly string[];mode:CabinetMode;performerKind?:string;
  onChoose:(mode:CabinetMode)=>void;
}) {
  const selectRef=useRef<HTMLSelectElement>(null);
  useEffect(()=>{if(pendingFocus===mode){pendingFocus=null;selectRef.current?.focus();}},[mode]);
  const choices=hybridCabinetChoices(roles,performerKind);
  if(choices.length<2||!choices.some(choice=>choice.mode===mode))return null;
  return <div className="cabinet-role-switch hybrid-cabinet-switch">
    <select ref={selectRef} aria-label="Текущий рабочий кабинет" value={mode} onChange={event=>{
      const selected=choices.find(choice=>choice.mode===event.target.value);
      if(selected&&selected.mode!==mode){
        if(!window.dispatchEvent(new Event('traksos:before-cabinet-switch',{cancelable:true}))){event.currentTarget.value=mode;return;}
        pendingFocus=selected.mode;onChoose(selected.mode);
      }
    }}>
      {choices.map(choice=><option key={choice.mode} value={choice.mode}>{choice.label}</option>)}
    </select>
  </div>;
}
