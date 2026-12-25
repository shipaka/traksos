import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { readPartnerMapReturn, rememberPartnerMapReturn, clearPartnerMapReturn, mapSpecialty, type MapSpecialty } from './partnerMapReturn20261210.ts';
import { geographicCenter, mustExpandCluster } from './partnerNetworkGeometry20261123.ts';
import './partnerNetworkMap20261123.css';

type PartnerPoint={id:string;kind:'service';name:string;lat:number;lng:number};
function samePartner(a:PartnerPoint,b:PartnerPoint){
  return a.id===b.id && a.kind===b.kind && a.name===b.name &&
    a.lat===b.lat && a.lng===b.lng;
}
type View={lat:number;lng:number;zoom:number};
type Cluster={key:string;x:number;y:number;members:PartnerPoint[]};
const TILE=256;
const MIN_ZOOM=2;
const MAX_ZOOM=12;
function clamp(value:number,min:number,max:number){return Math.min(max,Math.max(min,value));}
function world(lat:number,lng:number,zoom:number){
  const scale=TILE*2**zoom;
  const latitude=clamp(lat,-85.05,85.05)*Math.PI/180;
  return {x:(lng+180)/360*scale,
    y:(1-Math.log(Math.tan(Math.PI/4+latitude/2))/Math.PI)/2*scale};
}
function unproject(x:number,y:number,zoom:number){
  const s=TILE*2**zoom;
  return {lng:((x/s*360%360+360)%360)-180,
    lat:180/Math.PI*Math.atan(Math.sinh(Math.PI*(1-2*y/s)))};
}
function pointInViewport(p:PartnerPoint,v:View,width:number,height:number){
  const center=world(v.lat,v.lng,v.zoom),point=world(p.lat,p.lng,v.zoom);
  const length=TILE*2**v.zoom;
  let dx=point.x-center.x;
  if(dx>length/2)dx-=length;
  if(dx< -length/2)dx+=length;
  return {x:width/2+dx,y:height/2+(point.y-center.y)};
}
function tileSet(view:View,width:number,height:number){
  const c=world(view.lat,view.lng,view.zoom);
  const minX=Math.floor((c.x-width/2)/TILE)-1,maxX=Math.floor((c.x+width/2)/TILE)+1;
  const minY=Math.max(0,Math.floor((c.y-height/2)/TILE)-1);
  const maxY=Math.min(2**view.zoom-1,Math.floor((c.y+height/2)/TILE)+1);
  const max=2**view.zoom;
  const result:{key:string;src:string;left:number;top:number}[]=[];
  for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
    const wrapped=((x%max)+max)%max;
    result.push({key:x+':'+y,src:'https://tile.openstreetmap.org/'+view.zoom+'/'+wrapped+'/'+y+'.png',
      left:Math.round(x*TILE-c.x+width/2),top:Math.round(y*TILE-c.y+height/2)});
  }
  return result;
}
function clusterPoints(points:PartnerPoint[],v:View,width:number,height:number):Cluster[]{
  const buckets=new Map<string,Cluster>();
  const cell=54;
  for(const p of points){
    const pos=pointInViewport(p,v,width,height);
    if(pos.x< -35||pos.x>width+35||pos.y< -35||pos.y>height+35)continue;
    const cx=Math.floor(pos.x/cell),cy=Math.floor(pos.y/cell),key=cx+':'+cy;
    const old=buckets.get(key);
    if(old){old.members.push(p);old.x=(old.x*(old.members.length-1)+pos.x)/old.members.length;
      old.y=(old.y*(old.members.length-1)+pos.y)/old.members.length;}
    else buckets.set(key,{key,x:pos.x,y:pos.y,members:[p]});
  }
  return [...buckets.values()];
}
export function PartnerNetworkMap({onClose}:{onClose:()=>void}){
  const [resume]=useState(readPartnerMapReturn);
  const resumePending=useRef(resume);
  useLayoutEffect(()=>{clearPartnerMapReturn();},[]);
  const [view,setView]=useState<View>({lat:60,lng:93,zoom:3});
  const [size,setSize]=useState({width:850,height:490});
  const [points,setPoints]=useState<PartnerPoint[]>([]);
  const [state,setState]=useState<'loading'|'ready'|'error'>('loading');
  // Expose an explicit retry after a transient API failure; no fake pins.
  const [retryCount,setRetryCount]=useState(0);
  const [partialFeed,setPartialFeed]=useState(false);
  const [clusterMoved,setClusterMoved]=useState(false);
  const refreshFeed=useRef<(()=>void)|null>(null);
  const partialRetry=useRef<HTMLButtonElement|null>(null);
  const restoreAfterPartial=useRef(false);
  const feedErrorRetry=useRef<HTMLButtonElement|null>(null);
  const [selected,setSelected]=useState<PartnerPoint|null>(null);
  const [partnerListOpen,setPartnerListOpen]=useState(false);
  const [partnerQuery,setPartnerQuery]=useState(resume?.query??'');
  const [need,setNeed]=useState<MapSpecialty>(resume?.need??'');
  const filterScope=useRef(need);
  const partnerListTrigger=useRef<HTMLButtonElement|null>(null);
  const partnerListSearch=useRef<HTMLInputElement|null>(null);
  const selectedFromList=useRef<string|null>(null);
  const listResultFocus=useRef<string|null>(null);
  const focusedResultBeforeRefresh=useRef<string|null>(null);
  const directory=useRef<HTMLElement|null>(null);
  const normalize=(value:string)=>value.toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[-‐‑‒–—−\s]+/g,' ').trim();
  const filteredPartners=useMemo(()=>{
    const q=normalize(partnerQuery);
    return points.filter(p=>normalize(p.name).includes(q))
      .sort((a,b)=>a.name.localeCompare(b.name,'ru')||a.id.localeCompare(b.id));
  },[points,partnerQuery]);
  useLayoutEffect(()=>{if(partnerListOpen){const id=listResultFocus.current;listResultFocus.current=null;const target=id?[...document.querySelectorAll<HTMLButtonElement>('[data-partner-list-id]')].find(el=>el.dataset.partnerListId===id):null;(target??partnerListSearch.current)?.focus();}},[partnerListOpen]);
  // A successful refresh may remove the only matching row without
  // closing the directory. Never leave keyboard focus on the page body.
  useLayoutEffect(()=>{
    const id=focusedResultBeforeRefresh.current;
    focusedResultBeforeRefresh.current=null;
    if(!id||!partnerListOpen||state!=='ready'||!points.length)return;
    if(!filteredPartners.some(p=>p.id===id)&&document.activeElement===document.body)
      partnerListSearch.current?.focus();
  },[points,filteredPartners,partnerListOpen,state]);
  const [expandedCluster,setExpandedCluster]=useState<Cluster|null>(null);
  const clusterTrigger=useRef<HTMLButtonElement|null>(null);
  const selectedTrigger=useRef<HTMLButtonElement|null>(null);
  const focusNewCluster=useRef(false);
  const firstClusterOption=useRef<HTMLButtonElement|null>(null);
  const selectedDismiss=useRef<HTMLButtonElement|null>(null);
  const selectedId=selected?.id;
  useLayoutEffect(()=>{if(selectedId)selectedDismiss.current?.focus();},[selectedId]);
  // Moving focus into a list makes its choices reachable immediately, even
  // when many other markers precede the expanded cluster in Tab order.
  useLayoutEffect(()=>{
    // Updated names are not a new opening: keyed rows keep their own focus.
    if(!expandedCluster||!focusNewCluster.current)return;
    focusNewCluster.current=false;
    firstClusterOption.current?.focus({preventScroll:true});
  },[expandedCluster]);
  const modal=useRef<HTMLElement|null>(null);
  const surface=useRef<HTMLDivElement|null>(null);
  const attribution=useRef<HTMLDivElement|null>(null);
  // The actual warning footer can wrap to several lines on a narrow phone.
  // Reserve its measured height, not a viewport-specific pixel estimate.
  useLayoutEffect(()=>{
    const area=surface.current,footer=attribution.current;
    if(!area||!footer)return;
    const update=()=>area.style.setProperty('--tr-network-footer-height',Math.ceil(footer.getBoundingClientRect().height)+'px');
    update();
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(update);
    observer?.observe(footer);
    window.addEventListener('resize',update);
    return ()=>{observer?.disconnect();window.removeEventListener('resize',update);};
  },[]);
  useLayoutEffect(()=>{
    if(surface.current&&attribution.current)surface.current.style.setProperty('--tr-network-footer-height',Math.ceil(attribution.current.getBoundingClientRect().height)+'px');
  });
  const closeRef=useRef<HTMLButtonElement|null>(null);
  useLayoutEffect(()=>{
    if(!partialFeed&&restoreAfterPartial.current){
      restoreAfterPartial.current=false;
      if(document.activeElement!==document.body)return;
      (state==='error'?feedErrorRetry.current:partnerListOpen?partnerListSearch.current:selectedId?selectedDismiss.current:(partnerListTrigger.current??closeRef.current))?.focus();
    }
  },[partialFeed,partnerListOpen,selectedId,state]);
  useLayoutEffect(()=>{
    if(!expandedCluster)return;
    const members=expandedCluster.members.map(p=>points.find(next=>next.id===p.id));
    const removed=members.some(p=>!p);
    const moved=members.some((p,i)=>p&&(p.lat!==expandedCluster.members[i].lat||p.lng!==expandedCluster.members[i].lng));
    if(removed||moved){
      const hadClusterFocus=!!document.activeElement?.closest('[aria-label="Выбрать СТО из группы"]');
      if(moved)setClusterMoved(true);
      setExpandedCluster(null);
      if(hadClusterFocus)requestAnimationFrame(()=>{(partnerListTrigger.current??closeRef.current)?.focus();});
      return;
    }
    const fresh=clusterPoints(points,view,size.width,size.height).find(g=>g.key===expandedCluster.key);
    const safe=fresh?.members??members.filter((p):p is PartnerPoint=>!!p);
    if(safe.length!==expandedCluster.members.length||!safe.every((p,i)=>samePartner(p,expandedCluster.members[i])))
      setExpandedCluster({...expandedCluster,members:safe});
  },[points,expandedCluster,view,size]);
  useLayoutEffect(()=>{
    if(partnerListOpen && (state!=='ready'||points.length===0)){
      setPartnerListOpen(false);
      closeRef.current?.focus();
    }
  },[partnerListOpen,state,points.length]);
  // When consent is revoked while a details panel/cluster list owns focus,
  // its focused control unmounts. Move focus to a still-present modal control.
  // Ordinary voluntary close continues to restore focus to the map marker.
  const revokedPanelFocus=useRef(false);
  useLayoutEffect(()=>{
    if(revokedPanelFocus.current && !selected && !expandedCluster){
      revokedPanelFocus.current=false;
      closeRef.current?.focus();
    }
  },[selected,expandedCluster]);
  const drag=useRef<{x:number;y:number;pointerId:number;view:View}|null>(null);
  function restoreMarkerFocus(marker:HTMLButtonElement|null){
    const origin=document.activeElement;
    requestAnimationFrame(()=>{
      const now=document.activeElement;
      if(!modal.current?.isConnected||now&&now!==document.body&&now!==origin)return;
      const clipped=marker?.classList.contains('tr-network-marker')&&marker.getAttribute('aria-hidden')==='true';
      (marker?.isConnected&&marker.tabIndex>=0&&marker.getClientRects().length?marker:clipped?surface.current:closeRef.current)?.focus({preventScroll:true});
    });
  }
  function changeSpecialty(value:unknown){
    const next=mapSpecialty(value);
    if(next===filterScope.current)return;
    filterScope.current=next;
    resumePending.current=null;
    selectedFromList.current=null;
    focusNewCluster.current=false;
    setNeed(next);setPoints([]);setSelected(null);setExpandedCluster(null);
    setPartnerListOpen(false);setPartialFeed(false);setClusterMoved(false);setState('loading');
  }
  function dismissPartnerList(){
    setPartnerListOpen(false);
    restoreMarkerFocus(partnerListTrigger.current);
  }
  function selectListedPartner(p:PartnerPoint){
    selectedFromList.current=p.id;
    selectedTrigger.current=partnerListTrigger.current;
    setPartnerListOpen(false);
    setExpandedCluster(null);
    setView({lat:clamp(p.lat,-85.05,85.05),lng:p.lng,zoom:8});
    setSelected(p);
  }
  function dismissSelected(){
    setSelected(null);
    if(selectedFromList.current&&state==='ready'&&points.length){listResultFocus.current=selectedFromList.current;selectedFromList.current=null;setPartnerListOpen(true);return;}
    selectedFromList.current=null;
    restoreMarkerFocus(selectedTrigger.current);
  }

  useEffect(()=>{
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    closeRef.current?.focus();
    return ()=>{document.body.style.overflow=previous;};
  },[]);
  // Keep Escape scoped: first close a list/card, then close the map itself.
  // Do not re-focus the modal's Close button on every map state update.
  useEffect(()=>{
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){
        event.preventDefault();
        if(partnerListOpen){
          dismissPartnerList();
        }else if(expandedCluster){
          setExpandedCluster(null);
          restoreMarkerFocus(clusterTrigger.current);
        }else if(selected){
          dismissSelected();
        }else onClose();
        return;
      }
      if(event.key==='Tab' && modal.current){
        const nodes=[...modal.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),[tabindex="0"]'
        )].filter(node=>node.tabIndex>=0&&node.getClientRects().length);
        if(!nodes.length)return;
        const first=nodes[0],last=nodes[nodes.length-1];
        if(event.shiftKey && document.activeElement===first){event.preventDefault();last.focus();}
        else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first.focus();}
      }
    };
    document.addEventListener('keydown',onKey);
    return ()=>document.removeEventListener('keydown',onKey);
  },[onClose,selected,expandedCluster,partnerListOpen]);
  useEffect(()=>{
    let current:AbortController|null=null;
    let deadline:number|undefined;
    setState('loading');
    const fail=()=>{
      if(partialRetry.current&&document.activeElement===partialRetry.current)restoreAfterPartial.current=true;
      if(modal.current?.contains(document.activeElement)&&document.activeElement?.closest('.tr-network-partner,.tr-network-cluster-list,.tr-network-retry,.tr-network-list-trigger'))requestAnimationFrame(()=>closeRef.current?.focus());
      selectedFromList.current=null;
      setState('error');
      setPartialFeed(false);
      setPoints([]);
      setSelected(null);
      setExpandedCluster(null);
    };
    // A partner can withdraw public-map consent while a visitor keeps this
    // modal open. Re-fetch verified data on return to the tab and periodically;
    // never leave a revoked point or its cached partner card on the screen.
    const refresh=()=>{
      window.clearTimeout(deadline);
      current?.abort();
      const controller=new AbortController();
      current=controller;
      const timer=window.setTimeout(()=>{
        if(current!==controller||controller.signal.aborted||filterScope.current!==need)return;
        controller.abort();
        fail();
      },10_000);
      deadline=timer;
      fetch('/api/public/partner-map'+(need?'?need='+encodeURIComponent(need):''),{cache:'no-store',signal:controller.signal})
        .then(async res=>{
          if(!res.ok)throw Error('http '+res.status);
          const data=await res.json();
          if(data?.source!=='verified_stationary_opt_in' || !Array.isArray(data?.points) || (need?data.need!==need:data.need!==undefined))
            throw Error('public map contract mismatch');
          const safe:PartnerPoint[]=data.points.filter((p:any)=>
            p&&p.kind==='service'&&typeof p.name==='string'&&p.name.trim()!==''&&
            typeof p.id==='string'&&p.id.trim()!==''&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&
            Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180&&!(p.lat===0&&p.lng===0));
          if(controller.signal.aborted||current!==controller||filterScope.current!==need)return;
          const incomplete=safe.length!==data.points.length;
          if(!incomplete&&partialRetry.current&&document.activeElement===partialRetry.current)restoreAfterPartial.current=true;
          setPartialFeed(incomplete);
          if(incomplete&&safe.length===0){throw Error('No valid points in a non-empty feed');}
          const active=document.activeElement;
          focusedResultBeforeRefresh.current=active instanceof HTMLElement&&directory.current?.contains(active)
            ?active.dataset.partnerListId??null:null;
          setPoints(safe);
          const intent=resumePending.current;
          if(intent){
            resumePending.current=null;
            const fresh=safe.find(p=>p.id===intent.id);
            if(fresh){
              setView(intent.view);
              selectedFromList.current=intent.fromList?fresh.id:null;
              setSelected(fresh);
            }else if(intent.fromList&&safe.length){setPartnerListOpen(true);}
          }
          // Keep React state identity when verified data did not change.
          // Replacing the selected object on every focus/interval refresh
          // would re-focus its close button while the user clicks a link.
          setSelected(old=>{
            if(!old)return null;
            const fresh=safe.find(p=>p.id===old.id);
            if(!fresh){
              revokedPanelFocus.current=true; // consent was withdrawn
              selectedFromList.current=null;
              return null;
            }
            return samePartner(old,fresh)?old:fresh;
          });
          setState('ready');
        }).catch(()=>{
          if(controller.signal.aborted||current!==controller||filterScope.current!==need)return;
          fail();
        }).finally(()=>window.clearTimeout(timer));
    };
    refreshFeed.current=refresh;
    refresh();
    const onReturn=()=>{if(!document.hidden)refresh();};
    window.addEventListener('focus',onReturn);
    document.addEventListener('visibilitychange',onReturn);
    const interval=window.setInterval(()=>{if(!document.hidden)refresh();},60_000);
    return ()=>{
      refreshFeed.current=null;
      window.clearTimeout(deadline);
      window.clearInterval(interval);
      window.removeEventListener('focus',onReturn);
      document.removeEventListener('visibilitychange',onReturn);
      current?.abort();
    };
  },[retryCount,need]);
  useEffect(()=>{
    const update=()=>{
      if(surface.current){
        setSize({width:surface.current.clientWidth,height:surface.current.clientHeight});
      }
    };
    update();
    const ob=typeof ResizeObserver==='undefined'?null:new ResizeObserver(update);
    if(surface.current)ob?.observe(surface.current);
    window.addEventListener('resize',update);
    return ()=>{ob?.disconnect();window.removeEventListener('resize',update);};
  },[]);
  const tiles=useMemo(()=>tileSet(view,size.width,size.height),[view,size]);
  const [tileFailure,setTileFailure]=useState<'none'|'partial'|'unavailable'>('none');
  const [tileAttempt,setTileAttempt]=useState<{generation:number;attempts:Map<string,number>}>({generation:0,attempts:new Map()});
  const [retryingTiles,setRetryingTiles]=useState(false);
  const retryTileButton=useRef<HTMLButtonElement|null>(null);
  const restoreTileFocus=useRef(false);
  // Inspect only tiles intersecting this viewport, not prefetch margins.
  function visibleTiles(){
    const node=surface.current;
    return node?[...node.querySelectorAll<HTMLImageElement>('.tr-network-tiles img')]
      .filter(img=>{
        const left=Number.parseFloat(img.style.left),top=Number.parseFloat(img.style.top);
        return left<node.clientWidth&&left+TILE>0&&top<node.clientHeight&&top+TILE>0;
      }):[];
  }
  function refreshTileFailure(){
    const visible=visibleTiles();
    const pending=visible.some(img=>img.dataset.retrying==='true');
    const failed=visible.filter(img=>img.dataset.failed==='true'||img.dataset.retrying==='true').length;
    if(failed===0&&document.activeElement===retryTileButton.current)restoreTileFocus.current=true;
    setRetryingTiles(pending);
    setTileFailure(failed===0?'none':failed===visible.length?'unavailable':'partial');
  }
  useLayoutEffect(refreshTileFailure,[tiles,tileAttempt]);
  useLayoutEffect(()=>{
    if(tileFailure!=='none'||!restoreTileFocus.current)return;
    restoreTileFocus.current=false;
    if(document.activeElement!==document.body)return;
    (partnerListOpen?partnerListSearch.current:surface.current)?.focus({preventScroll:true});
  },[tileFailure,partnerListOpen]);
  function retryFailedTiles(){
    if(retryingTiles)return;
    const ids=visibleTiles().filter(img=>img.dataset.failed==='true').map(img=>img.dataset.tileId!);
    if(!ids.length)return;
    setTileAttempt(previous=>{
      const generation=previous.generation+1, attempts=new Map(previous.attempts);
      ids.forEach(id=>attempts.set(id,generation));
      return {generation,attempts};
    });
  }
  const clusters=useMemo(()=>clusterPoints(points,view,size.width,size.height),[points,view,size]);
  // Clustering intentionally keeps a 35px margin for partly visible pins.
  // A fully clipped button is nevertheless not a keyboard or AT target.
  useLayoutEffect(()=>{
    const node=surface.current;
    if(!node)return;
    const area=node.getBoundingClientRect();
    const left=area.left+node.clientLeft,top=area.top+node.clientTop;
    const right=left+node.clientWidth,bottom=top+node.clientHeight;
    for(const marker of node.querySelectorAll<HTMLButtonElement>('.tr-network-marker')){
      const rect=marker.getBoundingClientRect();
      const visible=rect.width>0&&rect.height>0&&rect.right>left&&rect.left<right&&rect.bottom>top&&rect.top<bottom;
      if(!visible&&document.activeElement===marker)node.focus({preventScroll:true});
      marker.tabIndex=visible?0:-1;
      if(visible)marker.removeAttribute('aria-hidden');
      else marker.setAttribute('aria-hidden','true');
    }
  });
  const clusterZoomFocus=useRef<{trigger:HTMLButtonElement;members:Set<string>;zoom:number}|null>(null);
  useLayoutEffect(()=>{
    const request=clusterZoomFocus.current;
    if(!request||request.zoom!==view.zoom)return;
    clusterZoomFocus.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==request.trigger)return;
    // The old grid cell can vanish or be reused for a different position;
    // restore to the first visible descendant of the activated group in Tab order.
    const candidate=clusters.find(group=>
      group.x>=0&&group.x<=size.width&&group.y>=0&&group.y<=size.height&&
      group.members.some(member=>request.members.has(member.id)));
    const buttons=surface.current?.querySelectorAll<HTMLButtonElement>('[data-partner-cluster-key]');
    const target=candidate&&buttons
      ?Array.from(buttons).find(button=>button.dataset.partnerClusterKey===candidate.key):undefined;
    (target&&target.tabIndex>=0?target:surface.current)?.focus({preventScroll:true});
  },[clusters,view.zoom,size]);
  function pan(px:number,py:number){
    setView(v=>{
      const p=world(v.lat,v.lng,v.zoom);
      const next=unproject(p.x+px,p.y+py,v.zoom);
      return {...v,lat:clamp(next.lat,-82,82),lng:next.lng};
    });
  }
  function zoom(delta:number){
    setExpandedCluster(null);
    const next=clamp(view.zoom+delta,MIN_ZOOM,MAX_ZOOM);
    if(next===MIN_ZOOM||next===MAX_ZOOM)surface.current?.focus();
    setView(v=>({...v,zoom:clamp(v.zoom+delta,MIN_ZOOM,MAX_ZOOM)}));
  }
  return <div className="tr-network-backdrop" role="presentation"
    onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <section className="tr-network-dialog" ref={modal} role="dialog"
      aria-modal="true" aria-labelledby="tr-network-title">
      <header className="tr-network-heading">
        <div><b id="tr-network-title">Карта партнёров TrakSOS</b>
          <small>Только подтвердившие адрес СТО, добровольно разрешившие публикацию</small>
          <select className="tr-network-specialty" aria-label="Специализация СТО" value={need} onChange={event=>changeSpecialty(event.target.value)}>
            <option value="">Все специализации</option>
            <option value="refrigeration">Рефрижераторы и холодильные установки</option>
            <option value="truck_wash">Грузовая автомойка</option>
          </select></div>
        <button type="button" className="tr-network-close" ref={closeRef} onClick={onClose}
          aria-label="Закрыть карту">✕ <span>Закрыть</span></button>
      </header>
      <div className="tr-network-viewport" ref={surface} data-basemap-warning={state==='ready'&&tileFailure!=='none'} aria-label="Интерактивная карта подтверждённых партнёров"
        onScroll={event=>{
          // Older engines treat overflow:hidden as programmatically scrollable.
          // A focused control must not shift the map or relabel its marker bounds.
          const node=event.currentTarget;
          if(event.target===node&&(node.scrollLeft||node.scrollTop)){node.scrollLeft=0;node.scrollTop=0;}
        }}
        onPointerDown={event=>{
          // Capturing a pointer for panning must never steal a click from
          // the verified partner's login link, zoom buttons or detail panels.
          // Pointer capture otherwise retargets the matching pointerup/click
          // to the map viewport instead of the interactive child.
          const target=event.target as HTMLElement;
          if(partnerListOpen || event.button!==0 || !event.isPrimary ||
             target.closest('button,a,input,select,textarea,[role="button"],[contenteditable="true"],.tr-network-partner,.tr-network-cluster-list,.tr-network-zoom,.tr-network-notice,.tr-network-attribution'))return;
          drag.current={x:event.clientX,y:event.clientY,pointerId:event.pointerId,view};
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event=>{
          // A second touch may cross the viewport during a one-finger pan.
          // Only the captured primary pointer can move this map: otherwise
          // a two-finger gesture jumps to unrelated world coordinates.
          const d=drag.current;if(!d || d.pointerId!==event.pointerId)return;
          const c=world(d.view.lat,d.view.lng,d.view.zoom);
          const next=unproject(c.x-(event.clientX-d.x),c.y-(event.clientY-d.y),d.view.zoom);
          setView({...d.view,lat:clamp(next.lat,-82,82),lng:next.lng});
        }}
        onPointerUp={event=>{
          if(drag.current?.pointerId!==event.pointerId)return;
          drag.current=null;
          if(event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={event=>{if(drag.current?.pointerId===event.pointerId)drag.current=null;}}
        onLostPointerCapture={event=>{if(drag.current?.pointerId===event.pointerId)drag.current=null;}}
        onKeyDown={event=>{
          if(partnerListOpen||event.target!==event.currentTarget)return;
          if(event.key==='ArrowLeft'){pan(-95,0);event.preventDefault();}
          if(event.key==='ArrowRight'){pan(95,0);event.preventDefault();}
          if(event.key==='ArrowUp'){pan(0,-95);event.preventDefault();}
          if(event.key==='ArrowDown'){pan(0,95);event.preventDefault();}
        }} tabIndex={partnerListOpen?-1:0}>
        <div className="tr-network-tiles" aria-hidden="true">
          {tiles.map(t=>{
            const id=t.key+':'+t.src, attempt=tileAttempt.attempts.get(id);
            return <img key={id+(attempt?':'+attempt:'')} data-tile-id={id}
              src={t.src} alt="" loading={attempt?'eager':'lazy'} draggable={false}
            ref={img=>{
              if(!img)return;
              if(attempt&&img.dataset.ready===undefined&&img.dataset.failed===undefined)img.dataset.retrying='true';
              if(img.complete){
                if(img.naturalWidth>0){img.dataset.ready='true';delete img.dataset.failed;delete img.dataset.retrying;}
                else if(img.currentSrc){img.dataset.failed='true';delete img.dataset.ready;delete img.dataset.retrying;}
              }
            }}
            onLoad={event=>{
              event.currentTarget.dataset.ready='true';delete event.currentTarget.dataset.failed;delete event.currentTarget.dataset.retrying;
              refreshTileFailure();
            }}
            onError={event=>{
              event.currentTarget.dataset.failed='true';delete event.currentTarget.dataset.ready;delete event.currentTarget.dataset.retrying;
              refreshTileFailure();
            }}
            style={{left:t.left,top:t.top}}/>;
          })}
        </div>
        <div className="tr-network-zoom" aria-label="Масштаб карты" hidden={partnerListOpen}>
          <span role="status" className="note">{view.zoom===MIN_ZOOM?'Минимальный масштаб':view.zoom===MAX_ZOOM?'Максимальный масштаб':''}</span>
          <button type="button" aria-label="Приблизить карту" disabled={view.zoom===MAX_ZOOM} onClick={()=>zoom(1)}>+</button>
          <button type="button" aria-label="Отдалить карту" disabled={view.zoom===MIN_ZOOM} onClick={()=>zoom(-1)}>−</button>
          <button type="button" aria-label="Показать Россию" title="Показать Россию и сбросить поиск" onClick={()=>{setPartnerQuery('');selectedFromList.current=null;setView({lat:60,lng:93,zoom:3});setPartnerListOpen(false);setSelected(null);setExpandedCluster(null);}}>Россия</button>
        </div>
        {state==='ready'&&points.length>0&&<button type="button" className="tr-network-list-trigger"
          ref={partnerListTrigger} hidden={partnerListOpen||!!selected||!!expandedCluster}
          aria-expanded={partnerListOpen} aria-controls={partnerListOpen?'tr-network-partner-directory':undefined}
          onClick={()=>{if(partnerListOpen){dismissPartnerList();return;}
            setPartnerListOpen(true);}}>
          Показать партнёров ({points.length})
        </button>}
        {partnerListOpen&&state==='ready'&&points.length>0&&
          <aside ref={directory} id="tr-network-partner-directory" className="tr-network-cluster-list tr-network-partner-list"
            role="group" aria-label="Список подтверждённых СТО">
            <div className="tr-network-cluster-head"><b>Подтверждённые СТО</b>
              <button type="button" aria-label="Скрыть список СТО" onClick={dismissPartnerList}>✕</button>
            </div>
            <label className="tr-network-list-search"><span>Поиск по названию</span>
              <input ref={partnerListSearch} type="search" value={partnerQuery}
                onChange={event=>setPartnerQuery(event.target.value)} />
            </label>
            <span className="tr-network-list-count" aria-live="polite">Найдено: {filteredPartners.length}</span>
            <div className="tr-network-cluster-options">
              {filteredPartners.map(p=><button type="button" key={p.id} data-partner-list-id={p.id}
                onClick={()=>selectListedPartner(p)}>{p.name}</button>)}
              {!filteredPartners.length&&<small>СТО с таким названием не найдены.</small>}
            </div>
          </aside>}
        {!partnerListOpen&&clusters.map(cluster=><button key={cluster.key} type="button" data-partner-cluster-key={cluster.key}
          className={'tr-network-marker'+(cluster.members.length>1?' is-cluster':'')}
          style={{left:cluster.x,top:cluster.y}}
          aria-label={cluster.members.length>1
            ?'Показать '+cluster.members.length+' партнёров поблизости'
            :'СТО '+cluster.members[0].name}
          title={cluster.members.length>1
            ?'Проверенных СТО: '+cluster.members.length:cluster.members[0].name}
          onClick={event=>{
            selectedFromList.current=null;
            setPartnerListOpen(false);
            setClusterMoved(false);
            if(cluster.members.length>1){
              if(mustExpandCluster(cluster.members,view.zoom,MAX_ZOOM)){
                clusterTrigger.current=event.currentTarget;
                focusNewCluster.current=true;
                setExpandedCluster(cluster);
                setSelected(null);
              }else{
                const center=geographicCenter(cluster.members);
                const nextZoom=clamp(view.zoom+2,MIN_ZOOM,MAX_ZOOM);
                if(event.detail===0&&document.activeElement===event.currentTarget)clusterZoomFocus.current={
                  trigger:event.currentTarget,members:new Set(cluster.members.map(member=>member.id)),zoom:nextZoom};
                setView({...center,zoom:nextZoom});
                setExpandedCluster(null);
                setSelected(null);
              }
            }else{
              selectedTrigger.current=event.currentTarget;
              setExpandedCluster(null);
              setSelected(cluster.members[0]);
            }
          }}>{cluster.members.length>1?cluster.members.length:'●'}</button>)}
        {expandedCluster&&<aside className="tr-network-cluster-list"
          role="group" aria-label="Выбрать СТО из группы">
          <div className="tr-network-cluster-head"><b>Партнёры в одной точке ({expandedCluster.members.length})</b>
            <button type="button" aria-label="Скрыть список партнёров" onClick={()=>{
              setExpandedCluster(null);
              restoreMarkerFocus(clusterTrigger.current);
            }}>✕</button></div>
          <div className="tr-network-cluster-options">
            {expandedCluster.members.map((p,index)=><button type="button" key={p.id}
              ref={index===0?firstClusterOption:undefined}
              onClick={()=>{selectedTrigger.current=clusterTrigger.current;
                setExpandedCluster(null);setSelected(p);}}>
              СТО {p.name}</button>)}
          </div>
        </aside>}
        {selected&&<aside className="tr-network-partner" aria-label="Карточка партнёра">
          <button type="button" ref={selectedDismiss} className="tr-network-dismiss" onClick={dismissSelected} aria-label="Скрыть карточку">✕</button>
          <b>{selected.name}</b><span>Проверенная стационарная СТО · партнёр сети</span>
          <small>Координаты опубликованы с согласия СТО. Наличие свободного времени уточняется при обращении.</small>
          <a href={'#/explore/sto/'+encodeURIComponent(selected.id)} onClick={event=>{
            if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
            rememberPartnerMapReturn({view,query:partnerQuery,id:selected.id,fromList:selectedFromList.current===selected.id,need});
            onClose();
          }}>Войти для выбора сервиса</a>
        </aside>}
        {state!=='ready'&&<div className="tr-network-notice" role="status">
          <span>{state==='loading'?'Получаем подтверждённые точки партнёров…'
            :'Данные сети временно недоступны. Не подставляем демонстрационные точки.'}</span>
          {state==='error'&&<button type="button" className="tr-network-retry" ref={feedErrorRetry}
            onClick={()=>{closeRef.current?.focus();setRetryCount(n=>n+1);}}>Повторить загрузку</button>}
        </div>}
        {state==='ready'&&points.length===0&&<div className="tr-network-notice" role="status">
          {need?'Нет подтверждённых СТО с выбранной специализацией на публичной карте. Выберите другую специализацию или все услуги.':'Пока нет СТО, разрешивших показывать проверенное местоположение на публичной карте. Мы расширяем партнёрскую сеть; декоративные точки за реальные не выдаём.'}
        </div>}
        <div ref={attribution} className="tr-network-attribution">
          {clusterMoved&&state==='ready'&&<span className="tr-network-tile-status" role="status">Расположение партнёров изменилось. Актуальные точки доступны на карте и в списке СТО.</span>}
          {partialFeed&&state==='ready'&&<div className="tr-network-feed-partial">
            <span role="status">Данные сети получены частично. Показаны только корректные точки.</span>
            <button ref={partialRetry} type="button" onClick={()=>refreshFeed.current?.()}>Повторить загрузку точек</button>
          </div>}
          {state==='ready'&&tileFailure!=='none'&&
            <div className="tr-network-feed-partial tr-network-basemap-retry">
              <span role="status" className="tr-network-tile-status">{retryingTiles?'Повторно загружаем подложку…':tileFailure==='unavailable'?'Подложка карты не загрузилась.':'Часть подложки карты не загрузилась.'}
                {points.length>0?' Список СТО доступен.':''}</span>
              <button type="button" ref={retryTileButton} aria-disabled={retryingTiles} onClick={retryFailedTiles}>Повторить загрузку карты</button>
            </div>}
          <span>Карта © OpenStreetMap contributors · <a className="tr-network-external-map"
            href="https://yandex.ru/maps/2/saint-petersburg/?ll=30.314130%2C59.938630&z=10"
            target="_blank" rel="noopener noreferrer"
            aria-label="Санкт-Петербург в Яндекс Картах, ориентир, не наличие исполнителей">Яндекс: СПб (ориентир) ↗</a></span>
          <span>жёлтые точки: подтверждённые СТО, не текущий GPS мастеров</span></div>
      </div>
    </section>
  </div>;
}
