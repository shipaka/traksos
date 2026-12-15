const data={
 a14:['rear','A14 · блок IAC',253,108],
 a41b1:['reservoir','A41 b1 · температура смеси',396,150],
 a41m1:['reservoir','A41 m1 · насос смеси',397,195],
 a41y1:['reservoir','A41 y1 · клапан хладагента',396,150],
 b908:['rear','B908 · вход воздуха',251,178],
 b909:['rear','B909 · выход воздуха',388,101],
 m904:['rear','M904 · вентилятор под теплообменником',324,154],
 s941:['bunks','S941 · нижнее спальное место',459,195],
 s942:['bunks','S942 · верхнее спальное место',459,111],
 a901b2:['heater','A901 B2 · температура жидкости',310,117],
 a901b3:['heater','A901 B3 · защита от перегрева',310,117],
 a901m1:['blower','A901 M1 · воздух сгорания',321,150],
 a901m2:['heater','A901 M2 · внешний насос',463,175],
} as const;
type Key=keyof typeof data;
const prefix='actros-climate-aux-';
export type ActrosClimateAuxiliarySketchKey=`${typeof prefix}${Key}`;
export function isActrosClimateAuxiliarySketch(x:unknown):x is ActrosClimateAuxiliarySketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(data,x.slice(prefix.length));
}
export function ActrosClimateAuxiliarySketch({kind}:{kind:ActrosClimateAuxiliarySketchKey}){
 const key=kind.slice(prefix.length) as Key,[view,target,x,y]=data[key];
 const ink='#b3cee0',accent='#ffd278',pale='#edf7ff',muted='#7399af',metal='#263f53',dark='#172b3b';
 const captions={rear:'Задняя стенка кабины · воздуховод D6H',reservoir:'Задняя зона накопителя A41',
  bunks:'Спальные места · панели управления',heater:'Корпус жидкостного отопителя A901',blower:'Отношение M1 и A13 · два исполнения'};
 const label=(a:number,b:number,s:string)=> <text x={a} y={b} stroke="none" fill={pale} fontSize="18" textAnchor="middle">{s}</text>;
 const grid=(a:number,b:number,w:number,h:number)=><g><rect x={a} y={b} width={w} height={h} rx="6" fill={dark}/>
 {[1,2,3,4,5].map(i=><path key={i} d={`M${a+8} ${b+i*h/6}h${w-16}`} stroke={muted} strokeWidth="2"/>)}</g>;
 const fan=(x:number,y:number)=><g><circle cx={x} cy={y} r="23" fill={dark}/><circle cx={x} cy={y} r="5"/>
 <path d={`M${x} ${y-6}q-11-15 0-13q7 2 4 12m1 9q18-1 10 10q-4 5-13-7m-6-4q-7 16-12 4q-5-7 9-9`} fill="#52778d"/></g>;
 return <svg viewBox="0 0 640 330" role="img" aria-label={'Actros BM963 · '+target} data-actros-climate-aux={kind}>
  <rect x="3" y="3" width="634" height="324" rx="14" fill={dark}/>
  <g stroke={ink} strokeWidth="2.6" strokeLinejoin="round" fill="none">
   {view==='rear'&&<>
    <path d="M124 218V95q0-30 47-42l53-5h188l43 9q52 14 52 42v119z" fill={metal}/>
    <path d="M167 199V82h292v117z" fill="#314e61"/><path d="M227 186V94h180v90H227z" fill={dark}/>
    {grid(289,89,79,43)}{fan(324,155)}{grid(230,166,43,33)}{grid(382,87,49,32)}
    <rect x="238" y="99" width="31" height="18" rx="4" fill="#4a687d"/><path d="M250 166v21m139-95v17" stroke={muted}/>
    {label(157,243,'Забор воздуха')}{label(497,243,'Возврат в кабину')}
   </>}
   {view==='reservoir'&&<>
    <path d="M112 140V76h235l40 23v41z" fill={metal}/><path d="M143 88h163l42 37H143z" fill={dark}/>
    <path d="M124 146h386v47H124z" fill="#314e61"/><circle cx="448" cy="199" r="37" fill={dark}/>
    <rect x="274" y="119" width="99" height="78" rx="10" fill="#426177"/>
    <path d="M373 135h35m-35 29h32m-32 31h17"/>
    <circle cx="396" cy="194" r="11" fill={metal}/><rect x="380" y="158" width="23" height="14" rx="4" fill={metal}/>
    {label(312,238,'A41 · за кабиной')}
   </>}
   {view==='bunks'&&<>
    <path d="M144 224V75l29-24h312v173z" fill={metal}/>
    <path d="M174 109h268v31H174zM174 178h268v33H174z" fill="#466278"/>
    <path d="M179 106h75l23 13m-98 57h75l23 13" stroke={muted}/>
    <rect x="449" y="101" width="23" height="22" rx="5" fill="#748a9a"/>
    <rect x="449" y="185" width="23" height="22" rx="5" fill="#748a9a"/>
    {label(277,90,'Верхнее место')}{label(277,162,'Нижнее место')}
   </>}
   {view==='heater'&&<>
    <path d="M145 112h203l31 17h61v77h-61l-31 13H145z" fill={metal}/>
    <path d="M171 126h181v70H171z" fill="#426177"/><path d="M184 152h152v26H184z" fill={dark}/>
    <path d="M287 105v23m38-23v23m115 48h23" stroke={muted}/>
    <circle cx="462" cy="175" r="20" fill="#314e61"/>
    {label(254,241,'Теплообменник')}{label(464,221,'Внешний насос')}
   </>}
   {view==='blower'&&<>
    <rect x="111" y="83" width="196" height="142" rx="9" fill={metal}/>
    <rect x="350" y="83" width="174" height="142" rx="9" fill={metal}/>
    {fan(202,132)}{fan(400,165)}
    <rect x="165" y="164" width="76" height="35" rx="5" fill={dark}/>
    <rect x="430" y="148" width="76" height="35" rx="5" fill={dark}/>
    {label(203,187,'A13')}{label(468,172,'A13')}{label(204,107,'D6M')}{label(434,107,'D6N')}
    {label(320,249,'M1 выше A13 у D6M, рядом с A13 у D6N')}
   </>}
   {view==='blower'?<><circle cx="202" cy="132" r="25" stroke={accent} strokeWidth="3.5"/><circle cx="400" cy="165" r="25" stroke={accent} strokeWidth="3.5"/></>:
    <circle cx={x} cy={y} r="15" stroke={accent} strokeWidth="3.5"/>}
  </g>
  <g fontFamily="system-ui,sans-serif" textAnchor="middle">
   <text x="320" y="33" fill={pale} fontSize="22" fontWeight="700">{captions[view]}</text>
   <text x="320" y="279" fill={accent} fontSize="24" fontWeight="700">{target}</text>
   <text x="320" y="309" fill={ink} fontSize="17">TRAKSOS · ориентир, не монтажная схема</text>
  </g>
 </svg>;
}
