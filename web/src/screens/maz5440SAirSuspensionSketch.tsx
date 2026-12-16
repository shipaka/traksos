const targets={remote:'cab',fault:'dash',travel:'dash',enable:'pendant','enabled-lamp':'pendant',up:'pendant',down:'pendant',stop:'pendant',transport:'pendant',m1:'pendant',m2:'pendant'} as const;
type Key=keyof typeof targets;
const prefix='maz-5440-s-air-suspension-';
export type Maz5440SAirSuspensionSketchKey=`maz-5440-s-air-suspension-${Key}`;
export function isMaz5440SAirSuspensionSketch(x:unknown):x is Maz5440SAirSuspensionSketchKey{return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(targets,x.slice(prefix.length))}
const titles={cab:'Пульт в кабине',dash:'Индикаторы пневмоподвески',pendant:'Штатный пульт высоты'};
const mantle='#122336',metal='#263c51',line='#7598b6',light='#eaf4ff',gold='#ffd276';
function Truck({x,y,color}:{x:number;y:number;color:string}){
 return <g transform={`translate(${x} ${y})`} stroke={color} fill="none" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
  <path d="M-25 8V-10h17l8 9v9m-28 0h60M4 3h25v-12m-5-5v-17m-5 5 5-5 5 5"/>
  <circle cx="-16" cy="12" r="6" fill={mantle}/><circle cx="18" cy="12" r="6" fill={mantle}/>
 </g>;
}
const keys=[
 ['up',194,136,'↑','Подъём'],['m1',292,136,'M1','Память 1'],['down',194,210,'↓','Опускание'],
 ['m2',292,210,'M2','Память 2'],['enable',390,210,'⏻','Включение'],['enabled-lamp',484,210,'●','Активность'],
 ['stop',194,283,'STOP','Стоп'],['transport',292,283,'⌁','Транспорт'],
] as const;
export function Maz5440SAirSuspensionSketch({kind}:{kind:Maz5440SAirSuspensionSketchKey}){
 const key=kind.slice(prefix.length) as Key,group=targets[key];
 const h=group==='pendant'?410:380;
 const active="#684d22";
 return <svg viewBox={`0 0 640 ${h}`} role="img" aria-label={titles[group]} data-maz-s-air-suspension={kind}>
  <rect x="2" y="2" width="636" height={h-4} rx="18" fill={mantle}/>
  <text x="24" y="37" fill={light} fontSize="24" fontWeight="700">{titles[group]}</text>
  <text x="612" y="32" fill={gold} fontSize="13" textAnchor="end">TRAKSOS</text>
  <text x="24" y="65" fill={gold} fontSize="16">МАЗ-5440С5/С9 · только исполнение с ECAS</text>
  {group==='pendant'?<>
    <path d="M340 92c-6-21 6-20 27-23" fill="none" stroke={line} strokeWidth="5"/>
    <rect x="134" y="94" width="418" height="249" rx="26" fill={metal} stroke={line} strokeWidth="3"/>
    <path d="M438 97v241" stroke={line} fill="none" strokeWidth="2"/>
    <circle cx="390" cy="136" r="19" fill={mantle} stroke={line}/>
    <circle cx="390" cy="283" r="19" fill={mantle} stroke={line}/>
    <circle cx="484" cy="136" r="11" fill={mantle} stroke={line}/>
    <circle cx="484" cy="283" r="11" fill={mantle} stroke={line}/>
    {keys.map(([id,x,y,symbol,label])=>{
       const yes=id===key,stroke=yes?gold:line;
       return <g key={id} data-selected={yes||undefined} data-tech-zoom-target={yes||undefined}>
       {yes&&<rect x={x-43} y={y-29} width="86" height="62" rx="10" fill={active} stroke={gold} strokeWidth="2"/>}
       {id==='enabled-lamp'?<circle cx={x} cy={y-5} r="12" fill={gold} stroke={stroke} strokeWidth="2"/>:
        <circle cx={x} cy={y-5} r="18" fill={id==='stop'?'#9c3438':id==='transport'?'#185750':mantle} stroke={stroke} strokeWidth="2"/>}
       {id!=='enabled-lamp'&&<text x={x} y={y} textAnchor="middle" fill={light} fontSize={id==='stop'?11:16} fontWeight="700">{symbol}</text>}
       <text x={x} y={y+23} textAnchor="middle" fill={yes?gold:light} fontSize="13" data-ecas-zoom-label="true">{label}</text>
       </g>;
    })}
    <text x="24" y="390" fill={light} fontSize="15">Пульт 090100300 · положение кнопок, не контакты</text>
  </>:group==='dash'?<>
    <path d="M83 100h474l24 35v176H59V135z" fill={metal} stroke={line} strokeWidth="3"/>
    <rect x="117" y="117" width="406" height="172" rx="18" fill={mantle} stroke={line}/>
    {([['fault',162,'Неисправность','#ff8276'],['travel',233,'Транспортный уровень',gold]] as const).map(([id,y,label,color])=>{
        const yes=id===key;
        return <g key={id} data-selected={yes||undefined} data-tech-zoom-target={yes||undefined}>
          {yes&&<rect x="266" y={y-34} width="108" height="66" rx="10" fill={active} stroke={gold} strokeWidth="2"/>}
          <Truck x={320} y={y} color={color}/>
          <text x="380" y={y+8} fill={light} fontSize="13" data-ecas-zoom-label="true">{label}</text>
        </g>;
    })}
    <text x="24" y="357" fill={light} fontSize="15">Образец 090100100 · два разных сигнала щитка</text>
  </>:<>
    <path d="M86 102H552V289H86Z M111 260h419" fill={metal} stroke={line} strokeWidth="3"/>
    <path d="M355 125h98l22 28v111h-39l-15-51h-66z" fill={mantle} stroke={line} strokeWidth="4"/>
    <path d="M438 260h83v22H302v-22h77" fill={mantle} stroke={line} strokeWidth="4"/>
    <path d="M246 141q-39 16-23 47l22 31" fill="none" stroke={line} strokeWidth="4"/>
    <g data-tech-zoom-target="true" data-selected="true">
    <rect x="199" y="189" width="115" height="84" rx="11" fill={active} stroke={gold} strokeWidth="2"/>
    <rect x="233" y="202" width="44" height="56" rx="7" fill={mantle} stroke={gold} strokeWidth="2"/>
    <path d="M248 219h14m-14 9h14m-14 9h14" fill="none" stroke={gold} strokeWidth="3"/>
    <text x="256" y="311" textAnchor="middle" fill={light} fontSize="15" data-ecas-zoom-label="true">Пульт у кресла</text>
    </g>
    <text x="418" y="305" fill={light} fontSize="15">Кресло водителя</text>
    <text x="24" y="357" fill={light} fontSize="15">Пример 090100200 · держатель и сторону сверяйте</text>
  </>}
 </svg>;
}
