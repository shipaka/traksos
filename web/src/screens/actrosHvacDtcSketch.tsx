const families={
 '01':['B32','Температура салона','sensors'],
 '02':['B930','Температура воздуха у ног','sensors'],
 '03':['B931 слева','Левый канал датчика солнца','sun'],
 '04':['B931 справа','Правый канал датчика солнца','sun'],
 '05':['B49','Наружная температура','sensors'],
 '10':['M902','Заслонка обдува стекла','flap'],
 '11':['M900','Заслонка рециркуляции','flap'],
 '13':['M905','Распределение воздуха','flap'],
 '20':['Группа питания','Четыре привода и B32','shared'],
 '21':['Y40','Электромагнитная муфта','clutch'],
} as const;
type Bank=keyof typeof families;
const prefix='actros-hvac-dtc-';
export type ActrosHvacDtcSketchKey=`${typeof prefix}${Bank}f0e${'2'|'3'|'4'}`;
const motor=(bank:string)=>['10','11','13'].includes(bank);
export function isActrosHvacDtcSketch(x:unknown):x is ActrosHvacDtcSketchKey{
 if(typeof x!=='string'||!x.startsWith(prefix))return false;
 const code=x.slice(prefix.length),bank=code.slice(0,2);
 return Object.hasOwn(families,bank)&&(motor(bank)?/^\d{2}f0e[23]$/:/^\d{2}f0e[34]$/).test(code);
}
export function ActrosHvacDtcSketch({kind}:{kind:ActrosHvacDtcSketchKey}){
 const code=kind.slice(prefix.length),bank=code.slice(0,2) as Bank;
 const [node,label,view]=families[bank];
 const event=motor(bank)?code.endsWith('2')?'Обрыв или КЗ на массу':'КЗ на плюс':
   code.endsWith('3')?'КЗ на массу':bank==='20'?'КЗ на плюс':'Обрыв или КЗ на плюс';
 const accent='#ffd278',pale='#edf7ff',ink='#aac9df',muted='#7195ab',dark='#172b3b',metal='#263f53';
 const tag=(x:number,y:number,text:string,color=pale,size=18)=><text x={x} y={y} fontSize={size} textAnchor="middle" fill={color} stroke="none">{text}</text>;
 const edge=(x:number,y:number,a:number,b:number,on=true)=><path d={`M${x} ${y}H${Math.round((x+a)/2)}V${b}H${a}`} stroke={on?accent:muted} strokeWidth={on?3.5:2} strokeDasharray={on?undefined:'6 5'} fill="none"/>;
 const selected=bank==='03'?119:178;
 return <svg viewBox="0 0 640 330" role="img" aria-label={'Actros BM963 · HVAC '+code.toUpperCase()} data-actros-hvac-dtc={kind}>
  <rect x="3" y="3" width="634" height="324" rx="14" fill={dark}/>
  <g fontFamily="system-ui,sans-serif">
   {tag(320,35,'A12b HVAC · '+code.toUpperCase(),pale,26)}
   <g stroke={ink} strokeWidth="2.4" fill="none" strokeLinejoin="round">
    <rect x="40" y="109" width="142" height="91" rx="10" fill={metal}/>
    <circle cx="76" cy="145" r="13"/><circle cx="149" cy="145" r="13"/>
    <path d="M101 142h23m-23 13h23"/>
    {tag(112,184,'A12b HVAC')}
    {view==='sensors'&&<>
     {edge(182,153,410,153)}
     {bank==='01'&&<><rect x="401" y="112" width="174" height="83" rx="9" fill={metal}/>
      <path d="M424 165h55m-50 13h50"/><circle cx="529" cy="152" r="17"/><path d="M529 138v28m-12-15 24 2"/></>}
     {bank==='02'&&<><path d="M403 119h99l72 53v25l-91-35h-80z" fill={metal}/><path d="M462 112v40h-21" stroke={accent}/>
      <path d="M524 153l27 16m-24-3 15 8"/></>}
     {bank==='05'&&<><path d="M403 120q76-32 157 12l18 37H403z" fill={metal}/><path d="M428 136h110m-104 11h114"/>
      <path d="M479 167v19h19v-19" stroke={accent}/></>}
     {tag(486,220,node,accent,20)}
    </>}
    {view==='sun'&&<>
     {edge(182,145,392,119,selected===119)}{edge(182,167,392,178,selected===178)}
     <rect x="392" y="90" width="187" height="125" rx="12" fill={metal}/>
     <path d="M410 149h149" stroke={muted}/>
     <circle cx="416" cy="119" r="9" fill={selected===119?accent:muted}/>
     <circle cx="416" cy="178" r="9" fill={selected===178?accent:muted}/>
     {tag(500,125,'Левый канал',selected===119?accent:pale)}
     {tag(500,184,'Правый канал',selected===178?accent:pale)}
     {tag(487,242,'Один корпус B931')}
    </>}
    {view==='flap'&&<>
     {edge(182,155,411,151)}
     <path d="M395 182v-65h153l35 33-35 47H395z" fill={metal}/>
     <circle cx="477" cy="155" r="12" fill={dark} stroke={accent}/><path d="M450 186l54-60" stroke={accent} strokeWidth="5"/>
     <path d="M520 154h36m-8-7 9 7-9 7"/>
     {tag(487,224,node,accent,20)}
    </>}
    {view==='shared'&&<>
     {edge(182,154,319,154)}<path d="M319 84v139" stroke={accent} strokeWidth="3.5"/>
     {['M900','M901','M902','M905','B32'].map((name,i)=>{const y=84+i*35;return <g key={name}>
       {edge(319,y,384,y)}<rect x="384" y={y-13} width="175" height="26" rx="5" fill={metal}/>
       {tag(471,y+6,name,accent)}
     </g>;})}
     {tag(215,230,'Общий выход',accent)}
    </>}
    {view==='clutch'&&<>
     {edge(182,155,414,155)}
     <path d="M451 108h103l31 30v45l-31 16H451z" fill={metal}/>
     <circle cx="436" cy="153" r="36" fill={dark}/><circle cx="436" cy="153" r="24" stroke={accent}/>
     <path d="M427 146l18 15m-18 0 18-15" stroke={accent}/>
     {tag(510,222,'Y40 на компрессоре',accent)}
    </>}
   </g>
   {tag(320,261,label,pale,22)}
   {tag(320,292,event,accent,24)}
   {tag(320,316,'Функционально · не место повреждения',ink,15)}
  </g>
 </svg>;
}
