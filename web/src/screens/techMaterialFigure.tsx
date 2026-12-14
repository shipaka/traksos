import { useState } from 'react';
export type IllustratedMaterial={
  status:'approved'|'demo'|'review'; caption:string;
  notes?:{purpose:string;placement:string;signal:string;checks:string};
  path:[string,string,string];
  part?:{manufacturer:string;article:string;fit:'confirmed'|'unverified'};
  characteristics?:readonly {id:string;label:string;value:string;unit:string;conditions:string;confirmed:boolean}[];
};
export function validIllustratedMaterial(value:unknown):value is IllustratedMaterial{
 if(!value||typeof value!=='object')return false;
 const a=value as IllustratedMaterial;
 const label=(x:unknown,max:number)=>typeof x==='string'&&x.trim().length>0&&x.length<=max&&!/[\u0000-\u001f]/.test(x);
 return (a.status==='approved'||a.status==='demo'||a.status==='review')&&label(a.caption,250)&&Array.isArray(a.path)&&a.path.length===3&&a.path.every(x=>label(x,38))&&
  (a.notes===undefined||!!a.notes&&[a.notes.purpose,a.notes.placement,a.notes.signal,a.notes.checks].every(x=>label(x,350)))&&
  (a.part===undefined||!!a.part&&label(a.part.manufacturer,72)&&typeof a.part.article==='string'&&/^[A-Za-z0-9][A-Za-z0-9 ._/-]{1,39}$/.test(a.part.article)&&['confirmed','unverified'].includes(a.part.fit));
}
type VerifiedCharacteristic={id:string;label:string;value:string;unit:string;conditions:string};
export function displayCharacteristics(material:IllustratedMaterial):VerifiedCharacteristic[]{
 if(material.status!=='approved'||!Array.isArray(material.characteristics))return [];
 const label=(v:unknown,limit:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=limit&&!/[\u0000-\u001f\u007f]/.test(v);
 const seen=new Set<string>(),rows:VerifiedCharacteristic[]=[];
 for(const raw of material.characteristics.slice(0,12)){
  if(!raw||typeof raw!=='object'||raw.confirmed!==true||typeof raw.id!=='string'||
    !/^[a-z][a-z0-9_-]{1,39}$/.test(raw.id)||seen.has(raw.id)||!label(raw.label,64)||
    !label(raw.value,48)||!label(raw.unit,18)||!label(raw.conditions,180))continue;
  if(!/^[+\-−≤≥<>≈~0-9]/u.test(raw.value.trim())||!/[0-9]/.test(raw.value))continue;
  seen.add(raw.id);rows.push({id:raw.id,label:raw.label.trim(),value:raw.value.trim(),unit:raw.unit.trim(),conditions:raw.conditions.trim()});
 }
 return rows;
}
export function TechMaterialFigure({material}:{material:IllustratedMaterial}){
 const [copied,setCopied]=useState('');
 const {part,path}=material;
 const demo=material.status==='demo',review=material.status==='review';
 const notes=material.notes;
 const characteristics=displayCharacteristics(material);
 async function copy(){
  if(!part)return;
  try{await navigator.clipboard.writeText(part.article);setCopied('Артикул скопирован');}
  catch{setCopied('Не удалось скопировать. Выделите артикул в карточке.');}
 }
 return <details className="tech-material" open>
  <summary>Иллюстрация и артикул</summary>
  <figure>
   <div className="tech-material-heading"><span>TRAKSOS · ТЕХБАЗА</span><strong>{demo?'Учебный пример':review?'Карта диагностики · на проверке':'Схема связи'}</strong></div>
   <ol aria-label="Маршрут по схеме">{path.map((label,i)=><li key={i}><span className="tech-material-node" aria-hidden="true">{review?<MaterialNode step={i}/>:('0'+(i+1))}</span><b>{label}</b></li>)}</ol>
   <figcaption>{material.caption}</figcaption>
  </figure>
  {notes&&<div className="tech-material-notes">
    <details open><summary>Что делает и где искать</summary><p>{notes.purpose}</p><p>{notes.placement}</p></details>
    <details><summary>Связь с блоком</summary><p>{notes.signal}</p></details>
    <details><summary>Коды и что проверить</summary><p>{notes.checks}</p></details>
  </div>}
  {characteristics.length>0&&<details className="tech-material-notes">
     <summary>Характеристики</summary>
     <dl style={{overflowWrap:'anywhere'}}>
      {characteristics.map(r=><div key={r.id}>
       <dt><b>{r.label}</b></dt>
       <dd style={{marginInlineStart:0}}>{r.value} {r.unit}<br/><small>{r.conditions}</small></dd>
      </div>)}
     </dl>
   </details>}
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
