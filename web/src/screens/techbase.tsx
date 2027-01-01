import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { get,getSessionEpoch } from '../api.ts';
import { useMe } from '../ui.tsx';
import { TechMaterialFigure,validIllustratedMaterial,type IllustratedMaterial } from './techMaterialFigure.tsx';
import { TechBaseDtc } from './techBaseDtc.tsx';
import { techMaterialPath } from './techMaterialVersion.tsx';
import {catalogYearGroup,catalogModelMatches,materialSearchMatches,type TechScope,type MaterialDiagnosticKey} from './techBaseSearchPresentation20261209.ts';
import {readMaterialStructure,type TechMaterialStructure} from './techMaterialStructure20261215.ts';
import {hasExactTechMaterial,TechBaseNavigator,type TechReaderPosition} from './techBaseNavigator20261215.tsx';
import {useTechBaseRecent} from './techBaseRecent.ts';
import {relatedTruckComponents} from './techBaseRelatedComponents20261214.ts';
import {TechBaseFolderTree,type FolderReaderPosition} from './techBaseFolderTree.tsx';

type Audience = 'driver' | 'master';
type TechDoc = {
  id:string; title:string; audience:Audience; kind:'truck'|'trailer'|'component';
  vehicleMake:string|null; models:string[]; modelYearFrom?:number; modelYearTo?:number; componentMake:string|null;
  system:string; type:string; language:string; source:string; url?:string; catalogOnly?:true;
  access:'open'|'portal'; applicability:'brand'|'model'|'component'|'vin';
  warning:string; reviewedOn:string; illustratedMaterial?:IllustratedMaterial; illustratedRef?:{id:string;version:string};
  relatedTruckMakes?:readonly string[];
  catalogSearchAliases?:readonly string[];
  catalogLiteralCode?:string;
  catalogDesignation?:{block:'small'|'main';label:string;keys:readonly string[]};
  materialStructure?:TechMaterialStructure;
  materialDiagnosticKey?:MaterialDiagnosticKey;
};
type Payload = { audiences: Audience[]; documents: TechDoc[] };
// Explicit identity-search aliases only; generic catalog aliases may contain diagnostic code labels.
function familyIdentityAliases(d:TechDoc):readonly string[]{
  if(d.kind!=='truck'||d.audience!=='master'||d.applicability!=='model'||d.models.length!==1||d.catalogOnly||d.illustratedRef?.id!==d.id)return [];
  const s=readMaterialStructure(d.materialStructure,d.illustratedRef?.version);
  return s?.coverage.location==='unconfirmed'&&s.coverage.diagram==='functional'&&
    ['gaz-valdai-family-identity','dongfeng-family-identity','jac-family-identity','faw-family-identity'].includes(s.block.id)
    ? d.catalogSearchAliases??[]:[];
}
const exactIdentityAlias=(value:string)=>value.trim().toLowerCase().replace(/\s+/g,' ');
type GarageVehicle = { id:string; brand:string; model?:string|null; year?:number|null; plate?:string|null };
const KIND_LABELS = { all:'Все типы', truck:'Грузовики', trailer:'Прицепы', component:'Узлы и агрегаты' };
const TYPE_LABELS: Record<string,string> = { operation:'Эксплуатация',maintenance:'ТО',diagnostics:'Диагностика',wiring:'Схемы',parts:'Запчасти',service:'Ремонт' };
const normalize = (s:string) => s.toLowerCase().replace(/[^a-zа-яё0-9]+/gi,'');
const MAKE_ALIASES:Record<string,string> = {
  скания:'scania',сканиа:'scania',вольво:'volvo',мерседес:'mercedesbenz',
  мерседесбенц:'mercedesbenz',даф:'daf',ман:'man',рено:'renault',ренотракс:'renault',renaulttrucks:'renault',
  ивеко:'iveco',камаз:'kamaz',маз:'maz',ford:'fordtrucks',форд:'fordtrucks',фордтракс:'fordtrucks',фордтрак:'fordtrucks',
};
const makeKey=(s:string)=>MAKE_ALIASES[normalize(s)]||normalize(s);
const yearValue=(s:string)=>/^\d{4}$/.test(s)&&Number(s)>=1900&&Number(s)<=2100?Number(s):null;

type AudienceFilters={kind:keyof typeof KIND_LABELS;make:string;model:string;year:string};
type AudienceTransfer={session:string;from:Audience;to:Audience;filters:AudienceFilters;keyboard:boolean};
let audienceTransfer:AudienceTransfer|null=null;
type CatalogReturn={
  marker:string;session:string;audience:Audience;route:string;scopedKey:string|null;
  filters:AudienceFilters;system:string;documentType:string;query:string;position?:TechReaderPosition;listId?:string;folderPosition?:FolderReaderPosition;
  recentHref?:string;preferResults?:boolean;
};
// Only the opaque key goes into browser history; all typed filters stay in memory.
let catalogReturn:CatalogReturn|null=null;
let nextCatalogMarker=0;
if(typeof window!=='undefined'){
  window.addEventListener('traksos-auth-session-change',()=>{audienceTransfer=null;catalogReturn=null;});
  window.addEventListener('hashchange',()=>{
    if(!/^#\/techbase\/(driver|master)(?:[/?].*)?$/.test(location.hash))audienceTransfer=null;
  });
}
const transferableText=(value:string)=>value.replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,100);
export function TechBase({ audience, initialVehicleId = '' }: { audience:Audience; initialVehicleId?:string }) {
  const { me } = useMe();
  const isMaster = audience === 'master';
  const transferSession=JSON.stringify([me?.id,getSessionEpoch()]);
  const transfer=me?.id&&audienceTransfer?.session===transferSession&&
    (audienceTransfer.to===audience||audienceTransfer.from===audience)?audienceTransfer:null;
  const [incoming]=useState(()=>initialVehicleId?null:transfer);
  const [returning]=useState(()=>{
    const saved=catalogReturn;
    return !initialVehicleId&&me?.id&&saved&&saved.session===transferSession&&saved.audience===audience
      &&saved.route===location.hash&&history.state?.traksosTechCatalogReturn===saved.marker?saved:null;
  });
  const initialFilters=returning?.filters??incoming?.filters;
  const activeAudienceLink=useRef<HTMLAnchorElement>(null);
  const audienceFocusPending=useRef(incoming?.keyboard&&incoming.to===audience);
  const [payload,setPayload] = useState<Payload|null>(null);
  const recentRefs=useTechBaseRecent(audience);
  const recentMaterials=!initialVehicleId&&me?.id&&payload?.audiences.includes(audience)?recentRefs.flatMap(ref=>{
    const d=payload.documents.find(item=>item.applicability!=='vin'&&item.id===ref.id&&item.illustratedRef?.id===ref.id&&item.illustratedRef.version===ref.version);
    const href=techMaterialPath(audience,ref.id,ref.version);
    return d&&href?[{d,href}]:[];
  }):[];
  const [vehicles,setVehicles] = useState<GarageVehicle[]>([]);
  const [verifiedGarageScope,setVerifiedGarageScope] = useState<string|null>(null);
  const [vehicleId,setVehicleId] = useState(initialVehicleId);
  const [kind,setKind] = useState<AudienceFilters['kind']>(initialFilters?.kind??(initialVehicleId?'truck':'all'));
  const [make,setMake] = useState(initialFilters?.make??'');
  const [model,setModel] = useState(initialFilters?.model??'');
  const [year,setYear] = useState(initialFilters?.year??'');
  const [preferResults,setPreferResults]=useState(returning?.preferResults??!!returning?.listId);
  const [scopedTreeKey,setScopedTreeKey]=useState<string|null>(returning?.scopedKey??null);
  const [view,setView] = useState<'materials'|'codes'>('materials');
  const [folderOpen,setFolderOpen]=useState(!!returning?.folderPosition);
  const codesEntry = useRef<HTMLDivElement>(null);
  const moveToCodes = useRef(false);
  const [codeScopeRequest, setCodeScopeRequest] = useState(0);
  useEffect(()=>{
    if(view!=='codes'||!moveToCodes.current)return;
    moveToCodes.current=false;
    const target=codesEntry.current;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'start',behavior:'instant'});
  },[view]);
  const [modelFocus,setModelFocus] = useState(0);
  const [system,setSystem] = useState(returning?.system??'');
  const [documentType,setDocumentType] = useState(returning?.documentType??'');
  const [query,setQuery] = useState(returning?.query??'');
  const returnToReader=useRef(returning?.position);
  const returnToFolder=useRef(returning?.folderPosition);
  const returnToList=useRef(returning?.listId);
  const returnToRecent=useRef(returning?.recentHref);
  const recentLinks=useRef<HTMLElement>(null);
  const listLinks=useRef<HTMLDivElement>(null);
  const [materialRecovery,setMaterialRecovery]=useState<'all'|'system'|null>(null);
  const materialFocus=useRef<{kind:'all'|'system';keyboard:boolean;scope:string;source:HTMLButtonElement}|null>(null);
  const materialRecoveryStatus=useRef<HTMLParagraphElement>(null);
  const materialSystemField=useRef<HTMLSelectElement>(null);
  const [error,setError] = useState('');
  const [vehicleError,setVehicleError] = useState('');
  const [catalogRetry,setCatalogRetry] = useState(0);
  const [vehiclesRetry,setVehiclesRetry] = useState(0);

  const [catalogRetrying,setCatalogRetrying]=useState(false);
  const [garageRetrying,setGarageRetrying]=useState(false);
  const restartFocus=useRef<{kind:'catalog'|'garage';source:HTMLButtonElement;scope:string;view:'materials'|'codes'}|null>(null);
  const materialsTitle=useRef<HTMLHeadingElement>(null);
  const garageSelect=useRef<HTMLSelectElement>(null);
  const garageContext=useRef<HTMLParagraphElement>(null);
  const modelInput=useRef<HTMLInputElement>(null);
  const makeInput=useRef<HTMLInputElement>(null);
  const viewScope=JSON.stringify([me?.id,audience,initialVehicleId]);
  const focusInView=(target:HTMLElement|null,block:ScrollLogicalPosition='center')=>{
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block,behavior:'instant'});
  };
  const retrySection=(kind:'catalog'|'garage',e:MouseEvent<HTMLButtonElement>,restoreFocus=true)=>{
    if(kind==='catalog'?catalogRetrying:garageRetrying)return;
    restartFocus.current=restoreFocus&&e.detail===0?{kind,source:e.currentTarget,scope:viewScope,view}:null;
    if(kind==='catalog'){setCatalogRetrying(true);setCatalogRetry(n=>n+1);}
    else {setGarageRetrying(true);setVehiclesRetry(n=>n+1);}
  };
  useEffect(()=>{
    const cancelHandoff=(e:FocusEvent)=>{
      if(restartFocus.current&&e.target!==restartFocus.current.source&&e.target!==document.body)restartFocus.current=null;
    };
    document.addEventListener('focusin',cancelHandoff);
    return ()=>document.removeEventListener('focusin',cancelHandoff);
  },[]);
  useLayoutEffect(()=>{
    const request=restartFocus.current;
    if(!request)return;
    if(request.scope!==viewScope||request.view!==view){restartFocus.current=null;return;}
    const pending=request.kind==='catalog'?catalogRetrying:garageRetrying;
    if(pending)return;
    restartFocus.current=null;
    if(request.kind==='catalog'?error||!payload:vehicleError)return;
    const active=document.activeElement;
    if(active!==request.source&&active!==document.body)return;
    if(active===document.body&&request.source.isConnected)return;
    const target=request.kind==='catalog'
      ? (view==='codes'?codesEntry.current:materialsTitle.current)
      : garageContext.current??(view==='codes'?codesEntry.current:garageSelect.current??makeInput.current);
    focusInView(target,request.kind==='catalog'&&view==='codes'?'start':'center');
  });
  useEffect(() => {
    let active = true;
    setPayload(null); setError('');
    get('/api/techbase?audience='+audience)
      .then((data:Payload) => { if(active) {
        // An HTTP 200 with a malformed response must not look like an empty,
        // verified manufacturer catalog.
        if(!data || !Array.isArray(data.documents) || !Array.isArray(data.audiences))
          throw new Error('invalid_techbase');
        if(!data.audiences.includes(audience)){setError('Этот раздел ТехБазы недоступен для текущей роли.');return;}
        const documents = data.documents.filter(d => {
          if(!d || d.audience!==audience || !Array.isArray(d.models) ||
            d.models.some(m=>typeof m!=='string') ||
            ['id','title','system','source','type','kind','access','applicability','language','warning','reviewedOn'].some(k=>typeof (d as any)[k]!=='string') ||
            [d.vehicleMake,d.componentMake].some(v=>v!==null&&typeof v!=='string') ||
            !['truck','trailer','component'].includes(d.kind) ||
            !['open','portal'].includes(d.access) ||
            !['brand','model','component','vin'].includes(d.applicability) ||
            [d.modelYearFrom,d.modelYearTo].some(v=>v!==undefined&&(!Number.isInteger(v)||v<1900||v>2100)) ||
            (d.modelYearFrom!==undefined&&d.modelYearTo!==undefined&&d.modelYearFrom>d.modelYearTo)) return false;
          const aliases=d.catalogSearchAliases;
          if(aliases!==undefined&&(!Array.isArray(aliases)||aliases.length>16||
            aliases.some(alias=>typeof alias!=='string'||!alias.trim()||alias.length>96)))return false;
          if(d.catalogLiteralCode!==undefined&&(typeof d.catalogLiteralCode!=='string'||!/^([A-Z]{1,2})[0-9]{1,3}$/.test(d.catalogLiteralCode)&&!(d.vehicleMake==='Volvo'&&/^([A-Z]{1,2})[0-9]{1,3}[A-Z]$/.test(d.catalogLiteralCode))))return false;
          const designation=d.catalogDesignation;
          if(designation!==undefined&&(!designation||!['small','main'].includes(designation.block)||
            typeof designation.label!=='string'||!designation.label.trim()||designation.label.length>72||
            !Array.isArray(designation.keys)||designation.keys.length<1||designation.keys.length>8||
            designation.keys.some(key=>typeof key!=='string'||!/^([FRJ])[0-9]{1,3}$/.test(key))))return false;
          if(d.catalogOnly===true)return d.url===undefined&&!d.illustratedRef&&!d.illustratedMaterial;
          if(d.url===undefined)return d.illustratedRef?.id===d.id&&!!techMaterialPath(audience,d.id,d.illustratedRef.version);
          if(typeof d.url!=='string')return false;
          try { const url=new URL(d.url); return url.protocol==='https:'||url.protocol==='http:'; }
          catch { return false; }
        });
        const omitted = data.documents.length-documents.length;
        if(omitted) setError('Каталог получен не полностью. Скрыто записей с неподтверждёнными данными: '+omitted+'. Повторите загрузку; показаны только корректно полученные записи.');
        setPayload({...data,documents});
      }})
      .catch(() => { if(active) setError('Не удалось получить каталог. Проверьте подключение и права доступа.'); })
      .finally(()=>{if(active)setCatalogRetrying(false);});
    return () => { active = false; };
  }, [audience, me?.id, catalogRetry]);
  useEffect(() => {
    // Garage vehicle names and plates belong to the current account. Clear
    // the old user's options before a new authenticated GET can complete.
    setVehicles([]);setVerifiedGarageScope(null);
    setVehicleId(initialVehicleId);
    setVehicleError('');
    const resume=returning?.session===transferSession&&!initialVehicleId&&returning.audience===audience?returning:null;
    const filters=resume?.filters??(incoming?.session===transferSession&&!initialVehicleId?incoming.filters:null);
    setMake(filters?.make??''); setModel(filters?.model??''); setYear(filters?.year??'');
    setSystem(resume?.system??''); setDocumentType(resume?.documentType??'');
    setKind(filters?.kind??(initialVehicleId?'truck':'all')); setQuery(resume?.query??''); setView('materials');
    setMaterialRecovery(null);setPreferResults(resume?.preferResults??!!resume?.listId);setScopedTreeKey(resume?.scopedKey??null);materialFocus.current=null;
    if(!resume){returnToReader.current=undefined;returnToList.current=undefined;returnToRecent.current=undefined;returnToFolder.current=undefined;setFolderOpen(false);}
  }, [transferSession,initialVehicleId,incoming,returning,audience]);
  useEffect(() => {
    if (isMaster) return;
    let active = true;
    setVehicleError('');setVerifiedGarageScope(null);
    get('/api/vehicles').then((data:GarageVehicle[]) => {
      if (active) {
        if(!Array.isArray(data)||data.some(v=>!v||typeof v.id!=='string'||typeof v.brand!=='string'||
          [v.model,v.plate].some(x=>x!=null&&typeof x!=='string')||
          (v.year!=null&&!Number.isInteger(v.year))))throw new Error('invalid_garage');
        setVehicles(data);setVerifiedGarageScope(viewScope);
      }
    }).catch(() => {
      if(active) {
        setVehicles([]);
        setVehicleError('Не удалось загрузить машины из гаража. Можно искать вручную или повторить загрузку.');
      }
    }).finally(()=>{if(active)setGarageRetrying(false);});
    return () => {active=false;};
  }, [isMaster, viewScope, vehiclesRetry]);
  const garageVerified=verifiedGarageScope===viewScope&&!garageRetrying;
  const visibleVehicles=garageVerified?vehicles:[];
  const chosen = visibleVehicles.find(v => v.id === vehicleId);
  const unverifiedVehicle=!isMaster&&!!vehicleId&&!chosen;
  const selectedMake = (chosen?.brand || make).trim();
  const selectedModel = (chosen?.model || (chosen?'':model)).trim();
  const selectedYear = chosen ? chosen.year||null : yearValue(year);
  const makes = [...new Set((payload?.documents??[]).filter(d=>kind==='all'||d.kind===kind)
    .map(d=>d.vehicleMake||d.componentMake||'').filter(Boolean))].sort();
  const canonicalMake = makes.find(m=>makeKey(m)===makeKey(selectedMake))||selectedMake;
  const manualFamilySearch=isMaster&&!chosen&&!!selectedMake;
  const models = [...new Set((payload?.documents??[]).filter(d=>
    (kind==='all'||kind===d.kind)&&(!selectedMake||makeKey(d.vehicleMake||d.componentMake||'')===makeKey(selectedMake)))
    .flatMap(d=>manualFamilySearch?[...d.models,...familyIdentityAliases(d)]:d.models))].sort();
  useEffect(()=>{
    if(!modelFocus)return;
    const field=modelInput.current;
    focusInView(field?.disabled?garageSelect.current:field);
  },[modelFocus]);
  const matchingScope = useMemo(() => (payload?.documents ?? []).filter(d => {
    if(d.catalogOnly)return false;
    if (kind !== 'all' && d.kind !== kind) return false;
    if (documentType && d.type !== documentType) return false;
    // Never treat a component reference as validated for the selected truck.
    if (selectedMake && d.kind === 'component' && kind !== 'component') return false;
    if (selectedMake && makeKey(d.vehicleMake||d.componentMake||'') !== makeKey(selectedMake)) return false;
    if (selectedModel && d.models.length && !d.models.some(m=>catalogModelMatches(d.vehicleMake,m,selectedModel))
        && !(manualFamilySearch&&familyIdentityAliases(d).some(a=>exactIdentityAlias(a)===exactIdentityAlias(selectedModel)))) return false;
    if (selectedYear && d.modelYearFrom && selectedYear < d.modelYearFrom) return false;
    if (selectedYear && d.modelYearTo && selectedYear > d.modelYearTo) return false;
    if (!materialSearchMatches(query,d)) return false;
    return true;
  }),[payload,kind,documentType,query,selectedMake,selectedModel,selectedYear,manualFamilySearch]);
  const systems = [...new Set(matchingScope.map(d=>d.system))].sort();
  const docs=matchingScope.filter(d=>!system||d.system===system);
  const identityModels=manualFamilySearch&&selectedModel?[...new Set(docs.filter(d=>
    familyIdentityAliases(d).some(a=>exactIdentityAlias(a)===exactIdentityAlias(selectedModel))).map(d=>d.models[0]))]:[];
  const scopedStartModel=identityModels.length===1?identityModels[0]:selectedModel;
  const relatedComponents=isMaster?relatedTruckComponents((payload?.documents??[]).filter(d=>!d.catalogOnly),{kind,make:selectedMake,documentType,system,query},makeKey):[];
  const knownDocs=docs.filter(d=>catalogYearGroup(selectedYear,d.modelYearFrom,d.modelYearTo)==='confirmed');
  const unknownDocs=docs.filter(d=>catalogYearGroup(selectedYear,d.modelYearFrom,d.modelYearTo)==='unknown');
  const manualScope=!!(selectedMake||selectedModel||selectedYear||year||query||system||documentType||kind!=='all');
  const showTree=isMaster&&!manualScope&&!preferResults&&hasExactTechMaterial(knownDocs,audience);
  const unknownIds=new Set(unknownDocs.map(d=>d.id));
  const scopeKey=JSON.stringify([transferSession,kind,selectedMake,selectedModel,selectedYear,year,system,documentType,query]);
  const canBrowseScoped=isMaster&&manualScope&&hasExactTechMaterial(docs,audience);
  const showScopedTree=canBrowseScoped&&scopedTreeKey===scopeKey;
  function rememberCatalogReader(position:TechReaderPosition|undefined,scopedKey:string|null,listId?:string,folderPosition?:FolderReaderPosition,recentHref?:string){
    if(!me?.id||vehicleId||initialVehicleId)return;
    const marker=String(++nextCatalogMarker);
    try{
      history.replaceState({...history.state,traksosTechCatalogReturn:marker},'');
      catalogReturn={marker,session:transferSession,audience,route:location.hash,scopedKey,
        filters:{kind,make,model,year},system,documentType,query,position,listId,folderPosition,recentHref,
        preferResults:recentHref?preferResults:undefined};
    }catch{ /* Opening the material remains available without history support. */ }
  }
  function takeReaderPosition(scopedKey:string|null){
    return returning?.scopedKey===scopedKey?returnToReader.current:undefined;
  }
  useEffect(()=>{
    if(!returnToReader.current||!(showTree||showScopedTree))return;
    returnToReader.current=undefined;
  },[showTree,showScopedTree]);
  useEffect(()=>{
    if(folderOpen&&!initialVehicleId&&!vehicleId)returnToFolder.current=undefined;
  },[folderOpen,initialVehicleId,vehicleId]);
  function openListMaterial(e:MouseEvent<HTMLAnchorElement>,id:string){
    if(e.defaultPrevented||e.button!==0||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    rememberCatalogReader(undefined,null,id);
  }
  function openRecentMaterial(e:MouseEvent<HTMLAnchorElement>,href:string){
    if(view!=='materials'||folderOpen||e.defaultPrevented||e.button!==0||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    rememberCatalogReader(undefined,showScopedTree?scopeKey:null,undefined,undefined,href);
  }
  useLayoutEffect(()=>{
    const href=returnToRecent.current,root=recentLinks.current;
    if(!href)return;
    if(!returning||returning.session!==transferSession||returning.audience!==audience||initialVehicleId||vehicleId){returnToRecent.current=undefined;return;}
    if(!payload||!root)return;
    returnToRecent.current=undefined;
    const link=Array.from(root.querySelectorAll<HTMLAnchorElement>('a')).find(el=>el.getAttribute('href')===href);
    if(document.activeElement===document.body&&link)focusInView(link);
  },[payload,recentRefs,transferSession,audience,initialVehicleId,vehicleId]);
  useLayoutEffect(()=>{
    const id=returnToList.current,root=listLinks.current;
    if(!id||!root||!payload||showTree||showScopedTree)return;
    const link=Array.from(root.querySelectorAll<HTMLAnchorElement>('a[data-list-material]')).find(el=>el.dataset.listMaterial===id);
    if(!link)return;
    returnToList.current=undefined;
    const panel=link.closest('details');
    if(panel)panel.open=true;
    if(document.activeElement===document.body)focusInView(link);
  },[payload,showTree,showScopedTree,scopeKey]);
  // Incomplete applicability travels with the material, not an artificial system.
  const groups=[...new Set(docs.map(d=>d.system))].sort().map(name=>({
    name,entries:[...knownDocs.filter(d=>d.system===name),...unknownDocs.filter(d=>d.system===name)],
  }));
  const clearVehicle=()=>{setFolderOpen(false);setMaterialRecovery(null);setVehicleId('');setMake('');setModel('');setYear('');setSystem('');};
  function recoverMaterials(kind:'all'|'system',e:MouseEvent<HTMLButtonElement>){
    restartFocus.current=null;
    setFolderOpen(false);
    materialFocus.current={kind,keyboard:e.detail===0,scope:viewScope,source:e.currentTarget};
    if(kind==='all'){clearVehicle();setKind('all');setDocumentType('');setQuery('');}
    else setSystem('');
    setMaterialRecovery(kind);
  }
  useLayoutEffect(()=>{
    const request=materialFocus.current;
    if(!request)return;
    materialFocus.current=null;
    if(request.scope!==viewScope||view!=='materials')return;
    const active=document.activeElement;
    if(active!==document.body&&active!==request.source)return;
    const field=request.kind==='all'?makeInput.current:materialSystemField.current;
    focusInView(request.keyboard&&field&&!field.disabled?field:materialRecoveryStatus.current);
  });
  const partialMaterials=!!payload&&!!error;
  const materialRecoveryText=materialRecovery
    ? (materialRecovery==='all'?'Фильтры сброшены. ':'Фильтр системы снят. ')
      + (payload ? (partialMaterials?'В загруженной части найдено: ':'Найдено материалов: ')+docs.length+'.'
        : 'Результат каталога пока недоступен.')
    : '';
  const dtcKind=kind==='component'?'component':kind==='trailer'?'trailer':'truck';
  const canSeeMaster = !!payload?.audiences.includes('master');
  useLayoutEffect(()=>{
    if(!canSeeMaster||!audienceFocusPending.current)return;
    audienceFocusPending.current=false;
    if(document.activeElement===document.body)focusInView(activeAudienceLink.current);
  },[canSeeMaster,audience]);

  function transferAudience(e:MouseEvent<HTMLAnchorElement>,target:Audience){
    if(target===audience){e.preventDefault();return;}
    if(e.defaultPrevented||e.button!==0||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!me?.id||!canSeeMaster)return;
    audienceTransfer={session:transferSession,from:audience,to:target,keyboard:e.detail===0,filters:{
      kind,make:transferableText(selectedMake),model:transferableText(selectedModel),year:selectedYear===null?'':String(selectedYear),
    }};
  }
  const updateCodeScope=(scope:TechScope)=>{setVehicleId('');setKind(scope.kind);setMake(scope.make);setModel(scope.model);setYear(scope.year);setSystem('');};
  const codeOptions=(nextKind:TechScope['kind'],nextMake:string)=>{
    const matching=(payload?.documents??[]).filter(d=>d.kind===nextKind);
    return {makes:[...new Set(matching.map(d=>d.vehicleMake||d.componentMake||'').filter(Boolean))].sort(),models:[...new Set(matching.filter(d=>!nextMake||makeKey(d.vehicleMake||d.componentMake||'')===makeKey(nextMake)).flatMap(d=>d.models))].sort()};
  };

  return <main className="techbase-page">
    <section className="techbase-hero">
      <div className="techbase-eyebrow">TrakSOS / ТехБаза / {isMaster?'Профессиональная':'Для водителя'}</div>
      <h1>{isMaster?'ТехБаза мастера':'ТехБаза водителя'}</h1>
      <p>{isMaster?'Схемы, диагностика, ремонт и документация производителя — с проверкой применимости.':'Эксплуатация, безопасные проверки, инструкции и обслуживание вашего транспорта.'}</p>
      <div className="techbase-hero-actions">
        {canSeeMaster && <><a href="#/techbase/driver" ref={!isMaster?activeAudienceLink:undefined} aria-current={!isMaster?'page':undefined} onClick={e=>transferAudience(e,'driver')} className={!isMaster?'selected':''}>Для водителя</a><a href="#/techbase/master" ref={isMaster?activeAudienceLink:undefined} aria-current={isMaster?'page':undefined} onClick={e=>transferAudience(e,'master')} className={isMaster?'selected':''}>Для мастера</a></>}
      </div>
    </section>
    <nav className="techbase-section-nav" aria-label="Разделы ТехБазы">
      <button type="button" className="btn ghost" aria-pressed={view==='materials'} onClick={()=>setView('materials')}>Материалы</button>
      <button type="button" className="btn ghost" aria-pressed={view==='codes'} onClick={()=>setView('codes')}>Коды</button>
      <button type="button" className="btn ghost" onClick={()=>{setFolderOpen(false);setView('materials');setModelFocus(n=>n+1);}}>По модели</button>
    </nav>
    {!!recentMaterials.length&&<section ref={recentLinks} className="card stack" aria-label="Недавно открывали">
      <h2>Недавно открывали</h2>
      <ul>{recentMaterials.map(({d,href})=><li key={href}>
        <a className="btn ghost small" aria-label={'Повторно открыть: '+d.title} href={href} onClick={e=>openRecentMaterial(e,href)}>{d.title}</a>
        <span className="note"> {[d.vehicleMake||d.componentMake,...d.models,d.system].filter(Boolean).join(' · ')}</span>
      </li>)}</ul>
    </section>}
    {unverifiedVehicle&&<section className="card stack" aria-label="Контекст машины из гаража">
      <p className="note" tabIndex={-1} ref={garageContext} role={vehicleError?'alert':'status'}>{vehicleError
        ?'Не удалось проверить машину из гаража. Результаты не привязаны к этой машине.'
        :garageVerified?'В загруженном гараже нет машины по этой ссылке. Результаты не привязаны к этой машине.'
        :'Проверяем машину по гаражу. Пока результаты не привязаны к этой машине.'}</p>
      <div className="row" style={{flexWrap:'wrap',gap:8}}>
        {(vehicleError||garageVerified||garageRetrying)&&<button type="button" className="btn ghost small" aria-disabled={garageRetrying}
          onClick={e=>retrySection('garage',e)}>{garageRetrying?'Гараж загружается…':'Повторить загрузку гаража'}</button>}
        <button type="button" className="btn ghost small" onClick={()=>{
          restartFocus.current=null;clearVehicle();setKind('all');
          if(view==='codes')focusInView(codesEntry.current);
          else focusInView(makeInput.current);
        }}>Продолжить ручной поиск</button>
      </div>
    </section>}
    <div hidden={view!=='materials'}>
      {!initialVehicleId&&!vehicleId&&<div className="row">
        <button type="button" className={folderOpen?"btn ghost small":"btn small"} aria-expanded={folderOpen}
          onClick={()=>setFolderOpen(x=>!x)}>{folderOpen?'Свернуть структуру техники':'Структура техники'}</button>
      </div>}
      {folderOpen&&!initialVehicleId&&!vehicleId&&<TechBaseFolderTree key={transferSession+':'+audience}
        audience={audience} session={transferSession} documents={payload?.documents??[]}
        returnPosition={returning?.session===transferSession&&returning.audience===audience?returnToFolder.current:undefined}
        onOpenRelated={pos=>rememberCatalogReader(undefined,null,undefined,pos)}
        materialStatus={catalogRetrying?'loading':error?(payload?'partial':'error'):payload?'ready':'loading'}
        materialRetrying={catalogRetrying}
        onRetryMaterials={e=>retrySection('catalog',e,false)}
        onCodes={v=>{updateCodeScope(v);moveToCodes.current=true;setCodeScopeRequest(n=>n+1);setView('codes')}}/>}
      {!folderOpen&&isMaster&&!manualScope&&hasExactTechMaterial(knownDocs,audience)&&<div className="row">
        <button type="button" className="btn ghost small" aria-pressed={showTree}
          onClick={()=>setPreferResults(!preferResults)}>{showTree?'Показать список результатов':'Открыть каталог по разделам'}</button>
      </div>}
      {!folderOpen&&showTree&&<TechBaseNavigator key={transferSession} entries={knownDocs} audience={audience}
        returnPosition={takeReaderPosition(null)} onOpenFullPage={pos=>rememberCatalogReader(pos,null)}/>}
    <section className="card stack techbase-filter" aria-label="Поиск технических материалов"
      onChangeCapture={()=>setFolderOpen(false)}>
      {!isMaster && !unverifiedVehicle && (vehicleError||garageRetrying) && <div className={'banner '+(garageRetrying?'info':'warn')} role={garageRetrying?'status':'alert'}>
        {garageRetrying?'Перечитываем машины из гаража…':vehicleError}
        <button type="button" className="btn ghost small" aria-disabled={garageRetrying}
          onClick={e=>retrySection('garage',e)}>
          {garageRetrying?'Гараж загружается…':'Повторить загрузку гаража'}
        </button>
      </div>}
      {!isMaster && (visibleVehicles.length>0||unverifiedVehicle) && <label className="stack">
        <b>Машина из моего гаража</b>
        <select id="techbase-garage-context" ref={garageSelect} className="field" value={vehicleId} onChange={e=>{clearVehicle();setVehicleId(e.target.value);setKind(e.target.value?'truck':'all');}}>
          <option value="">Все машины / ручной поиск</option>
          {unverifiedVehicle&&<option value={vehicleId} disabled>Машина по ссылке не подтверждена</option>}
          {visibleVehicles.map(v=><option key={v.id} value={v.id}>{v.brand} {v.model||''} {v.year||''} {v.plate?'· '+v.plate:''}</option>)}
        </select>
      </label>}
      <div className="grid2" onChangeCapture={()=>{if(materialRecovery)setMaterialRecovery(null);}}>
        <label className="stack"><b>Раздел техники</b>
          <select className="field" value={kind} onChange={e=>{const next=e.target.value as typeof kind;setKind(next);setSystem('');if(next!==kind&&next!=='all'&&(kind!=='all'||next==='component'||!!selectedMake&&next==='trailer'||chosen&&next!=='truck'))clearVehicle();}}>
            {Object.entries(KIND_LABELS).map(([v,n])=><option key={v} value={v}>{n}</option>)}
          </select>
        </label>
        <label className="stack"><b>Система</b>
          <select ref={materialSystemField} className="field" aria-describedby={materialRecovery==='system'?'techbase-material-recovery':undefined} value={system} onChange={e=>setSystem(e.target.value)}>
            <option value="">Все системы</option>
            {system&&!systems.includes(system)&&<option value={system}>{system} — нет в текущем выборе</option>}
            {systems.map(s=><option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="stack"><b>Тип материала</b>
          <select className="field" value={documentType} onChange={e=>setDocumentType(e.target.value)}>
            <option value="">Любой тип документа</option>
            {Object.entries(TYPE_LABELS).map(([v,n])=><option key={v} value={v}>{n}</option>)}
          </select>
        </label>
        <label className="stack"><b>{kind==='component'?'Производитель агрегата':'Марка техники'}</b>
          <input id="techbase-model-context" ref={makeInput} aria-describedby={materialRecovery==='all'?'techbase-material-recovery':undefined} className="field" list="techbase-makes" value={selectedMake} disabled={!!chosen}
            placeholder="Например, Scania или Скания" onChange={e=>{setMake(e.target.value);setModel('');setYear('');setSystem('');}} />
          <datalist id="techbase-makes">{makes.map(m=><option key={m} value={m}/>)}</datalist>
        </label>
        <label className="stack"><b>Модель</b>
          <input id="techbase-model-input" ref={modelInput} className="field" list="techbase-models" value={selectedModel} disabled={!!chosen}
            placeholder="Модель или поколение" onChange={e=>{setModel(e.target.value);setYear('');setSystem('');}} />
          <datalist id="techbase-models">{models.map(m=><option key={m} value={m}/>)}</datalist>
        </label>
        <label className="stack"><b>Год выпуска</b>
          <input className="field" inputMode="numeric" maxLength={5} value={chosen?String(chosen.year||''):year} disabled={!!chosen}
            aria-invalid={!chosen&&!!year&&!selectedYear} aria-describedby={!chosen&&year&&!selectedYear?'techbase-material-year-error':undefined} placeholder="Например, 2023" onChange={e=>{setYear(e.target.value);setSystem('');}} />
        </label>
        <label className="stack"><b id="techbase-material-search-label">Название, модель или система</b>
          <input className="field" value={query} placeholder="Например, Scania, BPW или EBS" aria-labelledby="techbase-material-search-label" aria-describedby="techbase-material-search-hint" onChange={e=>setQuery(e.target.value)} />
          <small id="techbase-material-search-hint" className="note">Можно ввести марку техники, производителя агрегата или точное обозначение, например Ford F-LINE F19 или маркировку фонаря 4462.3431-05.</small>
        </label>
      </div>
      <p ref={materialRecoveryStatus} id="techbase-material-recovery" role="status" aria-atomic="true" tabIndex={-1} className="note" style={materialRecoveryText?undefined:{position:'absolute'}}>{materialRecoveryText}</p>
      {!chosen&&year&&!selectedYear&&<p id="techbase-material-year-error" className="note" role="status">Введите четырёхзначный год от 1900 до 2100; пока год не применён.</p>}
      <div className="row" style={{flexWrap:'wrap',gap:8}}>
        <button type="button" className="btn ghost small" onClick={e=>recoverMaterials('all',e)}>Сбросить фильтры</button>
        {selectedMake&&kind!=='component'&&<button type="button" className="btn ghost small" onClick={()=>{clearVehicle();setKind('component');}}>Отдельные агрегаты</button>}
        {selectedMake&&<button type="button" className="btn ghost small" onClick={()=>{moveToCodes.current=true;setCodeScopeRequest(n=>n+1);setView('codes');}}>Коды для выбранной техники</button>}
      </div>
      {kind==='component'&&<p className="note">Это самостоятельный справочник агрегатов. Проверяйте маркировку установленного блока; совместимость с машиной не установлена.</p>}
      {chosen && <div className="techbase-context">Выбрано из гаража: {chosen.brand} {chosen.model||''} {chosen.year||''}.
        Документы по отдельным агрегатам требуют проверки маркировки блока — привязка к машине не доказывает их совместимость.</div>}
      {isMaster && <div className="techbase-context">Для электросхем и распиновок дополнительно проверьте номер блока, ревизию, двигатель и комплектацию. Без этого материалы являются справочными.</div>}
    </section>
    {(error||catalogRetrying) && <div className={'banner '+(catalogRetrying?'info':'warn')} role={catalogRetrying?'status':'alert'}>
      {catalogRetrying?'Загружаем каталог производителя…':error}
      <button type="button" className="btn ghost small" aria-disabled={catalogRetrying}
        onClick={e=>retrySection('catalog',e)}>
        {catalogRetrying?'Каталог загружается…':'Повторить загрузку каталога'}
      </button>
    </div>}
    {!payload && !error && !catalogRetrying && <div className="card" role="status">Загружаем каталог производителя…</div>}
    {payload && <div className="stack">
      <div className="between"><h2 ref={materialsTitle} tabIndex={-1}>Материалы</h2><span className="pill">{docs.length} найдено{partialMaterials?' в загруженной части':''}</span></div>
      {selectedYear&&unknownDocs.length>0&&<p className="note">По указанному году: {knownDocs.length} с указанным диапазоном · {unknownDocs.length} с неполным или неизвестным диапазоном. Применимость последних нужно проверить отдельно.</p>}
      {docs.length===0 && <div className="card stack">
        <p>{error?'В полученной части каталога подходящих материалов нет. Повторите загрузку, чтобы проверить полный список.':'Для выбранных условий пока нет подтверждённых материалов. Мы не показываем схемы другой машины как подходящие.'}</p>
        {!selectedMake&&<button type="button" className="btn ghost small" onClick={()=>{moveToCodes.current=true;setView('codes');}}>Перейти к поиску кодов</button>}
        {system&&<button type="button" className="btn ghost small" onClick={e=>recoverMaterials('system',e)}>Снять фильтр системы</button>}
        <button type="button" className="btn ghost small" onClick={e=>recoverMaterials('all',e)}>Сбросить все фильтры</button>
        {selectedMake&&kind!=='component'&&<button type="button" className="btn ghost small" onClick={()=>{clearVehicle();setKind('component');}}>Перейти к отдельным агрегатам</button>}
      </div>}
      {isMaster&&makeKey(selectedMake)==='volvo'&&!docs.length&&<p className="note">В профессиональном разделе нет материалов Volvo по этим условиям. Для эксплуатации {payload.audiences.includes('driver')?<a href="#/techbase/driver" onClick={e=>transferAudience(e,'driver')}>откройте раздел водителя</a>:'воспользуйтесь доступным руководством водителя'}; ремонтную применимость проверяйте отдельно.</p>}
      {!folderOpen&&canBrowseScoped&&<button type="button" className="btn ghost small" aria-pressed={showScopedTree}
        onClick={()=>setScopedTreeKey(showScopedTree?null:scopeKey)}>{showScopedTree?'Показать список результатов':'Открыть отфильтрованный каталог по разделам'}</button>}
      {!folderOpen&&showScopedTree&&<TechBaseNavigator key={scopeKey} entries={docs} audience={audience}
        year={selectedYear} startMake={canonicalMake} startModel={scopedStartModel}
        returnPosition={takeReaderPosition(scopeKey)} onOpenFullPage={pos=>rememberCatalogReader(pos,scopeKey)}/>}
      <div className="stack" ref={listLinks}>
      {!folderOpen&&!showTree&&!showScopedTree&&groups.map(group => <details className="techbase-system" key={group.name} open={groups.length===1||undefined}>
        <summary className="techbase-system-title">{group.name} <span className="note">({group.entries.length})</span></summary>
        <div className="techbase-grid">
        {group.entries.map(d=><article className="card stack techbase-document" key={d.id}>
        <div className="between"><span className="pill">{TYPE_LABELS[d.type]||d.type}</span><span className="note">{d.source}</span></div>
        <h3>{d.title}</h3>
        {d.catalogDesignation&&<p className="note">{d.catalogDesignation.block==='small'?'Малый блок':'Большой блок'} · {d.catalogDesignation.label}</p>}
        {unknownIds.has(d.id)&&<p className="note" data-year-applicability="unconfirmed"><strong>Применимость к {selectedYear} году не подтверждена.</strong> Сверьте маркировку и комплектацию.</p>}
        <span className="note">{d.vehicleMake||d.componentMake||'Компонент'}{d.models.length?' / '+d.models.join(', '):''} · {d.system}</span>
        <span className="note">{d.modelYearFrom||d.modelYearTo?'Годы: '+(d.modelYearFrom??'не указан')+' — '+(d.modelYearTo??'не указан'):'Точный год источником не подтверждён'} · {d.kind==='component'?'Проверьте маркировку агрегата':'Справочный материал'}</span>
        <p className="techbase-warning">{d.warning}</p>
        {d.illustratedRef?.id===d.id&&techMaterialPath(audience,d.id,d.illustratedRef.version)
          ? <a className="btn ghost small" aria-label={'Открыть иллюстрацию: '+d.title}
              href={techMaterialPath(audience,d.id,d.illustratedRef.version)!} data-list-material={d.id}
              onClick={e=>openListMaterial(e,d.id)}>Открыть иллюстрацию</a>
          : validIllustratedMaterial(d.illustratedMaterial)&&<TechMaterialFigure material={d.illustratedMaterial} />}
      </article>)}
        </div>
      </details>)}
      </div>
      {relatedComponents.length>0&&<section className="card stack" aria-label="Связанные агрегаты — применимость не подтверждена">
        <h3>Связанные агрегаты — применимость не подтверждена</h3>
        <p className="note">Справочные материалы по выбранной марке, отдельно от совпадений по модели и году. Сверьте маркировку установленного блока. Не включены в число подтверждённых материалов.</p>
        {relatedComponents.map(d=>{
          const material=d.illustratedRef?.id===d.id?techMaterialPath(audience,d.id,d.illustratedRef.version):null;
          return <article className="card stack techbase-document" key={d.id}>
            <h4>{d.title}</h4>
            <p className="note">{d.componentMake} · {d.models.join(', ')} · {d.system}</p>
            <p className="techbase-warning">{d.warning}</p>
            {material?<a className="btn ghost small" aria-label={'Открыть иллюстрацию связанного агрегата: '+d.title} href={material}>Открыть иллюстрацию</a>:
              <button type="button" className="btn ghost small" onClick={()=>{clearVehicle();setKind('component');setMake(d.componentMake??'');setQuery(d.models[0]??d.title);}}>Найти в справочнике агрегатов</button>}
          </article>;
        })}
      </section>}
    </div>}
    </div>
    <div hidden={view!=='codes'} ref={codesEntry} className="techbase-codes-entry" role="group" aria-label="Поиск кодов для техники" tabIndex={-1}>
      {payload?.audiences.includes(audience) ? <TechBaseDtc key={JSON.stringify([me?.id,audience])}
        audience={audience} scopeRequest={codeScopeRequest} garageContextLabel={chosen?[chosen.brand,chosen.model,chosen.year].filter(Boolean).join(' '):undefined} initialMake={canonicalMake} initialModel={selectedModel} initialYear={selectedYear} initialKind={dtcKind}
        scope={{kind:dtcKind,make:selectedMake,model:selectedModel,year:chosen?String(chosen.year||''):year}} onScopeChange={updateCodeScope} optionsFor={codeOptions} canonicalMake={m=>codeOptions(dtcKind,m).makes.find(x=>makeKey(x)===makeKey(m))||m} /> :
        (error||catalogRetrying)?<div className={'banner '+(catalogRetrying?'info':'warn')} role={catalogRetrying?'status':'alert'}>
          {catalogRetrying?'Загружаем каталог производителя…':error}
          <button type="button" className="btn ghost small" aria-disabled={catalogRetrying} onClick={e=>retrySection('catalog',e)}>
            {catalogRetrying?'Каталог загружается…':'Повторить загрузку каталога'}
          </button>
        </div>:<p role="status">Проверяем доступ к ТехБазе…</p>}
    </div>
    <div className="techbase-footer-note">Материалы открываются внутри ТехБазы. Если карточки для выбранного исполнения нет, попробуйте поиск по коду и уточните маркировку ЭБУ. Инструкции по критически важным тормозным и электрическим системам предназначены для квалифицированных специалистов.</div>
  </main>;
}
