import { useState } from 'react';
export type IllustratedMaterial={
  status:'approved'|'demo'; caption:string;
  path:[string,string,string];
  part?:{manufacturer:string;article:string;fit:'confirmed'|'unverified'};
};
export function validIllustratedMaterial(value:unknown):value is IllustratedMaterial{
 if(!value||typeof value!=='object')return false;
 const a=value as IllustratedMaterial;
 const label=(x:unknown,max:number)=>typeof x==='string'&&x.trim().length>0&&x.length<=max&&!/[\u0000-\u001f]/.test(x);
 return (a.status==='approved'||a.status==='demo')&&label(a.caption,250)&&Array.isArray(a.path)&&a.path.length===3&&a.path.every(x=>label(x,38))&&
  (a.part===undefined||!!a.part&&label(a.part.manufacturer,72)&&typeof a.part.article==='string'&&/^[A-Za-z0-9][A-Za-z0-9 ._/-]{1,39}$/.test(a.part.article)&&['confirmed','unverified'].includes(a.part.fit));
}
export function TechMaterialFigure({material}:{material:IllustratedMaterial}){
 const [copied,setCopied]=useState('');
 const {part,path}=material;
 const demo=material.status==='demo';
 async function copy(){
  if(!part)return;
  try{await navigator.clipboard.writeText(part.article);setCopied('Артикул скопирован');}
  catch{setCopied('Не удалось скопировать. Выделите артикул в карточке.');}
 }
 return <details className="tech-material" open>
  <summary>Иллюстрация и артикул</summary>
  <figure>
   <div className="tech-material-heading"><span>TRAKSOS · ТЕХБАЗА</span><strong>{demo?'Учебный пример':'Схема связи'}</strong></div>
   <ol aria-label="Маршрут по схеме">{path.map((label,i)=><li key={i}><span aria-hidden="true">0{i+1}</span><b>{label}</b></li>)}</ol>
   <figcaption>{material.caption}</figcaption>
  </figure>
  {part&&<div className="tech-material-part">
   <div><small>Производитель · артикул</small><br/><b>{part.manufacturer}</b>{' · '}<code>{part.article}</code></div>
   <p>{demo?'Учебный артикул. Не использовать для подбора.':part.fit==='confirmed'?'Подтверждён для исполнения из этой карточки.':'Совместимость не подтверждена.'}</p>
   <button type="button" className="btn ghost small" onClick={()=>void copy()}>Скопировать артикул</button>{' '}
   {(!demo&&part.fit==='confirmed'||demo)&&<a className="btn ghost small" href={'#/shop?article='+encodeURIComponent(part.article)+(demo?'&example=1':'')}>{demo?'Проверить переход в магазин':'Найти в магазине'}</a>}
   <span role="status">{copied}</span>
  </div>}
 </details>;
}
