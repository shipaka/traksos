// Canonical fields from editorialDetails after the server removes provenance.
// Do not guess headings or values from unrelated legacy text.
const formats=[
 ['Применимость','Расшифровка','Расположение','Проверки','Измерения','Проводка','Иллюстрации'],
 ['Scope','Meaning','Location','Checks','Measurements','Wiring','Illustrations']
] as const;
const display=['Применимость к автомобилю','Что означает ошибка','Где находится узел','Что проверять и что делать','Контрольные значения','Проводка и контакты','Иллюстрации и схемы'];
export function techBaseRepairSections(detail:string){
 const lines=detail.split(/\r?\n/);
 if(lines.length!==display.length)return null;
 const format=formats.find(labels=>labels.every((label,i)=>lines[i].startsWith(label+': ')));
 if(!format)return null;
 const sections=lines.map((line,i)=>({label:display[i],value:line.slice(format[i].length+2).trim()}));
 return sections.every(s=>s.value)?sections:null;
}
