import {useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';

// Only a single, explicitly marked position is a sensible starting point.
// Keep the original framing for reference drawings or multi-position schematics.
function revealZoomTarget(scroll:HTMLDivElement){
 const targets=scroll.querySelectorAll('[data-tech-zoom-target="true"]');
 if(targets.length!==1)return;
 const target=targets[0].getBoundingClientRect(),box=scroll.getBoundingClientRect();
 const left=box.left+scroll.clientLeft,top=box.top+scroll.clientTop;
 if(target.width<=0||target.height<=0)return;
 if(target.left<left||target.right>left+scroll.clientWidth){
   scroll.scrollLeft+=target.left-left-(scroll.clientWidth-target.width)/2;
 }
 if(target.top<top||target.bottom>top+scroll.clientHeight){
   scroll.scrollTop+=target.top-top-(scroll.clientHeight-target.height)/2;
 }
}

export function TechFigureZoom({children,kind='diagram'}:{children:ReactNode;kind?:'diagram'|'guide'}){
 const guide=kind==='guide';
 const [active,setActive]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null), launch=useRef<HTMLButtonElement>(null), back=useRef<HTMLButtonElement>(null);
 const scroll=useRef<HTMLDivElement>(null);
 const title=useId(),hint=useId();
 useLayoutEffect(()=>{
   const element=dialog.current;
   if(active&&element&&!element.open){
     element.showModal();
     back.current?.focus({preventScroll:true});
     if(scroll.current)revealZoomTarget(scroll.current);
   }
   return ()=>{if(element?.open)element.close();};
 },[active]);
 return <div className="tech-figure-zoom">
   {!active&&children}
   <button ref={launch} type="button" className="btn ghost small" aria-haspopup="dialog" onClick={()=>setActive(true)}>{guide?'Увеличить памятку':'Увеличить схему'}</button>
   {active&&<dialog ref={dialog} className="tech-figure-zoom-dialog" aria-labelledby={title} aria-describedby={hint}
     onClose={()=>{setActive(false);requestAnimationFrame(()=>{if(launch.current?.isConnected)launch.current.focus();});}}>
     <div className="tech-figure-zoom-toolbar">
       <strong id={title}>{guide?'Увеличенная памятка':'Увеличенная схема'}</strong>
       <button ref={back} type="button" className="btn ghost small" onClick={()=>dialog.current?.close()}>{guide?'Назад к памятке':'Назад к схеме'}</button>
     </div>
     <p id={hint}>При необходимости прокрутите рисунок внутри окна.</p>
     <div ref={scroll} className="tech-figure-zoom-scroll" tabIndex={0} role="region" aria-label="Область прокрутки схемы">
       <div className="tech-figure-zoom-canvas">{children}</div>
     </div>
   </dialog>}
 </div>;
}
