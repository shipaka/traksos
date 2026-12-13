// Local static editorial-assets QA, not product browser or native acceptance.
import { readFile,readdir,mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
const root=new URL('../../data/dtc-editorial/illustrations/',import.meta.url);
const widths=[288,358,760];
const smallestEditorialLabel=12; // internal triage threshold, not an accessibility conformance test
const names=(await readdir(root,{withFileTypes:true})).filter(x=>x.isFile()&&/^[a-z0-9-]+\.svg$/.test(x.name)).map(x=>x.name).sort();
if(!names.length)throw Error('No editorial SVG files found');
const out=process.env.QA_LOG;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const context=await browser.newContext({viewport:{width:820,height:1100},serviceWorkers:'block',reducedMotion:'reduce'});
try{
  await context.route('**/*',r=>r.abort());
  const page=await context.newPage();
  const result=[];
  const samples=new Set(['scania-opticruise-feedback-phases.svg','volvo-mid136-brake.svg','volvo-cab-vecu.svg','volvo-modern-lighting.svg','volvo-ishift-4301301-gear.svg']);
  for(const name of names){
    const xml=await readFile(new URL(name,root),'utf8');
    for(const width of widths){
      const metric=await page.evaluate(async({xml,width,threshold})=>{
        const parsed=new DOMParser().parseFromString(xml,'image/svg+xml'),root=parsed.documentElement;
        if(root.localName!=='svg'||!root.viewBox?.baseVal.width||!root.viewBox?.baseVal.height)
          return {error:'SVG or viewBox absent'};
        for(const n of root.querySelectorAll('script,foreignObject'))n.remove();
        for(const el of [root,...root.querySelectorAll('*')]){
          for(const attribute of [...el.attributes]){
            if(/^on/i.test(attribute.name)||(/(^|:)href$/i.test(attribute.name)&&!attribute.value.startsWith('#')))el.removeAttribute(attribute.name);
          }
        }
        const svg=document.adoptNode(root);document.body.replaceChildren(svg);
        svg.setAttribute('width',String(width));
        svg.setAttribute('height',String(width*svg.viewBox.baseVal.height/svg.viewBox.baseVal.width));
        svg.style.display='block';
        await document.fonts.ready;
        const frame=svg.getBoundingClientRect();
        const text=[...svg.querySelectorAll('text')].filter(e=>e.textContent?.trim()).map(el=>{
          const rect=el.getBoundingClientRect(),m=el.getScreenCTM();
          if(!m||!rect.width||!rect.height||getComputedStyle(el).visibility==='hidden')return null;
          return {size:parseFloat(getComputedStyle(el).fontSize)*Math.hypot(m.c,m.d),
            clipped:rect.left<frame.left-1||rect.right>frame.right+1||rect.top<frame.top-1||rect.bottom>frame.bottom+1};
        }).filter(Boolean);
        if(!text.length)return {textNodes:0,underThreshold:0,outsideViewBox:0,minCssFontPx:null};
        return {textNodes:text.length,underThreshold:text.filter(t=>t.size<threshold).length,
          outsideViewBox:text.filter(t=>t.clipped).length,minCssFontPx:Number(Math.min(...text.map(t=>t.size)).toFixed(2))};
      },{xml,width,threshold:smallestEditorialLabel});
      result.push({name,width,...metric});
      if(out&&samples.has(name)&&width===288&&!metric.error)
        await page.locator('svg').screenshot({path:join(out,name+'.png')});
    }
  }
  console.log(JSON.stringify({assets:names.length,widths,thresholdCssPx:smallestEditorialLabel,results:result},null,2));
}finally{await context.close();await browser.close();}
