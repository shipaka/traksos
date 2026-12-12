// Editorial map of existing records. No catalog write, inferred fitment or live vehicle operation.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepareEditorialPacket} from '../domain/sharedDtcEditorial.ts';

const packet='scania-opticruise-1995-cards.json';
const source='scania-workshop-r1-20261206.json';
const root=new URL('../../data/dtc-editorial/',import.meta.url);
const illustration='scania-opticruise-feedback-phases.svg';
const variant='SCANIA 05:05-02 ISSUE 1 EN, 1995';
const ecu='SCANIA_OPTICRUISE_1995';
const series=(a:number,b:number)=>Array.from({length:b-a+1},(_,i)=>a+i);
const groups=[
  ['controller','Контроллер и питание','Controller and supply',[3,4,5,7,75]],
  ['driver-inputs','Входы водителя и селектор','Driver inputs and selector',[19,22,23,24,26,27,85]],
  ['speed-gear','Скорость и проверка ступени','Speed and gear verification',[28,31,34,86,87]],
  ['initial-feedback','Не получено первое подтверждение','Initial feedback not received',[...series(36,44),...series(53,56)]],
  ['missing-feedback','Утрачено полученное подтверждение','Previously received feedback lost',[...series(45,49),...series(57,60)]],
  ['conflicting-feedback','Противоречивое подтверждение','Conflicting feedback',[52]],
  ['unexpected-output','Напряжение на выходе без команды','Unexpected output voltage',series(61,64)],
  ['output-current','Контроль тока на выходе','Output current monitoring',series(65,73)],
  ['edc-control','Управление двигателем и данные EDC','Engine control and EDC data',[14,15,...series(76,80)]],
  ['network','Связь, EDC и ABS','Communication, EDC and ABS',[81,82,83,84]],
] as const;
const assetGroups=new Set(['initial-feedback','missing-feedback','conflicting-feedback','unexpected-output','output-current']);

function svgRef(text:string|null){
  if(text===null)return null;
  const r=text.match(/^(scania-opticruise-feedback-phases\.svg):\s+(\S.*)$/u);
  if(!r)throw Error('Unexpected editorial illustration reference');
  return {file:r[1],caption:r[2]};
}
export async function collectScaniaOpticruiseNavigation(rootUrl=root,sourceUrl=new URL('../../data/dtc-candidates/',import.meta.url)){
  const [raw,origin,svg]=await Promise.all([
    readFile(new URL(packet,rootUrl),'utf8'),
    readFile(new URL(source,sourceUrl),'utf8'),
    readFile(new URL('illustrations/'+illustration,rootUrl)),
  ]);
  if(!/<svg\b/i.test(svg.toString('utf8',0,512)))throw Error('Expected local functional SVG');
  const prepared=prepareEditorialPacket(JSON.parse(raw),new Map([[source,origin]]));
  const index=new Map(prepared.map(row=>{
    const [protocol,make,scopedEcu,code]=JSON.parse(row.canonicalId) as [string,string,string,string];
    if(protocol!=='OEM'||make!=='SCANIA'||scopedEcu!==JSON.stringify([ecu,variant])||!/^E\d{3}$/.test(code))
      throw Error('Unexpected protocol, scope or code in editorial packet');
    return [code,row] as const;
  }));
  const counts={linked:0,unillustrated:0,locationMissing:0,measurementsMissing:0,wiringMissing:0};
  const used=new Set<string>();
  const nodes=groups.map(([id,ru,en,numbers])=>({
    id,label:{ru,en},codes:numbers.map(n=>{
      const code='E'+String(n).padStart(3,'0');
      const row=index.get(code);
      if(!row||used.has(code))throw Error('Missing or multiply assigned code '+code);
      used.add(code);
      const {editorial,titleRu,titleEn}=row.reviewDraft;
      const ruRef=svgRef(editorial.ru.illustrations),enRef=svgRef(editorial.en.illustrations);
      if(ruRef?.file!==enRef?.file||!!ruRef!==assetGroups.has(id))throw Error('Illustration and node disagree for '+code);
      const missing={
        location:!editorial.ru.location||!editorial.en.location,
        measurements:!editorial.ru.measurements||!editorial.en.measurements,
        wiring:!editorial.ru.wiring||!editorial.en.wiring,
      };
      if(ruRef&&enRef)counts.linked++;else counts.unillustrated++;
      if(missing.location)counts.locationMissing++;
      if(missing.measurements)counts.measurementsMissing++;
      if(missing.wiring)counts.wiringMissing++;
      return {code,canonicalId:row.canonicalId,candidateId:row.candidateId,title:{ru:titleRu,en:titleEn},
        source:{package:row.sourcePackage,url:row.sourceUrl,locator:row.sourceLocator},missing,
        illustration:ruRef&&enRef?{file:ruRef.file,caption:{ru:ruRef.caption,en:enRef.caption}}:null};
    }),
  }));
  if(index.size!==used.size||prepared.length!==used.size)throw Error('Unassigned editorial code');
  return {schema:1,scope:'editorial-only',publicationReady:false,rights:'manual-review-required',
    hierarchy:{make:'SCANIA',vehicleModel:null,vehicleYear:null,system:'Opticruise',ecu,variant,documentEditionYear:1995,materialType:'oem-code-reference'},
    records:used.size,counts,illustration:{file:illustration,sha256:createHash('sha256').update(svg).digest('hex'),
      purpose:'functional-feedback-states-not-wiring'},nodes};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  collectScaniaOpticruiseNavigation().then(data=>console.log(JSON.stringify(data,null,2)))
    .catch(e=>{console.error(e);process.exitCode=1;});
}
