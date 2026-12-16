import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const js=(await build({stdin:{sourcefile:'fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
import {createRoot} from 'react-dom/client';
import {ShopCancellationControl} from './web/src/screens/shopCancellationControl.tsx';
window.start=capability=>createRoot(document.getElementById('root')).render(<ShopCancellationControl orderId="fixture-order" capability={capability} reload={()=>{window.reloaded++}}/>);
`},write:false,bundle:true,jsx:'automatic',format:'iife',plugins:[{name:'fixture-api',setup(b){
 b.onResolve({filter:/^\.\.\/api\.ts$/},()=>({path:'api',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'js',contents:`
 export const getToken=()=>'fixture-token';
 export function post(path){window.calls.push(['POST',path]);return Promise.reject(new Error('lost'));}
 export function get(path){window.calls.push(['GET',path]);const n=window.reads.shift();return n?Promise.resolve(n):Promise.reject(new Error('lost'));}
 `}));
}}]})).outputFiles[0].text;
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const base='http://shop-cancel-fixture.invalid';
try{
 for(const [width,height] of [[1440,900],[390,844],[320,568],[568,320]]){
  for(const scenario of ['lost','advanced','denied','support']){
   const page=await browser.newPage({viewport:{width,height},locale:'ru-RU'});page.setDefaultTimeout(5000);
   const errors=[];page.on('pageerror',e=>errors.push(String(e)));
   try{
    await page.route('**/*',r=>r.request().url()===base+'/'?r.fulfill({contentType:'text/html',body:'<!doctype html><div id="root"></div>'}):r.abort());
    await page.goto(base);
    await page.evaluate(s=>{window.calls=[];window.reloaded=0;window.reads=s==='lost'?[null,{id:'fixture-order',status:'cancelled'}]:[{id:'fixture-order',status:'confirmed',cancelAction:'support'}];},scenario);
    await page.addScriptTag({content:js});
    await page.evaluate(s=>window.start(s==='denied'?undefined:s==='support'?'support':'cancel'),scenario);
    const start=page.getByRole('button',{name:'Отменить заказ',exact:true});
    if(scenario==='denied'){assert.equal(await start.count(),0);assert.equal((await page.evaluate(()=>window.calls)).length,0);continue;}
    if(scenario==='support'){await page.getByRole('link',{name:'Открыть поддержку'}).waitFor();assert.equal(await start.count(),0);assert.equal((await page.evaluate(()=>window.calls)).length,0);continue;}
    await start.click();
    assert.equal((await page.evaluate(()=>window.calls)).length,0);
    await page.getByRole('button',{name:'Подтвердить отмену'}).evaluate(el=>{el.click();el.click();});
    if(scenario==='lost'){
     await page.getByRole('button',{name:'Проверить состояние заказа'}).click();
     await page.getByText('Заказ отменён. Если была оплата, возврат подтверждается отдельно.',{exact:true}).waitFor();
    }else{
     await page.getByRole('link',{name:'Открыть поддержку'}).waitFor();
     assert.equal(await start.count(),0);
    }
    const calls=await page.evaluate(()=>window.calls);
    assert.deepEqual(calls.map(x=>x[0]),scenario==='lost'?['POST','GET','GET']:['POST','GET']);
    assert.equal(await page.evaluate(()=>window.reloaded),1);
    assert.deepEqual(errors,[]);
   }finally{await page.close();}
  }
  console.log('PASS cancellation controls',width,'4 scenarios');
 }
}finally{await browser.close();}
