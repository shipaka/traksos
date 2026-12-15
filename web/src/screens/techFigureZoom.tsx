import {useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import './techFigureZoom.css';

export function TechFigureZoom({children}:{children:ReactNode}){
 const [active,setActive]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null), launch=useRef<HTMLButtonElement>(null), back=useRef<HTMLButtonElement>(null);
 const title=useId(),hint=useId();
 useLayoutEffect(()=>{
   const element=dialog.current;
   if(active&&element&&!element.open){element.showModal();back.current?.focus();}
   return ()=>{if(element?.open)element.close();};
 },[active]);
 return <div className="tech-figure-zoom">
   {!active&&children}
   <button ref={launch} type="button" className="btn ghost small" aria-haspopup="dialog" onClick={()=>setActive(true)}>Увеличить схему</button>
   {active&&<dialog ref={dialog} className="tech-figure-zoom-dialog" aria-labelledby={title} aria-describedby={hint}
     onClose={()=>{setActive(false);requestAnimationFrame(()=>{if(launch.current?.isConnected)launch.current.focus();});}}>
     <div className="tech-figure-zoom-toolbar">
       <strong id={title}>Увеличенная схема</strong>
       <button ref={back} type="button" className="btn ghost small" onClick={()=>dialog.current?.close()}>Назад к схеме</button>
     </div>
     <p id={hint}>При необходимости прокрутите рисунок внутри окна.</p>
     <div className="tech-figure-zoom-scroll" tabIndex={0} role="region" aria-label="Область прокрутки схемы">
       <div className="tech-figure-zoom-canvas">{children}</div>
     </div>
   </dialog>}
 </div>;
}
