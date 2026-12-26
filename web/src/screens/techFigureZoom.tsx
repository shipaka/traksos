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

// On resize keep the marked part in view until the reader has panned.
// Window resizing can clamp scroll offsets on its own; distinguish that
// from a scroll at unchanged dimensions.
function followZoomTarget(port:HTMLDivElement){
 const dimensions=()=>port.clientWidth+':'+port.clientHeight;
 let size=dimensions(),left=port.scrollLeft,top=port.scrollTop,panned=false;
 const recordPan=()=>{
   if(dimensions()===size&&(Math.abs(port.scrollLeft-left)>1||Math.abs(port.scrollTop-top)>1))panned=true;
 };
 if(typeof ResizeObserver==='undefined'||port.querySelectorAll('[data-tech-zoom-target="true"]').length!==1)return;
 const observer=new ResizeObserver(()=>{
   const next=dimensions();
   if(next===size)return;
   size=next;
   if(!panned)revealZoomTarget(port);
   left=port.scrollLeft;
   top=port.scrollTop;
 });
 port.addEventListener('scroll',recordPan,{passive:true});
 observer.observe(port);
 return ()=>{
   observer.disconnect();
   port.removeEventListener('scroll',recordPan);
 };
}

export function TechFigureZoom({children,kind='diagram',preserveTextLayout=false}:{children:ReactNode;kind?:'diagram'|'guide';preserveTextLayout?:boolean}){
 const guide=kind==='guide';
 const [active,setActive]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null), launch=useRef<HTMLButtonElement>(null), back=useRef<HTMLButtonElement>(null);
 const scroll=useRef<HTMLDivElement>(null);
 const inline=useRef<HTMLDivElement>(null),inlineHeight=useRef(0);
 const title=useId(),hint=useId();
 useLayoutEffect(()=>{
   const element=dialog.current;
   let stopFollowing:(()=>void)|undefined;
   const closeFromNativeBack=(event:Event)=>{
     if(event.defaultPrevented||!element?.open)return;
     // When handled, the Android host does not traverse WebView history.
     event.preventDefault();
     element.close();
   };
   if(active&&element&&!element.open){
     element.showModal();
     window.addEventListener('traksos-native-back',closeFromNativeBack);
     back.current?.focus({preventScroll:true});
     if(scroll.current){
       revealZoomTarget(scroll.current);
       stopFollowing=followZoomTarget(scroll.current);
     }
   }
   return ()=>{
     window.removeEventListener('traksos-native-back',closeFromNativeBack);
     stopFollowing?.();
     if(element?.open)element.close();
   };
 },[active]);
 return <div className="tech-figure-zoom">
   {preserveTextLayout?(
     // Plain text routes have no SVG identifiers or focusable descendants.
     // Keep their footprint while the dialog is open, otherwise a short
     // viewport can clamp document scroll before focus returns to the launcher.
     <div aria-hidden={active||undefined} style={active?{visibility:'hidden'}:undefined}>{children}</div>
   ):(
     // Move the real diagram into the dialog without duplicating SVG IDs.
     // Reserve its measured footprint so opening the dialog cannot clamp page scroll.
     <div ref={inline} data-tech-zoom-inline="true" aria-hidden={active||undefined}
       style={{display:'flow-root',height:active&&inlineHeight.current>0?inlineHeight.current:undefined}}>
       {!active&&children}
     </div>
   )}
   <button ref={launch} type="button" className="btn ghost small" aria-haspopup="dialog" onClick={()=>{
     const height=inline.current?.getBoundingClientRect().height??0;
     inlineHeight.current=Number.isFinite(height)&&height>0?height:0;
     setActive(true);
   }}>{guide?'Увеличить памятку':'Увеличить схему'}</button>
   {active&&<dialog ref={dialog} className="tech-figure-zoom-dialog" data-tech-zoom-kind={preserveTextLayout?'reference':kind} aria-labelledby={title} aria-describedby={hint}
     onClose={event=>{
       const closed=event.currentTarget;
       setActive(false);
       requestAnimationFrame(()=>{
         const trigger=launch.current,focused=document.activeElement;
         if(!trigger?.isConnected||focused===trigger)return;
         // A faster Tab/click may already have moved focus outside the dialog.
         if(!focused||focused===document.body||!focused.isConnected||closed.contains(focused)){
           trigger.focus({preventScroll:true});
         }
       });
     }}>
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
