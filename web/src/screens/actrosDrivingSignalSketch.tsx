const entries={"a35":["cab","A35"],"wheel":["wheel","Датчик колеса"],"display":["panel","Экран A1"],"p1":["roof","P1"],"b18":["gear","B18"],"digital":["digital","Цифровой P1"],"modular":["modular","Модульный P1"],"j1z":["j1z","J1Z"],"w3":["ant","W3"],"w6":["ant","W6"],"w7":["ant","W7"],"w8":["ant","W8"],"w9":["ant","W9"]} as const;
type Key=keyof typeof entries;
export type ActrosDrivingSignalSketchKey=`actros-driving-signal-${Key}`;
const prefix='actros-driving-signal-';
export function isActrosDrivingSignalSketch(x:unknown):x is ActrosDrivingSignalSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(entries,x.slice(prefix.length));
}
export function isActrosDrivingSignalFunctional(x:unknown){
 return isActrosDrivingSignalSketch(x)&&['digital','modular','j1z'].includes(entries[x.slice(prefix.length) as Key][0]);
}
export function ActrosDrivingSignalSketch({kind}:{kind:ActrosDrivingSignalSketchKey}){
 const key=kind.slice(prefix.length) as Key,[art,mark]=entries[key];
 const color='#fbd083',line='#a2bed4';
 const name={cab:'Электроотсек кабины',wheel:'Датчик на вентиле колеса',panel:'Индикация шин на приборке',roof:'Потолочная панель кабины',gear:'Задняя крышка коробки 715',ant:'Рама у нужной оси',digital:'Скорость и путь · цифровой P1',modular:'Скорость и путь · модульный P1',j1z:'Скорость и путь · заводской J1Z'}[art as string];
 const ant=art==='ant',speed=!isActrosDrivingSignalFunctional(kind)?false:true;
 const ay=key==='w3'?120:['w6','w7'].includes(key)?185:234;
 const ax=['w6','w8'].includes(key)?198:key==='w3'?320:443;
 const fx=art==='cab'?427:art==='wheel'?417:art==='panel'?320:art==='roof'?320:387;
 const fy=art==='cab'?183:art==='wheel'?207:art==='panel'?178:art==='roof'?123:143;
 const markAt=(x:number,y:number)=><g><circle cx={x} cy={y} r="14" fill="#694923" stroke={color} strokeWidth="4"/><circle cx={x} cy={y} r="4" fill="#ffe4ae"/></g>;
 const box=(x:number,y:number,title:string,sub:string,w=135)=><g>
  <rect x={x} y={y} width={w} height="65" rx="9" fill="#274960" stroke={line} strokeWidth="2"/>
  <text x={x+w/2} y={y+27} fontSize="22" fontWeight="700">{title}</text><text x={x+w/2} y={y+49} fontSize="15">{sub}</text>
 </g>;
 const edge=(x:number,to:number,y:number,label:string)=><g>
  <path d={`M${x} ${y}h${to-x-3}m-9 -6 9 6-9 6`} stroke={line} strokeWidth="3" fill="none"/>
  <text x={(x+to)/2} y={y-10} fontSize="14" fill={color}>{label}</text>
 </g>;
 return <svg viewBox="0 0 640 339" role="img" aria-label={mark+' · '+name} data-actros-driving-signal-sketch={kind}>
  <rect x="1" y="1" width="638" height="337" rx="15" fill="#102337" stroke="#7193ac"/>
  <g fontFamily="system-ui,sans-serif" fill="#edf6fe" textAnchor="middle">
   <text x="320" y="36" fontSize="25" fontWeight="700">{name}</text>
   {ant?<>
    <path d="M197 96v162m245-162v162" stroke="#6b92af" strokeWidth="11" strokeLinecap="round"/>
    {[120,185,234].map((y,i)=><g key={y} opacity={i===2&&ay!==234?.5:1}><path d={`M149 ${y}h342`} stroke={line} strokeWidth="5"/>
     <rect x="125" y={y-14} width="26" height="28" rx="6" fill="#31536b"/><rect x="490" y={y-14} width="26" height="28" rx="6" fill="#31536b"/></g>)}
    <path d="M87 130V90m-8 9 8-9 8 9" stroke={line} strokeWidth="2" fill="none"/><text x="87" y="156" fontSize="15">Перед</text>
    {markAt(ax,ay)}
    <text x="320" y="283" fontSize="16">Оси условны; фактическое число зависит от модели</text>
   </>:speed?<>
    {box(20,127,'B18','Датчик коробки')}
    {art==='j1z'?<>
      {edge(155,469,160,'Прямой сигнал в A1')}
      <text x="320" y="100" fontSize="17">Штатный вариант без P1</text>
    </>:<>
      {box(253,127,'P1',art==='digital'?'Цифровой':'Модульный')}
      {edge(155,253,160,'Сигнал B18')}{edge(388,469,160,art==='digital'?'CAN 3':'Прямая линия')}
    </>}
    {box(469,127,'A1','Панель')}
    <text x="320" y="251" fontSize="17">{art==='modular'?'C3/C4 относятся к выдаче другим системам':'Не взаимозаменять схемы разных исполнений'}</text>
   </>:<>
    {art==='cab'||art==='panel'||art==='roof'?<>
     <path d="M113 126q8-46 60-50h294q48 4 60 50v120H113z" fill="#24445b" stroke={line} strokeWidth="3"/>
     <path d="M135 152h370M136 238h368" stroke="#7ea2bd" strokeWidth="3"/>
     {art==='roof'?<rect x="250" y="104" width="140" height="42" rx="7" fill="#101f31" stroke={line} strokeWidth="2"/>:
      art==='panel'?<rect x="242" y="161" width="156" height="55" rx="11" fill="#101f31" stroke={line} strokeWidth="2"/>:
      <rect x="381" y="156" width="98" height="62" rx="9" fill="#10263b" stroke={line} strokeWidth="2"/>}
     <text x="320" y="272" fontSize="17">{art==='cab'?'Пассажирская сторона':art==='roof'?'Потолочная облицовка':'Меню давления шин S1Y'}</text>
    </>:art==='wheel'?<>
     <circle cx="318" cy="170" r="95" fill="#233e54" stroke={line} strokeWidth="4"/>
     <circle cx="318" cy="170" r="69" fill="#172d43" stroke={line} strokeWidth="4"/><circle cx="318" cy="170" r="29" fill="#426680"/>
     <path d="M399 193l33 24" stroke={line} strokeWidth="9" strokeLinecap="round"/>
     <text x="320" y="286" fontSize="17">Датчик соединён с клапаном на ободе</text>
    </>:<>
     <path d="M136 126h96l70-38h85l87 72v60l-65 31H205l-69-41z" fill="#27485e" stroke={line} strokeWidth="3"/>
     <path d="M357 95l64 63v74m-284-47h66" stroke="#7ca0bd" strokeWidth="5"/>
     <text x="320" y="283" fontSize="17">Верхняя зона задней крышки</text>
    </>}
    {markAt(fx,fy)}
   </>}
   <text x="320" y="309" fontSize="20" fontWeight="700" fill={color}>{mark}</text>
   <text x="320" y="329" fontSize="13">TrakSOS · условная карта, не распиновка</text>
  </g>
 </svg>;
}
