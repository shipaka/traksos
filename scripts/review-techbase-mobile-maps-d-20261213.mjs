import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';

const root=new URL('../',import.meta.url), catalog=new URL('docs/illustrations/techbase-mobile-20261213d/',root);
const index=JSON.parse(await readFile(new URL('index.json',catalog),'utf8'));
assert.equal(index.type,'editorial_only');
assert.equal(index.cards.length,25);
const coverage=JSON.parse(await readFile(new URL('coverage.json',catalog),'utf8'));
assert.equal(coverage.type,'editorial_coverage_only');
assert.equal(coverage.cards.length,70);
assert.equal(new Set(coverage.cards.map(x=>x.asset)).size,70);
assert.deepEqual(coverage.cards.slice(45).map(x=>[x.asset,x.sha]),index.cards.map(x=>[x.file,x.sourceBlob]));
assert.ok(coverage.cards.every(x=>x.publish===false));
for(const entry of coverage.cards){
  assert.match(entry.asset,/^[a-z0-9-]+\.svg$/);
  const bytes=await readFile(new URL('server/data/dtc-editorial/illustrations/'+entry.asset,root));
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),entry.sha,entry.asset);
}

const seen=new Set(), widths=[288,320,358];
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const page=await browser.newPage({viewport:{width:380,height:600},reducedMotion:'reduce'});
await page.route('**/*',r=>r.abort());
const out=process.env.QA_LOG;
if(out)await mkdir(out,{recursive:true});
try{
  const result=[];
  for(const item of index.cards){
    assert.match(item.file,/^[a-z0-9-]+\.svg$/);
    assert.ok(!seen.has(item.file));seen.add(item.file);
    assert.equal(item.publish,false);
    assert.equal(item.source,'server/data/dtc-editorial/illustrations/'+item.file);
    const original=await readFile(new URL(item.source,root));
    assert.equal(createHash('sha1').update('blob '+original.length+'\0').update(original).digest('hex'),item.sourceBlob);
    const xml=await readFile(new URL(item.file,catalog),'utf8');
    assert.doesNotMatch(xml.replace('xmlns="http://www.w3.org/2000/svg"',''),/<(?:script|foreignObject)|(?:https?:\/\/|data:)/i);
    for(const width of widths){
      await page.setContent('<style>body{margin:0}svg{display:block;width:'+width+'px;height:auto}</style>'+xml);
      const measured=await page.locator('svg').evaluate(async(svg)=>{
        await document.fonts.ready;
        const bounds=svg.getBoundingClientRect();
        const text=[...svg.querySelectorAll('text')];
        return {width:bounds.width,labels:text.map(n=>n.textContent),smallest:Math.min(...text.map(n=>parseFloat(getComputedStyle(n).fontSize)*n.getScreenCTM().d)),
          clipped:text.filter(n=>{const r=n.getBoundingClientRect();return r.left<bounds.left+7||r.right>bounds.right-7||r.top<bounds.top+5||r.bottom>bounds.bottom-5}).map(n=>n.textContent)};
      });
      assert.equal(measured.width,width);
      assert.deepEqual(measured.clipped,[],item.file+' '+width);
      assert.ok(measured.smallest>=12,item.file);
      for(const group of item.editorialGroups)assert.equal(measured.labels.filter(n=>n===group).length,1,item.file+' '+group);
      if(out&&width===288)await page.locator('svg').screenshot({path:out+'/'+item.file+'.png'});
      result.push({file:item.file,width,smallest:measured.smallest});
    }
  }
  console.log(JSON.stringify({cards:seen.size,renders:result.length,groups:index.cards.reduce((n,x)=>n+x.editorialGroups.length,0),
    smallest:Math.min(...result.map(x=>x.smallest)),publicationReady:0,result},null,2));
}finally{await browser.close();}
