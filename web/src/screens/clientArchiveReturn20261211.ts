// Navigation metadata only: stored on the current browser history entry.
export type ArchiveReturn = { account: string; href: string | null; top: number; y: number };
export const archiveReturnKey = 'traksosArchiveReturn20261211';
export function readArchiveReturn(state: unknown, account: string): ArchiveReturn | null {
  if (!state || typeof state !== 'object') return null;
  const entry = (state as Record<string, unknown>)[archiveReturnKey];
  if (!entry || typeof entry !== 'object') return null;
  const {account: owner, href, top, y} = entry as Partial<ArchiveReturn>;
  if (owner !== account || !account || account === 'guest' || (href !== null && (typeof href !== 'string'
      || !/^#\/(?:order|booking)\/[^/?#]+$/.test(href)))
      || typeof top !== 'number' || !Number.isFinite(top)
      || typeof y !== 'number' || !Number.isFinite(y) || y < 0) return null;
  return {account, href, top, y};
}
export function archiveReturnY(entry: ArchiveReturn, currentY: number, anchorTop: number | null): number {
  return Math.max(0, anchorTop === null ? entry.y : currentY + anchorTop - entry.top);
}

export const archiveEntryKey = 'traksosArchiveEntry20261211';
const archiveSessionKey = 'traksosArchiveScroll20261211';
const archiveToken = /^[a-f0-9-]{36}$/;
type Store = Pick<Storage,'getItem'|'setItem'>;

export function readArchiveEntry(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const token=(state as Record<string,unknown>)[archiveEntryKey];
  return typeof token==='string'&&archiveToken.test(token)?token:null;
}

function readPositions(store:Store): Record<string,unknown> {
  const raw:unknown=JSON.parse(store.getItem(archiveSessionKey)??'{}');
  return raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:{};
}

// A short-lived tab cache; no order contents or authentication material.
export function readArchiveTabReturn(store:Store, token:string, account:string): ArchiveReturn|null {
  if(!archiveToken.test(token))return null;
  try{return readArchiveReturn({[archiveReturnKey]:readPositions(store)[token]},account);}
  catch{return null;}
}
export function writeArchiveTabReturn(store:Store, token:string, position:ArchiveReturn) {
  if(!archiveToken.test(token)||!readArchiveReturn({[archiveReturnKey]:position},position.account))return;
  try {
    const entries=Object.entries(readPositions(store)).filter(([key])=>archiveToken.test(key)&&key!==token).slice(-11);
    store.setItem(archiveSessionKey,JSON.stringify(Object.fromEntries([...entries,[token,position]])));
  } catch {/* Leave the history-entry fallback alone. */}
}

// Once the archive is visible, a late claims response, font or banner can
// reflow rows after the first restore. Hold the same row through that short
// layout window; handing scroll back to the person takes precedence.
export function holdArchiveAnchor(main:HTMLElement,anchor:HTMLAnchorElement,top:number):()=>void {
  let active=true,frame=0,timer=0,sampler=0,observer:ResizeObserver|null=null;
  let pinnedY=window.scrollY;
  let documentTop=pinnedY+anchor.getBoundingClientRect().top;
  const events=['wheel','pointerdown','touchstart','keydown','pagehide','hashchange'] as const;
  function stop(){
    if(!active)return;
    active=false;
    observer?.disconnect();
    window.cancelAnimationFrame(frame);window.clearTimeout(timer);window.clearInterval(sampler);
    for(const event of events)window.removeEventListener(event,stop,true);
    window.removeEventListener('scroll',onScroll);
  }
  const current=()=>location.hash==='#/orders/history'&&main.isConnected&&main.contains(anchor);
  function onScroll(){
    if(!current()){stop();return;}
    const now=window.scrollY;
    const nextTop=now+anchor.getBoundingClientRect().top;
    // A move in an unchanged layout is a new scroll destination, including
    // a browser/assistive action without an accompanying pointer or key event.
    if(Math.abs(now-pinnedY)>2&&Math.abs(nextTop-documentTop)<1)stop();
  }
  function check(){
    frame=0;
    if(!active||!current()){stop();return;}
    const now=window.scrollY,rect=anchor.getBoundingClientRect();
    const nextTop=now+rect.top;
    if(Math.abs(now-pinnedY)>2&&Math.abs(nextTop-documentTop)<1){stop();return;}
    documentTop=nextTop;
    if(Math.abs(rect.top-top)>1&&now+rect.top-top>=0)
      window.scrollTo({top:now+rect.top-top,behavior:'instant'});
    pinnedY=window.scrollY;
  }
  const schedule=()=>{if(active&&!frame)frame=window.requestAnimationFrame(check);};
  if(typeof ResizeObserver!=='undefined'){
    observer=new ResizeObserver(schedule);
    observer.observe(main);observer.observe(document.body);
    const claims=main.querySelector('[aria-label="Мои претензии"]');
    if(claims)observer.observe(claims);
  }
  if(document.fonts?.status==='loading')void document.fonts.ready.then(schedule,()=>{});
  for(const event of events)window.addEventListener(event,stop,{capture:true,passive:true});
  window.addEventListener('scroll',onScroll,{passive:true});
  // A row can move even if the monitored boxes keep their total size.
  sampler=window.setInterval(schedule,64);
  timer=window.setTimeout(stop,1500);
  return stop;
}
