import { useLayoutEffect,useMemo,useRef,useState,type MouseEvent } from 'react';
import {catalogYearGroup,catalogModelMatches} from './techBaseSearchPresentation20261209.ts';
import {readMaterialStructure,type TechMaterialStructure} from './techMaterialStructure20261215.ts';
import { TechMaterialVersion,techMaterialPath,type TechMaterialSection } from './techMaterialVersion.tsx';

type Audience='driver'|'master';
type Entry={
  id:string;title:string;kind:string;system:string;type:string;vehicleMake:string|null;
  componentMake:string|null;models:string[];modelYearFrom?:number;modelYearTo?:number;materialStructure?:TechMaterialStructure;illustratedRef?:{id:string;version:string};
};
type Node={index:number;key:string;label:string};
type MaterialRef={id:string;version:string};
export type TechReaderPosition={trail:Node[];page:number;material:MaterialRef;section:TechMaterialSection;relatedMaterial?:MaterialRef};
type Leaf={id:string;version:string;title:string;nodes:Node[];structured:boolean;yearUnconfirmed:boolean};
function node(index:number,label:string,key=label):Node{return {index,label,key};}
const order=new Intl.Collator('ru',{numeric:true,sensitivity:'base'});
const stages=['Марка или производитель','Модель','Система','Блок','Компонент','Тип материала','Материалы раздела'];
const types:Record<string,string>={operation:'Эксплуатация',maintenance:'ТО',diagnostics:'Диагностика',wiring:'Схемы',parts:'Запчасти',service:'Ремонт'};
const size=10;
function index(entries:readonly Entry[],audience:Audience,year:number|null):Leaf[]{
  return entries.flatMap(d=>{
    const ref=d.illustratedRef;
    if(!ref||ref.id!==d.id||!techMaterialPath(audience,d.id,ref.version))return [];
    const make=d.kind==='component'?d.componentMake:d.vehicleMake;
    const status=catalogYearGroup(year,d.modelYearFrom,d.modelYearTo);
    if(!make||status==='outside')return [];
    const structure=readMaterialStructure(d.materialStructure,ref.version);
    return (d.models.length?d.models:['Общие материалы марки']).map(model=>({
      id:d.id,version:ref.version,title:d.title,structured:!!structure,yearUnconfirmed:status==='unknown',
      nodes:[
        node(0,make),node(1,model),node(2,d.system||'Общие сведения'),
        structure?node(3,structure.block.label,structure.block.id):node(3,'Блок не указан',''),
        structure?node(4,structure.component.label,structure.component.id):node(4,'Компонент не указан',''),
        node(5,types[d.type]||'Другие материалы')
      ]
    }));
  });
}
export function hasExactTechMaterial(entries:readonly Entry[],audience:Audience){
  return entries.some(d=>d.illustratedRef?.id===d.id&&techMaterialPath(audience,d.id,d.illustratedRef.version)
    &&(d.kind==='component'?d.componentMake:d.vehicleMake));
}
export function TechBaseNavigator({entries,audience,year=null,startMake='',startModel='',returnPosition,onOpenFullPage}:{
  entries:readonly Entry[];audience:Audience;year?:number|null;startMake?:string;startModel?:string;
  returnPosition?:TechReaderPosition;onOpenFullPage?:(position:TechReaderPosition)=>void;
}){
  const [trail,setTrail]=useState<Node[]>(()=>{
    if(returnPosition)return returnPosition.trail;
    if(!startMake||!entries.some(e=>(e.vehicleMake||e.componentMake)===startMake))return [];
    const initial=[node(0,startMake)];
    if(startModel){
      const original=entries.filter(e=>(e.vehicleMake||e.componentMake)===startMake).flatMap(e=>e.models)
        .find(m=>catalogModelMatches(startMake,m,startModel));
      if(original)initial.push(node(1,original));
    }
    return initial;
  });
  const [page,setPage]=useState(returnPosition?.page??0),[selected,setSelected]=useState<MaterialRef|null>(returnPosition?.material??null);
  const [section,setSection]=useState<TechMaterialSection>(returnPosition?.section??'overview');
  const title=useRef<HTMLHeadingElement>(null),restore=useRef(false);
  const returnRow=useRef<HTMLButtonElement>(null),returnKey=useRef(returnPosition?returnPosition.material.id+'/'+returnPosition.material.version:''),nextFocus=useRef(false);
  const fullPageLink=useRef<HTMLAnchorElement>(null),focusReturnedLink=useRef(!!returnPosition);
  const reader=useRef<HTMLElement>(null),returnRelated=useRef(returnPosition?.relatedMaterial);
  const leaves=useMemo(()=>index(entries,audience,year),[entries,audience,year]);
  const matches=leaves.filter(leaf=>trail.every(n=>n.key===leaf.nodes[n.index].key));
  const last=trail[trail.length-1];
  const next=(last?.index??-1)+1;
  const depth=(next===3&&!matches.some(x=>x.structured))||(next===4&&last?.key==='')?5:next;
  const options=depth<stages.length-1?[...new Map(matches.map(x=>[x.nodes[depth].key,x.nodes[depth]])).values()]
    .sort((a,b)=>order.compare(a.label,b.label)):[];
  const materials=[...new Map(matches.map(l=>[l.id+'/'+l.version,l])).values()].sort((a,b)=>order.compare(a.title,b.title));
  const count=depth<stages.length-1?options.length:materials.length;
  const maxPage=Math.max(0,Math.ceil(count/size)-1),activePage=Math.min(page,maxPage);
  const start=activePage*size;
  const current=selected?matches.find(l=>l.id===selected.id&&l.version===selected.version)??null:null;
  function openFullPage(e:MouseEvent<HTMLAnchorElement>){
    if(!current||e.defaultPrevented||e.button!==0||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    const href=e.currentTarget.getAttribute('href');
    const exactLink=href?.match(/^#\/techbase\/(driver|master)\/material\/([a-z0-9][a-z0-9-]{0,95})\/(r[1-9][0-9]{0,5})$/);
    const relatedMaterial=e.currentTarget!==fullPageLink.current&&exactLink?.[1]===audience
      ?{id:exactLink[2],version:exactLink[3]}:undefined;
    onOpenFullPage?.({trail,page:activePage,material:{id:current.id,version:current.version},section,relatedMaterial});
  }
  function move(labels:Node[]){
    nextFocus.current=true;setTrail(labels);setSelected(null);setSection('overview');setPage(0);
  }
  useLayoutEffect(()=>{
    if(current&&focusReturnedLink.current){
      focusReturnedLink.current=false;
      const link=fullPageLink.current;
      link?.focus({preventScroll:true});
      link?.scrollIntoView({block:'center',behavior:'instant'});
      const related=returnRelated.current,root=reader.current;
      returnRelated.current=undefined;
      const href=related?techMaterialPath(audience,related.id,related.version):null;
      if(!root||!link||!href)return;
      // The exact card is fetched after the reader opens. Never take focus back
      // if the reader has moved on while it loads.
      const stop=()=>{
        observer.disconnect();
        document.removeEventListener('keydown',stop,true);
        document.removeEventListener('pointerdown',stop,true);
        document.removeEventListener('focusin',stop,true);
      };
      const restoreRelated=()=>{
        if(document.activeElement!==link){stop();return;}
        const article=root.querySelector('.techbase-document');
        if(!article)return;
        const target=[...article.querySelectorAll<HTMLAnchorElement>('a[href]')].find(a=>
          a.getAttribute('href')===href&&a.getAttribute('aria-disabled')!=='true'
          &&!a.closest('[hidden],[inert]')&&a.getClientRects().length>0);
        stop();
        if(target){
          target.focus({preventScroll:true});
          target.scrollIntoView({block:'center',behavior:'instant'});
        }
      };
      const observer=new MutationObserver(restoreRelated);
      observer.observe(root,{childList:true,subtree:true});
      document.addEventListener('keydown',stop,true);
      document.addEventListener('pointerdown',stop,true);
      document.addEventListener('focusin',stop,true);
      restoreRelated();
      return stop;
    }
    if(restore.current){restore.current=false;returnRow.current?.focus();return;}
    if(nextFocus.current){nextFocus.current=false;title.current?.focus();}
  },[audience,trail,current]);
  return <section className="card stack techbase-tree" aria-labelledby="techbase-tree-title">
    <style>{`
      .techbase-tree { min-width:0 }
      .techbase-tree-path,.techbase-tree-pages { display:flex;flex-wrap:wrap;gap:.45rem;align-items:center }
      .techbase-tree-options { display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:.5rem }
      .techbase-tree-options button { min-width:0;min-height:44px;text-align:left;justify-content:flex-start;white-space:normal;overflow-wrap:anywhere }
      .techbase-tree-reading { min-width:0 }
      .techbase-tree-reading .techbase-document { min-width:0 }
      @media(min-width:1050px) {
        .techbase-tree-layout:has(.techbase-tree-reading) { display:grid;grid-template-columns:minmax(12rem,1fr) minmax(0,3fr);gap:1rem;align-items:start }
        .techbase-tree-layout:has(.techbase-tree-reading) .techbase-tree-options { grid-template-columns:1fr }
      }
      @media(max-width:1049px) { .techbase-tree-layout.has-reader .techbase-tree-options,.techbase-tree-layout.has-reader .techbase-tree-pages { display:none } }
      @media(max-width:600px) { .techbase-tree-options { grid-template-columns:1fr } }
    `}</style>
    <nav className="techbase-tree-path" aria-label="Путь по каталогу">
      <button type="button" className="btn ghost small" onClick={()=>move([])}>Каталог</button>
      {trail.map((n,i)=><button type="button" key={n.index} className="btn ghost small"
        aria-current={i===trail.length-1?'location':undefined} onClick={()=>move(trail.slice(0,i+1))}>{n.label}</button>)}
    </nav>
    <h3 id="techbase-tree-title" ref={title} tabIndex={-1}>{current?'Карточка материала':stages[depth]}</h3>
    <div className={'techbase-tree-layout'+(current?' has-reader':'')}>
      <div className="stack">
        <div className="techbase-tree-options">
          {depth<stages.length-1?options.slice(start,start+size).map(n=><button type="button"
            className="btn ghost" key={n.key} onClick={()=>move([...trail,n])}>{n.label}</button>):
            materials.slice(start,start+size).map(l=><button type="button" className="btn ghost"
              ref={returnKey.current===l.id+'/'+l.version?returnRow:undefined}
              key={l.id+'/'+l.version} aria-pressed={current?.id===l.id&&current.version===l.version}
              onClick={()=>{returnKey.current=l.id+'/'+l.version;nextFocus.current=true;setSection('overview');setSelected(l);}}>
              <span>{l.title}{l.yearUnconfirmed&&<small style={{display:'block'}} className="note">Применимость к {year} году не подтверждена</small>}</span></button>)}
        </div>
        {maxPage>0&&<div className="techbase-tree-pages" aria-label="Страницы каталога">
          <button type="button" className="btn ghost small" disabled={activePage===0} onClick={()=>setPage(activePage-1)}>Предыдущая</button>
          <span className="note" role="status">{activePage+1} / {maxPage+1}</span>
          <button type="button" className="btn ghost small" disabled={activePage===maxPage} onClick={()=>setPage(activePage+1)}>Следующая</button>
        </div>}
      </div>
      {current&&<section ref={reader} className="stack techbase-tree-reading" aria-label="Чтение выбранного материала">
        <div className="techbase-tree-path">
          <button type="button" className="btn ghost small" onClick={()=>{const index=materials.findIndex(l=>l.id===current.id&&l.version===current.version);
            if(index>=0)setPage(Math.floor(index/size));restore.current=true;setSelected(null);setSection('overview');}}>К списку раздела</button>
          <a ref={fullPageLink} className="btn ghost small" href={techMaterialPath(audience,current.id,current.version)!}
            onClick={openFullPage}>Открыть отдельной страницей</a>
        </div>
        {current.yearUnconfirmed&&<p className="note" data-year-applicability="unconfirmed"><strong>Применимость к {year} году не подтверждена.</strong> Сверьте маркировку и комплектацию.</p>}
        <TechMaterialVersion key={current.id+'/'+current.version} audience={audience}
          id={current.id} version={current.version} embedded section={section} onSectionChange={setSection} onRelatedMaterialOpen={openFullPage}/>
      </section>}
    </div>
    {!count&&<p role="status" className="note">В этом разделе пока нет подтверждённых материалов.</p>}
  </section>;
}
