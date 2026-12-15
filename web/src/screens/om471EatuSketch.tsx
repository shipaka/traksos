const positions={"b38":["Отбор давления за DPF","Сторона выхода сажевого фильтра"],"b67":["До окислительного катализатора","Вход потока в DOC"],"b68":["За верхним DOC","Верхняя ветвь DOC"],"b69":["За нижним DOC","Нижняя ветвь DOC"],"b70":["За сажевым фильтром","Выход газов из DPF"],"b73":["После SCR","После блока SCR"],"b74":["В баке реагента","Бак AdBlue"],"y627":["Задняя сторона двигателя","Клапан подачи ОЖ"],"r6":["На линии возврата реагента","Возвратная линия"],"r7":["На линии всасывания реагента","Всасывающая линия"],"r8":["На напорной линии реагента","Напорная линия"]} as const;
type Code=keyof typeof positions;
export type EatuSketch=`om471-eatu-${Code}`;
export function isEatuSketch(x:unknown):x is EatuSketch{
 return typeof x==='string'&&x.startsWith('om471-eatu-')&&Object.prototype.hasOwnProperty.call(positions,x.slice(11));
}
export function Om471EatuSketch({kind}:{kind:EatuSketch}){
 const c=kind.slice(11) as Code,[title,zone]=positions[c];
 const wet=['b74','y627','r6','r7','r8'].includes(c);
 const point:Record<Code,[number,number]>={b67:[61,185],b68:[211,144],b69:[211,226],b38:[369,208],b70:[369,162],b73:[558,185],b74:[100,224],y627:[179,109],r6:[383,275],r7:[196,212],r8:[410,212]};
 const [x,y]=point[c];
 return <svg viewBox="0 0 640 410" style={{display:'block',width:'100%',maxWidth:640,height:'auto'}} role="img" aria-label={'Actros M5Z · '+c.toUpperCase()+' · '+zone}>
 <title>{c.toUpperCase()} · {title}</title>
 <desc>Ориентир в системе M5Z. Не расположение гнезда, не распиновка и не монтажная трасса.</desc>
 <rect x="1" y="1" width="638" height="408" rx="19" fill="#112239" stroke="#375371" strokeWidth="2"/>
 <g fontFamily="sans-serif" fill="#f3f8ff">
 <text x="26" y="43" fontSize="30" fontWeight="700">{c.toUpperCase()} · {zone}</text>
 <text x="26" y="76" fontSize="23" fill="#b9c9dd">Actros BM963 · OM471.9 M5Z</text>
 {wet?<g stroke="#91bece" strokeWidth="3" fill="#20354b">
  <rect x="26" y="177" width="132" height="90" rx="15"/><rect x="247" y="177" width="116" height="69" rx="12"/><rect x="471" y="174" width="142" height="74" rx="15"/>
  <path d="M158 212H247M363 212H471M536 248v27H100v-8M179 136v34H100v7" fill="none" stroke="#7abac8" strokeWidth="4"/>
  <rect x="110" y="93" width="138" height="44" rx="10"/>
  <g stroke="none" fill="#f3f8ff" fontSize="19">
   <text x="40" y="204">Бак AdBlue</text><text x="261" y="201">Насос</text><text x="482" y="201">Дозатор</text><text x="482" y="225">на EATU</text>
   <text x="119" y="121">Зад двигателя</text><text x="392" y="301" fill="#b9c9dd">Возврат</text>
  </g>
 </g>:<g stroke="#8abccc" strokeWidth="3" fill="#243f52">
  <path d="M28 185H102l42-41h190l35 41 35-41h130l24 41h54 M102 185l42 41h190l35-41 35 41h130l24-41" fill="none" strokeWidth="5"/>
  <path d="M369 185v-22m0 22v23" strokeWidth="2"/>
  {[144,226,412].map((n,i)=><g key={n}>{[124,206].map(m=><rect key={m} x={n} y={m} width={i===2?118:74} height="39" rx="8"/>)}</g>)}
  <g stroke="none" fill="#f3f8ff" textAnchor="middle" fontSize="20">
   <text x="181" y="150">DOC</text><text x="181" y="232">DOC</text><text x="264" y="150">DPF</text><text x="264" y="232">DPF</text>
   <text x="470" y="150">SCR</text><text x="470" y="232">SCR</text>
  </g>
  <text x="37" y="262" fill="#b9c9dd" stroke="none" fontSize="20">Вход выхлопа</text>
  <text x="466" y="262" fill="#b9c9dd" stroke="none" fontSize="20">Выпуск →</text>
 </g>}
 <circle cx={x} cy={y} r="15" fill="#b98c43" stroke="#ffd574" strokeWidth="3"/>
 <circle cx={x} cy={y} r="4" fill="#fff1ba"/>
 <path d={`M${x} ${y+16}V322H32`} fill="none" stroke="#ffcd69" strokeWidth="2"/>
 <text x="26" y="354" fontWeight="700" fontSize="22" fill="#ffe397">{title}</text>
 <text x="26" y="385" fontSize="18" fill="#b9c9dd">TRAKSOS · Ориентир, не монтажная схема</text>
 </g></svg>;
}
