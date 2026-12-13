/** Browser focus scrolling can leave a search box behind fixed navigation in landscape. */
export function keepPartnerSearchVisible(input:HTMLInputElement){
  if(!window.matchMedia('(max-width: 899px) and (max-height: 480px)').matches)return;
  window.requestAnimationFrame(()=>{
    if(document.activeElement!==input||!input.isConnected||!input.getClientRects().length)return;
    const b=input.getBoundingClientRect();
    const obstructed=[...document.querySelectorAll<HTMLElement>('header.top, nav.tabbar')].some(el=>{
      const {position,visibility}=getComputedStyle(el);
      if((position!=='fixed'&&position!=='sticky')||visibility==='hidden'||!el.getClientRects().length)return false;
      const r=el.getBoundingClientRect();
      return b.left<r.right&&b.right>r.left&&b.top<r.bottom&&b.bottom>r.top;
    });
    if(obstructed||b.top<0||b.bottom>window.innerHeight)input.scrollIntoView({block:'center',behavior:'instant'});
  });
}
