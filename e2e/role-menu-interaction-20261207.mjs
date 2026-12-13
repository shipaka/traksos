// Run inside the existing local, authenticated role visual sweep. No new routes or fixtures.
export async function verifyRoleMenuGeometry(page,role){
  const menu=page.locator('main.tr-mobile-menu-page');
  await page.locator('.tabbar a[href="#/menu"]').click();
  await menu.waitFor({state:'visible'});
  const sections=menu.locator('details.tr-mobile-menu-section');
  if(await sections.count()<2)throw Error(role+': missing role menu groups');
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    // Measure final geometry, not the enlarged bounding box of a rotating arrow.
    await sections.locator('.tr-mobile-menu-disclosure').evaluateAll(async nodes=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      await Promise.all(nodes.flatMap(el=>el.getAnimations()).map(animation=>animation.finished.catch(()=>{})));
    });
    const heads=await sections.locator('summary').evaluateAll(nodes=>nodes.map(el=>{
      const rect=el.getBoundingClientRect();
      const copy=el.querySelector('.tr-mobile-menu-section-copy').getBoundingClientRect();
      const arrow=el.querySelector('.tr-mobile-menu-disclosure').getBoundingClientRect();
      return {height:rect.height,left:rect.left,right:rect.right,
        copyRight:copy.right,arrowLeft:arrow.left,arrowRight:arrow.right,arrowWidth:arrow.width};
    }));
    if(heads.some(h=>h.height<44||h.left<0||h.right>width+1||
      h.arrowWidth<24||h.arrowWidth>26||h.copyRight>h.arrowLeft+1||h.arrowRight>h.right+1))
      throw Error(role+' '+width+'px menu heading collision '+JSON.stringify(heads));
    for(const section of await sections.all()){
      const summary=section.locator('summary');
      if(!await section.evaluate(el=>el.open)){
        await summary.click();
        if(!await section.evaluate(el=>el.open))throw Error(role+': section did not open');
      }
      const controls=section.locator('.tr-mobile-menu-links > :is(a,button)');
      const geometry=await controls.evaluateAll(nodes=>nodes.map(el=>{
        const r=el.getBoundingClientRect();
        const text=el.querySelector('span:first-child');
        const t=text?.getBoundingClientRect();
        const arrow=el.querySelector('.tr-mobile-menu-chevron')?.getBoundingClientRect();
        return {height:r.height,left:r.left,right:r.right,textRight:t?.right,arrowLeft:arrow?.left};
      }));
      if(!geometry.length||geometry.some(g=>g.height<44||g.left<0||g.right>width+1||
        (g.textRight!==undefined&&g.arrowLeft!==undefined&&g.textRight>g.arrowLeft+1)))
        throw Error(role+' '+width+'px role menu action overflow '+JSON.stringify(geometry));
      // Check real hit targets, not just bounding boxes, without following a
      // protected or mutating action. Scroll to the center above fixed bars.
      for(const control of [controls.first(),controls.last()]){
        await control.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        const hit=await control.evaluate(el=>{
          const r=el.getBoundingClientRect();
          const point=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
          return point===el||el.contains(point);
        });
        if(!hit)throw Error(role+' '+width+'px menu control covered');
      }
    }
    const hrefs=await menu.locator('.tr-mobile-menu-links a').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('href')));
    if(hrefs.length!==new Set(hrefs).size||hrefs.some(h=>!h?.startsWith('#/')))
      throw Error(role+': duplicate or invalid menu destinations '+JSON.stringify(hrefs));
    if(hrefs.filter(h=>h==='#/profile').length!==1)throw Error(role+': profile missing or duplicated');
    await page.screenshot({path:'e2e/shots/cabinet-ux/'+role+'-menu-'+width+'.png',fullPage:true});
  }
  await page.setViewportSize({width:390,height:900});
}

// The responsive browser header now has a second disclosure layer. This
// opens the actual UI control; it never sets the open attribute or bypasses it.
export async function revealHeaderAccountLink(link){
  if(await link.count()!==1)throw Error('Missing or duplicate header destination');
  const group=link.locator("xpath=ancestor::details[contains(concat(' ',normalize-space(@class),' '),' web-cabinet-menu-group ')]");
  if(await group.count() && !await group.evaluate(e=>e.open))await group.locator(':scope > summary').click();
  await link.waitFor({state:'visible'});
}

export async function verifyKeyboardAccountMenu(page,role){
  const menu=page.locator('.account-menu');
  const summary=menu.locator(':scope > summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await menu.locator('nav').waitFor({state:'visible'});
  // Put the pointer inside the trigger before keyboard navigation, then move
  // outside. A keyboard user must not lose the menu to the hover timeout.
  await summary.hover();
  await page.keyboard.press('Tab');
  const group=menu.locator('nav.web-cabinet-menu > details').first();
  if(await group.count()){
    const disclosure=group.locator(':scope > summary');
    if(!await disclosure.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')))
      throw Error(role+': keyboard cannot reach first account group');
    if(!await group.evaluate(el=>el.open))await page.keyboard.press('Enter');
    await group.locator('a').first().waitFor({state:'visible'});
    await page.keyboard.press('Tab');
  }
  const first=menu.locator('nav a').first();
  if(!await first.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')))
    throw Error(role+': keyboard cannot reach first account action');
  await page.mouse.move(1,1);
  await page.waitForTimeout(420);
  if(!await menu.evaluate(el=>el.open))throw Error(role+': keyboard menu closed on pointer leave');
  await page.keyboard.press('Escape');
  if(await menu.evaluate(el=>el.open)||!await summary.evaluate(el=>el===document.activeElement))
    throw Error(role+': Escape must close and restore focus');
}
