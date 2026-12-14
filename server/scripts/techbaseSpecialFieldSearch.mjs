// Editorial-only search prototype; never import into public catalog/API or APK.
// FU6 is a material identifier, not a DTC. A year filter does not prove applicability.
// Run: node server/scripts/techbaseSpecialFieldSearch.mjs --self-test
import { pathToFileURL } from 'node:url';
const FIELD_CANDIDATES = [
  {
    "id": "goodeng-gs420-ls-202305-fu6",
    "category": "special-equipment",
    "subcategory": "hdd",
    "make": "Goodeng",
    "model": "GS420-LS",
    "year": 2023,
    "observedBuildMonth": "2023-05",
    "engine": "Cummins QSC8.3-C240-30",
    "status": "editorial-pending",
    "sourceIssue": 1696,
    "sourceDate": "2026-12-14",
    "scopeNote": "Наблюдения на одной установке, применимость к другим экземплярам не подтверждена.",
    "title": "FU6 15 А — питание кабины, маркировка L4",
    "aliases": [
      "Гуденг",
      "Goodeng",
      "GS420-LS",
      "GS420LS",
      "ГНБ",
      "FU6",
      "ФУ6",
      "15 А",
      "L4",
      "передний дворник",
      "задний дворник",
      "стеклоочиститель",
      "омыватель",
      "верхний плафон",
      "свет салона",
      "перегорает предохранитель",
      "короткое замыкание",
      "КЗ",
      "не запускается двигатель",
      "Cummins QSC8.3-C240-30"
    ],
    "cardPath": "docs/techbase-editorial/goodeng-gs420-ls-202305-fu6.md",
    "figurePath": "docs/techbase-editorial/goodeng-gs420-ls-202305-fu6.svg"
  }
];
function normalize(value){return String(value??"").normalize("NFKC").toLowerCase().replace(/ё/g,"е").replace(/[\s\p{P}\p{S}]+/gu,"");}
export function searchFieldCandidates({query="",category="special-equipment",make="",model="",year=null}={}){
 if(category!=="special-equipment" || typeof query!=="string" || query.length>200 || (year!==null && (!Number.isInteger(year)||year<1900||year>2100)))return [];
 const q=normalize(query); if(!q)return [];
 const mk=normalize(make),md=normalize(model);
 return FIELD_CANDIDATES.filter(r=>(!mk||[normalize(r.make),normalize("Гуденг")].includes(mk))&&(!md||normalize(r.model)===md)&&(year===null||r.year===year)&&[r.title,r.make,r.model,r.engine,...r.aliases].some(v=>normalize(v).includes(q))).map(r=>({...r,aliases:[...r.aliases]}));
}
function runSelfTest(){
 let passed=0;
 function check(condition,label){if(!condition)throw Error(label);passed++;}
 for(const q of FIELD_CANDIDATES[0].aliases)check(searchFieldCandidates({query:q}).length===1,"alias: "+q);
 for(const q of ["FU-6","gs420 ls","ФУ 6","Гуденг"])check(searchFieldCandidates({query:q}).length===1,"normalization: "+q);
 check(searchFieldCandidates({query:"FU6",make:"Гуденг",model:"GS420LS",year:2023}).length===1,"exact scope");
 for(const filters of [{make:"Other"},{model:"GS320-LS"},{year:2022},{year:2024},{category:"truck"},{category:"component"},{category:"trailer"},{year:"2023"},{year:NaN}])check(searchFieldCandidates({query:"FU6",...filters}).length===0,"scope exclusion: "+JSON.stringify(filters));
 for(const q of ["","   ","SPN 100 FMI 1","P0200","!".repeat(201)])check(searchFieldCandidates({query:q}).length===0,"reject unrelated query");
 const result=searchFieldCandidates({query:"L4"})[0];check(result.status==="editorial-pending","not approved");result.aliases.length=0;check(searchFieldCandidates({query:"омыватeль".replace("e","е")}).length===1,"copy not mutable");
 return passed;
}
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv.includes('--self-test')) console.log(`Passed ${runSelfTest()} editorial search checks`);
