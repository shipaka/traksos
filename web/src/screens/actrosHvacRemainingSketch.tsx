const banks={
 '22':['M20','Насос остаточного тепла','КЗ на массу','Обрыв или КЗ на плюс'],
 '23':['M13','Сигнал вентилятора','Обрыв или КЗ на массу','КЗ на плюс'],
 '24':['B33 / B928','Питание: один из вариантов','КЗ на массу','КЗ на плюс'],
 '25':['Y49','Провод клапана отопителя','Обрыв или КЗ на массу','КЗ на плюс'],
 '30':['Клемма 30','Питание климатического блока','Перенапряжение','Пониженное напряжение'],
 '31':['B928','Оценка датчика или линии','Блок сообщает о неисправности B928','Обрыв или КЗ на плюс'],
} as const;
type Bank=keyof typeof banks;
const prefix='actros-hvac-remaining-';
export type ActrosHvacRemainingSketchKey=`${typeof prefix}${Bank}f0e${'2'|'3'|'4'}`;
export function isActrosHvacRemainingSketch(x:unknown):x is ActrosHvacRemainingSketchKey{
 if(typeof x!=='string'||!x.startsWith(prefix))return false;
 const code=x.slice(prefix.length),bank=code.slice(0,2);
 return Object.hasOwn(banks,bank)&&(bank==='31'?/^31f0e[24]$/:/^\d{2}f0e[34]$/).test(code);
}
export function ActrosHvacRemainingSketch({kind}:{kind:ActrosHvacRemainingSketchKey}){
 const code=kind.slice(prefix.length),bank=code.slice(0,2) as Bank;
 const [node,label,first,second]=banks[bank],event=code.endsWith('4')?second:first;
 const accent='#ffd278',pale='#edf7ff',ink='#aac9df',muted='#7195ab',dark='#172b3b',metal='#263f53';
 const tag=(x:number,y:number,text:string,color=pale,size=18)=><text x={x} y={y} fontSize={size} textAnchor="middle" fill={color} stroke="none">{text}</text>;
 const edge=(x:number,y:number,a:number,b:number,on=true)=><path d={`M${x} ${y}H${Math.round((x+a)/2)}V${b}H${a}`} stroke={on?accent:muted} strokeWidth={on?3.5:2} strokeDasharray={on?undefined:'6 5'} fill="none"/>;
 const ecu=(x:number)=><g><rect x={x} y="107" width="146" height="93" rx="10" fill={metal}/>
  <circle cx={x+35} cy="144" r="13"/><circle cx={x+112} cy="144" r="13"/><path d={`M${x+62} 142h24m-24 13h24`}/>
  {tag(x+74,184,'A12b HVAC')}</g>;
 return <svg viewBox="0 0 640 330" role="img" aria-label={'Actros BM963 · HVAC '+code.toUpperCase()} data-actros-hvac-remaining={kind}>
  <rect x="3" y="3" width="634" height="324" rx="14" fill={dark}/>
  <g fontFamily="system-ui,sans-serif">
   {tag(320,35,'A12b HVAC · '+code.toUpperCase(),pale,26)}
   <g stroke={ink} strokeWidth="2.4" fill="none" strokeLinejoin="round">
    {bank==='30'?<>
     <rect x="53" y="125" width="144" height="67" rx="8" fill={metal}/><path d="M75 143v16m-8-8h16m83 0h17"/>
     {tag(125,179,'Клемма 30')}
     {edge(197,156,431,156)}{ecu(431)}
     {tag(314,225,'Без порога и номера предохранителя',pale,16)}
    </>:<>
     {ecu(42)}
     {bank==='24'?<>
      {edge(188,151,391,113)}{edge(188,151,391,191)}
      <rect x="391" y="87" width="194" height="51" rx="8" fill={metal}/>
      <rect x="391" y="165" width="194" height="51" rx="8" fill={metal}/>
      {tag(489,120,'B33 · давление')}{tag(489,197,'B928 · качество воздуха')}
      {tag(294,221,'По коду не выбрать датчик',accent,18)}
     </>:<>
      {edge(188,151,409,151,bank!=='31'||code.endsWith('4'))}
      {bank==='22'&&<><circle cx="461" cy="151" r="37" fill={metal}/><path d="M450 131l26 20-26 20zM409 151h17m72 0h51"/>
        <path d="M524 141l13 10-13 9"/></>}
      {bank==='23'&&<><path d="M419 192v-69l45-29h87v98z" fill={metal}/><circle cx="479" cy="151" r="34" fill={dark}/>
        <circle cx="479" cy="151" r="6"/><path d="M477 144q-19-24 0-23q10 3 6 22m1 14q28-1 16 15q-6 7-20-10m-9-5q-11 24-19 6q-8-10 14-13" fill="#52778d"/></>}
      {bank==='25'&&<><rect x="447" y="119" width="61" height="58" rx="6" fill={metal}/>
        <path d="M417 166h29m62 0h38m-88-23 23 22 17-22m-21-26v-14" stroke={accent}/></>}
      {bank==='31'&&<><path d="M405 107h170v88H405z" fill={metal}/>
        <path d="M425 125h130m-130 19h130m-130 22h130" stroke={muted}/>
        <rect x="463" y="117" width="41" height="47" rx="5" fill={dark}/>
        <path d="M475 151h17m-13-24v12m7-12v12" stroke={accent}/></>}
      {tag(491,225,node,accent,20)}
     </>}
    </>}
   </g>
   {tag(320,261,label,pale,22)}
   {tag(320,292,event,accent,23)}
   {tag(320,316,'Функционально · не место повреждения',ink,15)}
  </g>
 </svg>;
}
