const map={"b1":["Задний тормозной контур","Выход 21"],"b2":["Передний тормозной контур","Выход 22"],"b3":["Управление прицепом","Выход 23"],"b6":["Питание КПП и сцепления","Выход 26"],"b7":["Запас воздуха подвески","Выход 27"],"y1":["Предварительное управление","Внутри EAPU"],"y2":["Регенерация осушителя","Внутри EAPU"],"y3":["Управление прицепом","Выход 23"],"y4":["Наполнение запаса подвески","Выход 27"],"r1":["Нагрев узла","Внутри EAPU"]} as const;
type Code=keyof typeof map;
export type HaldexSketch=`haldex-eapu-${Code}`;
export function isHaldexEapuSketch(x:unknown):x is HaldexSketch{
 return typeof x==='string'&&x.startsWith('haldex-eapu-')&&Object.prototype.hasOwnProperty.call(map,x.slice(12));
}
export function HaldexEapuSketch({kind}:{kind:HaldexSketch}){
 const c=kind.slice(12) as Code,[circuit,port]=map[c];
 const high=c==='b7'||c==='y4';
 return <svg viewBox="0 0 640 365" role="img" aria-label={'Haldex A18 '+c+' — функциональная карта'} style={{display:'block',width:'100%',maxWidth:640,height:'auto'}}>
  <title>Haldex A18 {c}: связь с контуром</title>
  <desc>Элемент внутри родительского узла EAPU. Не физическая трасса и не расположение контактов.</desc>
  <rect x="1" y="1" width="638" height="363" rx="22" fill="#112239" stroke="#375371" strokeWidth="2"/>
  <g fontFamily="sans-serif" fill="#f3f8ff">
   <text x="26" y="42" fontSize="29" fontWeight="700">A18 · Haldex EAPU</text>
   <text x="26" y="72" fontSize="23" fill="#c6dbe8">{high?'Только B1E high':'B1D mid / B1E high'}</text>
   <rect x="25" y="96" width="590" height="125" rx="17" fill="#18354b" stroke="#829eb0" strokeWidth="2" strokeDasharray="9 6"/>
   <text x="49" y="127" fontSize="23">Внутри узла подготовки воздуха</text>
   <rect x="53" y="147" width="144" height="52" rx="10" fill="#155164" stroke="#f6c95f" strokeWidth="3"/>
   <text x="75" y="182" fontSize="27" fontWeight="700">A18 {c}</text>
   <path d="M197 173h48q19 0 19 21v40" fill="none" stroke="#b8d5df" strokeWidth="3" strokeDasharray="6 6"/>
   <rect x="230" y="234" width="385" height="69" rx="12" fill="#233e56" stroke="#829eb0" strokeWidth="2"/>
   <text x="250" y="263" fontSize="23">{circuit}</text>
   <text x="250" y="289" fontSize="22" fill="#ffdf8a">{port}</text>
   <text x="26" y="330" fontSize="20">Связь, не проводка и не монтажная трасса.</text>
   <text x="26" y="354" fontSize="16" fill="#ffdf8a" fontWeight="700">TRAKSOS · ФУНКЦИОНАЛЬНАЯ КАРТА</text>
  </g>
 </svg>;
}
