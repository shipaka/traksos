const targets={f38:'power',f80:'power',a34b:'power',a168:'power',a170:'panel',xc144:'panel',b244:'cab',b240:'weather',xc149:'weather',b236:'weather',xc140:'weather'} as const;
type Key=keyof typeof targets;
export type VolvoFh4ClimateSketchKey=`volvo-fh4-climate-${Key}`;
const prefix='volvo-fh4-climate-';
export function isVolvoFh4ClimateSketch(value:unknown):value is VolvoFh4ClimateSketchKey{
 return typeof value==='string'&&value.startsWith(prefix)&&Object.hasOwn(targets,value.slice(prefix.length));
}
const titles={power:'Питание блоков климата',panel:'Панель A170 и LIN',cab:'Датчик кабины B244',weather:'Датчики солнца и запотевания'};
const bg='#122336',housing='#263c51',line='#7598b6',light='#eaf4ff',gold='#ffd276';
type Trace={label:string;left:string;via?:string;right:string;ids:readonly Key[];colour?:string};
const graphs:Record<'panel'|'cab'|'weather',{left:string;right:string;rows:readonly Trace[]}>={
 panel:{left:'Панель A170',right:'Блок A34B',rows:[
  {label:'Питание',left:'A170:1',via:'XC144:1',right:'X2:4',ids:['a170','xc144'],colour:'#e58878'},
  {label:'Общий провод',left:'A170:2',via:'XC144:2',right:'X2:6',ids:['a170','xc144']},
  {label:'LIN',left:'A170:3',via:'XC144:3',right:'X2:5',ids:['a170','xc144'],colour:'#80c9a8'},
 ]},
 cab:{left:'Датчик B244',right:'Блок A34B',rows:[
  {label:'Solar Load',left:'B244 A:4',right:'X2:7',ids:['b244']},
  {label:'Сигнал NTC',left:'B244 A:3',right:'X2:8',ids:['b244']},
  {label:'Опора NTC',left:'B244 A:2',right:'X2:9',ids:['b244']},
  {label:'Питание',left:'B244 A:1',right:'X2:10',ids:['b244'],colour:'#e58878'},
 ]},
 weather:{left:'Датчики B240 и B236',right:'Блок A34B',rows:[
  {label:'Левый канал B240',left:'B240:1',via:'XC149:1',right:'X2:14',ids:['b240','xc149']},
  {label:'Правый канал B240',left:'B240:2',via:'XC149:2',right:'X2:15',ids:['b240','xc149']},
  {label:'Общий B240',left:'B240:3',via:'XC149:3',right:'X2:16',ids:['b240','xc149']},
  {label:'Питание B236',left:'B236:1',via:'XC140:10',right:'X2:11',ids:['b236','xc140'],colour:'#e58878'},
  {label:'LIN B236',left:'B236:2',via:'XC140:11',right:'X2:12',ids:['b236','xc140'],colour:'#80c9a8'},
  {label:'Общий B236',left:'B236:3',via:'XC140:12',right:'X2:13',ids:['b236','xc140']},
 ]},
};
export function VolvoFh4ClimateSketch({kind}:{kind:VolvoFh4ClimateSketchKey}){
 const key=kind.slice(prefix.length) as Key,group=targets[key];
 const h=group==='weather'?498:group==='power'?354:374;
 return <svg viewBox={`0 0 640 ${h}`} role="img" aria-label={titles[group]} data-volvo-fh4-climate={kind}>
  <rect x="2" y="2" width="636" height={h-4} rx="18" fill={bg}/>
  <text x="24" y="35" fill={light} fontSize="24" fontWeight="700">{titles[group]}</text>
  <text x="618" y="29" textAnchor="end" fill={gold} fontSize="13">TRAKSOS</text>
  <text x="24" y="62" fill={gold} fontSize="16">Volvo FH (4) · HA T3086424 · {key.toUpperCase()}</text>
  {group==='power'?<>
    <rect x="20" y="82" width="170" height="230" rx="14" fill={housing} stroke={line}/>
    <text x="105" y="109" textAnchor="middle" fill={light} fontSize="18">Блок FRC</text>
    {([
      {y:164,f:'F38',ecu:'A34B',amps:'20 А',mid:'A01.CB2:20',port:'X1:2',ids:['f38','a34b']},
      {y:262,f:'F80',ecu:'A168',amps:'3 А',mid:'XC130:6 → XC103:1',port:'A:1',ids:['f80','a168']},
    ] as const).map(({y,f,ecu,amps,mid,port,ids})=>{
      const chosen=(ids as readonly Key[]).includes(key),colour=chosen?gold:line;
      return <g key={f} data-branch={f} data-selected={chosen||undefined}>
        <rect x={33} y={y-29} width="143" height="61" rx="9" fill={bg} stroke={colour} strokeWidth={chosen?3:1.5} data-tech-zoom-target={chosen||undefined}/>
        <path d={`M54 ${y-13}v26m-7-21h14v16H47z`} stroke={colour} fill="none" strokeWidth="2"/>
        <text x="77" y={y+6} fill={light} fontSize="17">{f} · {amps}</text>
        <path d={`M176 ${y}H490m-10-6 10 6-10 6`} stroke={colour} fill="none" strokeWidth="3"/>
        <text x="326" y={y-11} textAnchor="middle" fill={light} fontSize="15">{mid}</text>
        <rect x="490" y={y-28} width="126" height="57" rx="9" fill={housing} stroke={colour} strokeWidth="2"/>
        <text x="553" y={y-3} textAnchor="middle" fill={light} fontWeight="700" fontSize="17">{ecu}</text>
        <text x="553" y={y+19} textAnchor="middle" fill={light} fontSize="15">{port}</text>
      </g>;
    })}
    <text x="24" y="338" fill={light} fontSize="15">Питание раздельное · точные контакты и сети в параметрах</text>
  </>:<>
   {(()=>{
     const graph=graphs[group],span=graph.rows.length*57+25;
     return <>
      <rect x="20" y="90" width="132" height={span} rx="12" fill={housing} stroke={line}/>
      <rect x="488" y="90" width="132" height={span} rx="12" fill={housing} stroke={line}/>
      <text x="86" y="113" textAnchor="middle" fill={light} fontSize="13">{graph.left}</text>
      <text x="554" y="113" textAnchor="middle" fill={light} fontSize="14">{graph.right}</text>
      {graph.rows.map(({label,left,via,right,ids,colour},i)=>{
       const y=147+i*57,chosen=ids.includes(key),stroke=chosen?gold:colour??line;
       const first=chosen&&graph.rows.findIndex(row=>row.ids.includes(key))===i;
       return <g key={left} data-branch={left} data-selected={chosen||undefined}>
        {first&&<rect x="207" y={y-24} width="226" height="51" rx="9" fill="none" stroke={gold} data-tech-zoom-target="true"/>}
        <path d={`M140 ${y}H500`} stroke={stroke} fill="none" strokeWidth={chosen?3:2}/>
        <circle cx="140" cy={y} r="5" fill={stroke}/><circle cx="500" cy={y} r="5" fill={stroke}/>
        <text x="80" y={y+5} textAnchor="middle" fill={light} fontSize="16">{left}</text>
        <text x="552" y={y+5} textAnchor="middle" fill={light} fontSize="16">{right}</text>
        <rect x="217" y={y-11} width="206" height="22" rx="5" stroke={stroke} fill={bg}/>
        <text x="320" y={y+5} textAnchor="middle" fill={light} fontSize="13" data-trace-contacts={first||undefined}>
          {[left,via,right].filter(Boolean).join(' · ')}
        </text>
        <text x="320" y={y+24} textAnchor="middle" fill={light} fontSize="15">{label}</text>
       </g>;
      })}
     </>;
   })()}
   <text x="24" y={h-20} fill={light} fontSize="15">Электрическая связь, не расположение и не вид колодки</text>
  </>}
 </svg>;
}
