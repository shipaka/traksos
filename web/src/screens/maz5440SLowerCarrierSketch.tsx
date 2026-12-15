const positions=[16,17,33,34,35,44,45,46,47,48,49,50,51,54,55,56] as const;
export type Maz5440SLowerCarrierKey=`maz-5440-s-lower-${typeof positions[number]}`;
const selectors=new Set<string>(positions.map(p=>'maz-5440-s-lower-'+p));
export function isMaz5440SLowerCarrierSketch(value:unknown):value is Maz5440SLowerCarrierKey{
 return typeof value==='string'&&selectors.has(value);
}
const bg='#122336',metal='#263c51',line='#7598b6',light='#eaf4ff',gold='#ffd276',active='#61491f';
const relayXs=Array.from({length:7},(_,i)=>105+i*64);
const fuses=[...Array.from({length:25},(_,i)=>27+i),...Array.from({length:15},(_,i)=>53+i)];
const reserves=new Set([36,57,65,66,67]);
export function Maz5440SLowerCarrierSketch({kind,label}:{kind:Maz5440SLowerCarrierKey;label:string}){
 const p=Number(kind.split('-').at(-1));
 const selectedRelay=p===16||p===17;
 const highlight=selectedRelay?relayXs[p-14]+23:92+((p>=53?p-53:p-27))*16+Math.floor((p>=53?p-53:p-27)/5)*9+6;
 const hy=selectedRelay?164:p>=53?257:222;
 const calloutX=Math.min(488,Math.max(145,highlight));
 return <svg viewBox="0 0 640 362" role="img" aria-label="Расположение позиции в нижнем БКА МАЗ" data-maz-s-lower={kind}>
  <rect x="2" y="2" width="636" height="358" rx="18" fill={bg}/>
  <text x="23" y="32" fill={light} fontSize="22" fontWeight="700">Нижний БКА · МАЗ-5440С5/С9</text><text x="616" y="31" fill={gold} textAnchor="end" fontSize="13">TRAKSOS</text>
  <rect x="35" y="66" width="570" height="241" rx="12" fill={metal} stroke={line} strokeWidth="2"/>
  {[79,121,165,208].map((y,i)=><rect key={y} x="47" y={y} width={i===0?36:30} height="32" rx="4" fill={bg} stroke={line}/>)}
  <text x="101" y="91" fill={line} fontSize="14">A1</text><rect x="135" y="76" width="72" height="25" rx="4" fill={bg} stroke={line}/>
  <text x="171" y="94" fill={light} textAnchor="middle" fontSize="13">A2</text>
  {[8,14].map((start,row)=>relayXs.map((x,i)=>{
   const actual=row===0?i+7:start+i,y=row===0?111:146,selected=actual===p;
   return <g key={actual}><rect data-position={actual} data-selected={selected||undefined} data-tech-zoom-target={selected||undefined} x={x} y={y} width="46" height="28" rx="4"
    fill={selected?active:bg} stroke={selected?gold:line} strokeWidth={selected?3:1}/>
    <text x={x+23} y={y+19} fill={selected?gold:line} textAnchor="middle" fontSize="13">{actual}</text></g>;
  }))}
  {fuses.map(k=>{
   const second=k>=53,i=second?k-53:k-27,x=92+i*16+Math.floor(i/5)*9,y=second?246:211,selected=k===p;
   return <rect key={k} data-position={k} data-selected={selected||undefined} data-tech-zoom-target={selected||undefined} x={x} y={y} width="12" height="22" rx="2"
     fill={selected?active:reserves.has(k)?metal:bg} stroke={selected?gold:line} strokeWidth={selected?3:1}
     strokeDasharray={reserves.has(k)?'3 2':undefined}/>;
  })}
  <text x="93" y="204" fill={light} fontSize="12">27–51</text><text x="93" y="242" fill={light} fontSize="12">53–67</text>
  {['X19','X20','X24','X21','X22','X23'].map((name,i)=><g key={name}><circle cx="570" cy={93+33*i} r="5" fill={line}/>
   <text x="579" y={97+33*i} fill={light} fontSize="11">{name}</text></g>)}
  {[68,69,70].map((count,i)=><g key={count}><rect x={365+i*61} y="246" width="41" height="25" rx="4" fill={bg} stroke={line}/>
   <text x={385+i*61} y="263" fill={line} textAnchor="middle" fontSize="13">{count}</text></g>)}
  {[51,106,163,220,295,352,419,489,547].map(x=><rect key={x} x={x} y="280" width="44" height="17" rx="3" fill={bg} stroke={line}/>)}
  <path d={'M'+highlight+' '+hy+'V313L'+calloutX+' 322'} fill="none" stroke={gold} strokeWidth="2.5"/>
  <rect x={calloutX-88} y="321" width="176" height="27" rx="6" fill={active} stroke={gold}/>
  <text x={calloutX} y="340" textAnchor="middle" fill={light} fontSize="16">{label.match(/[FК][0-9]+$/)?.[0]??''} · поз. {p}</text>
 </svg>;
}
