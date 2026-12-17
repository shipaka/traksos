import {useId} from 'react';

export type FordFlineFuseSketchKey='ford-fline-fuse-small'|'ford-fline-fuse-large';
export function isFordFlineFuseSketch(key:unknown):key is FordFlineFuseSketchKey{
 return key==='ford-fline-fuse-small'||key==='ford-fline-fuse-large';
}
export function flinePositions(label:string){
 return [...new Set(label.match(/\b(?:F\d{1,2}|R22)\b/g)??[])];
}
function slot(kind:FordFlineFuseSketchKey,id:string):[number,number]|null{
 const n=Number(id.slice(1));
 if(kind==='ford-fline-fuse-small')return id.startsWith('F')&&n>=17&&n<=26?[146,102+(26-n)*22]:null;
 if(id==='R22')return [534,151];
 if(id.startsWith('F')&&n>=1&&n<=72)return [49+46*Math.floor((n-1)/9),130+22*((n-1)%9)];
 if(id.startsWith('F')&&n>=73&&n<=82)return [413+44*Math.floor((n-73)/5),196+22*((n-73)%5)];
 return null;
}
export function validFlinePositions(kind:FordFlineFuseSketchKey,label:string){
 const positions=flinePositions(label);
 return positions.length>=1&&positions.length<=3&&positions.every(id=>slot(kind,id)!==null);
}

export function FordFlineFuseSketch({kind,label}:{kind:FordFlineFuseSketchKey;label:string}){
 const small=kind==='ford-fline-fuse-small';
 const highlighted=flinePositions(label);
 const title=useId(),desc=useId();
 return <svg role="img" aria-labelledby={title} aria-describedby={desc} data-fline-board={small?'small':'large'}
   viewBox="0 0 570 386" width="100%" style={{display:'block',maxWidth:'720px',height:'auto',marginInline:'auto',borderRadius:12}}>
   <title id={title}>{`${small?'Малый блок F-LINE':'Большой блок F-LINE'} — ${label}`}</title>
   <desc id={desc}>Условный вид сверху. Янтарным отмечены только нужные позиции. Сверьте ориентацию с крышкой. Это не схема проводки.</desc>
   <rect width="570" height="386" rx="12" fill="#101b29"/>
   <g fontFamily="system-ui,sans-serif" fill="#eaf3fa">
    <text x="24" y="33" fontSize="19" fontWeight="760">F-LINE · {small?'малый блок':'большой блок'}</text>
    <text x="545" y="32" textAnchor="end" fontSize="13" fill="#ffc773">TRAKSOS</text>
    <rect x="22" y="50" width="526" height="291" rx="13" fill="#16293a" stroke="#7195ac" strokeWidth="2"/>
    {small?<g>
      {['C4','C3','C2','C1'].map((head,i)=><g key={head}>
        <rect x={32+127*i} y="61" width="119" height="26" rx="4" fill="#213e53"/>
        <text x={91+127*i} y="80" textAnchor="middle" fontSize="15" fontWeight="700">{head}</text>
      </g>)}
      <rect x="32" y="91" width="124" height="223" rx="6" fill="#102130" stroke="#60849a"/>
      <path d="M92 93V312M162 92V312M289 92V312M416 92V312" stroke="#7195ac" strokeDasharray="5 6" fill="none"/>
      <text x="61" y="103" fontSize="11" textAnchor="middle" fill="#a9c5d5">F07</text>
      <text x="61" y="302" fontSize="11" textAnchor="middle" fill="#a9c5d5">F16</text>
      <text x="478" y="109" fontSize="12" textAnchor="middle" fill="#a9c5d5">F06</text>
      <text x="478" y="301" fontSize="12" textAnchor="middle" fill="#a9c5d5">F01</text>
    </g>:<g>
      <rect x="34" y="65" width="502" height="43" rx="5" fill="#213e53"/>
      <text x="49" y="91" fontSize="13" fill="#c6dce9">Верхняя зона: J и реле</text>
      <rect x="32" y="115" width="361" height="201" rx="6" fill="#102130" stroke="#60849a"/>
      <rect x="398" y="181" width="83" height="135" rx="6" fill="#102130" stroke="#60849a"/>
      <rect x="488" y="115" width="48" height="201" rx="6" fill="#213e53" stroke="#60849a"/>
      {Array.from({length:7},(_,i)=><path key={i} d={`M${72+46*i} 116V315`} stroke="#406378" strokeDasharray="3 5"/>)}
      <text x="42" y="331" fontSize="11" fill="#a9c5d5">F1–F72</text>
      <text x="405" y="331" fontSize="11" fill="#a9c5d5">F73–F82</text>
      <text x="512" y="306" textAnchor="middle" fontSize="11" fill="#a9c5d5">Реле</text>
    </g>}
    {highlighted.map(id=>{
      const location=slot(kind,id);
      if(!location)return null;
      const [x,y]=location, cx=id==='R22'?512:small?124:x+6;
      return <g key={id} data-fline-slot={id} data-fline-position={`${cx},${y}`}
        data-tech-zoom-target={highlighted.length===1||undefined}>
        <rect x={cx-21} y={y-10} width="42" height="20" rx="4" fill="#ffca70" stroke="#fff1cd"/>
        <text x={cx} y={y+4} textAnchor="middle" fontSize="13" fontWeight="800" fill="#132030">{id}</text>
      </g>;
    })}
    <text x="24" y="366" fontSize="13" fill="#ccddea">Ориентация по крышке · без контактов и трассировки</text>
   </g>
 </svg>;
}
