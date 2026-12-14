import { useEffect, useId, useRef, useState } from 'react';
export type IllustratedMaterial={
  status:'approved'|'demo'|'review'; caption:string;
  notes?:{purpose:string;placement:string;signal:string;checks:string};
  path:[string,string,string];
  part?:{manufacturer:string;article:string;fit:'confirmed'|'unverified'};
};
export function validIllustratedMaterial(value:unknown):value is IllustratedMaterial{
 if(!value||typeof value!=='object')return false;
 const a=value as IllustratedMaterial;
 const label=(x:unknown,max:number)=>typeof x==='string'&&x.trim().length>0&&x.length<=max&&!/[\u0000-\u001f]/.test(x);
 return (a.status==='approved'||a.status==='demo'||a.status==='review')&&label(a.caption,250)&&Array.isArray(a.path)&&a.path.length===3&&a.path.every(x=>label(x,38))&&
  (a.notes===undefined||!!a.notes&&[a.notes.purpose,a.notes.placement,a.notes.signal,a.notes.checks].every(x=>label(x,350)))&&
  (a.part===undefined||!!a.part&&label(a.part.manufacturer,72)&&typeof a.part.article==='string'&&/^[A-Za-z0-9][A-Za-z0-9 ._/-]{1,39}$/.test(a.part.article)&&['confirmed','unverified'].includes(a.part.fit));
}
export function TechMaterialFigure({material}:{material:IllustratedMaterial}){
 const [copied,setCopied]=useState('');
 const [enlarged,setEnlarged]=useState(false);
 const viewer=useRef<HTMLDialogElement>(null), opener=useRef<HTMLButtonElement>(null);
 const headingId=useId();
 useEffect(()=>{
  const back=(event:Event)=>{
   const dialog=viewer.current;
   if(!dialog?.open)return;
   event.preventDefault();
   // Android's WebView bridge must not pop the card or any background overlay.
   event.stopImmediatePropagation();
   dialog.close();
  };
  window.addEventListener('traksos-native-back',back,true);
  return ()=>window.removeEventListener('traksos-native-back',back,true);
 },[]);

 const {part,path}=material;
 const demo=material.status==='demo',review=material.status==='review';
 const notes=material.notes;
 async function copy(){
  if(!part)return;
  try{await navigator.clipboard.writeText(part.article);setCopied('Артикул скопирован');}
  catch{setCopied('Не удалось скопировать. Выделите артикул в карточке.');}
 }
 const figure=(  <figure>
   <div className="tech-material-heading"><span>TRAKSOS · ТЕХБАЗА</span><strong>{demo?'Учебный пример':review?'Карта диагностики · на проверке':'Схема связи'}</strong></div>
   <ol aria-label="Маршрут по схеме">{path.map((label,i)=><li key={i}><span className="tech-material-node" aria-hidden="true">{review?<MaterialNode step={i}/>:('0'+(i+1))}</span><b>{label}</b></li>)}</ol>
   <figcaption>{material.caption}</figcaption>
  </figure>
 );
 return <details className="tech-material" open>
  <summary>Иллюстрация и артикул</summary>
  {figure}
  {!demo&&!review&&<><button ref={opener} type="button" className="btn ghost small tech-material-enlarge" onClick={()=>{
    if(!viewer.current||viewer.current.open)return;
    viewer.current.showModal();
    setEnlarged(true);
  }}>Увеличить схему</button>
  <dialog ref={viewer} aria-labelledby={headingId} className="tech-material-dialog" onClose={()=>{
    setEnlarged(false);
    opener.current?.focus({preventScroll:true});
  }}>
   <div className="tech-material-dialog-bar">
    <strong id={headingId}>Увеличенная схема</strong>
    <button type="button" className="btn ghost small" autoFocus onClick={()=>viewer.current?.close()}>Закрыть</button>
   </div>
   {enlarged&&figure}
  </dialog></>}
  {notes&&<div className="tech-material-notes">
    <details open><summary>Что делает и где искать</summary><p>{notes.purpose}</p><p>{notes.placement}</p></details>
    <details><summary>Связь с блоком</summary><p>{notes.signal}</p></details>
    <details><summary>Коды и что проверить</summary><p>{notes.checks}</p></details>
  </div>}
  {part&&<div className="tech-material-part">
   <div><small>Производитель · артикул</small><br/><b>{part.manufacturer}</b>{' · '}<code>{part.article}</code></div>
   <p>{demo?'Учебный артикул. Не использовать для подбора.':review?'Артикул из бюллетеня. Сверьте замену и применимость по VIN.':part.fit==='confirmed'?'Подтверждён для исполнения из этой карточки.':'Совместимость не подтверждена.'}</p>
   <button type="button" className="btn ghost small" onClick={()=>void copy()}>Скопировать артикул</button>{' '}
   {(!demo&&!review&&part.fit==='confirmed'||demo)&&<a className="btn ghost small" href={'#/shop?article='+encodeURIComponent(part.article)+(demo?'&example=1':'')}>{demo?'Проверить переход в магазин':'Найти в магазине'}</a>}
   <span role="status">{copied}</span>
  </div>}
 </details>;
}

function MaterialNode({step}:{step:number}){
 return <svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
  {step===0?<><path d="M3 19h8l4-6h10l4 4v5h-8l-5 3H3z"/><path d="M6 9h6m-4 4h6"/></>:step===1?<><path d="m9 23 5-5m1-9 5-5 7 7-5 5m-8 2-3-3 6-6 6 6-6 6z"/><path d="m7 25 2-2m-5 5 1-1"/></>:<><rect x="7" y="7" width="18" height="18" rx="3"/><path d="M12 12h8v8h-8zM3 13h4m-4 6h4m18-6h4m-4 6h4"/></>}
 </svg>;
}
