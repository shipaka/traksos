// Native focus scrolling ignores the fixed mobile menu. Recheck the actual
// focused control after queue content shifts, without focusing a different item.
export function keepQueueControlVisible(target:HTMLElement){
  if(!target.matches(':focus-visible'))return;
  window.requestAnimationFrame(()=>{
    if(document.activeElement!==target||!target.isConnected||!target.getClientRects().length)return;
    const b=target.getBoundingClientRect();
    let top=0,bottom=window.innerHeight;
    for(const el of document.querySelectorAll<HTMLElement>('header.top, nav.tabbar')){
      const style=getComputedStyle(el),r=el.getBoundingClientRect();
      if(!['fixed','sticky'].includes(style.position)||style.visibility==='hidden'||r.height===0||
        b.left>=r.right||b.right<=r.left)continue;
      if(el.matches('header.top')&&r.top<=2)top=Math.max(top,r.bottom);
      else if(el.matches('nav.tabbar')&&r.bottom>window.innerHeight/2)bottom=Math.min(bottom,r.top);
    }
    if(bottom-top>16&&(b.top<top+8||b.bottom>bottom-8)){
      const inset=b.height>bottom-top-16 ? (b.top+b.bottom-top-bottom)/2
        : b.top<top+8 ? b.top-top-8 : b.bottom-bottom+8;
      window.scrollBy({top:inset,behavior:'instant'});
    }
  });
}
