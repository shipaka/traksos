/**
 * Real Chromium interaction test for PRIVATE order-photo error and retry states.
 * Uses the actual React/TSX component with isolated local mock transports:
 * no production orders, no remote images, no real uploads or PII.
 *
 * Run after npm install + npx playwright install chromium:
 *   node e2e/order-photo-error-ui.mjs
 */
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';

const assert=(ok,message)=>{if(!ok)throw new Error(message)};
const snippets={
  api:`
    export const getToken=()=>window.__authToken;
    export const post=(path,body)=>{
      if(!window.__uploadFixture||!/^\\/api\\/orders\\/synthetic-(?:A|B)\\/photos$/.test(path))
        throw Error('No real upload allowed in this fixture: '+path);
      return new Promise((resolve,reject)=>window.__uploadFixture.posts.push({path,body,resolve,reject}));
    };
    export async function get(path){
      window.__calls.gallery++;
      if(!path.includes('/api/orders/synthetic-order/photos'))throw Error('Unexpected request '+path);
      if(window.__galleryFailures-->0)throw Error('Temporary offline failure');
      return [{id:'synthetic-photo',mime:'image/png',size_bytes:70,
        created_at:'2026-11-22T12:00:00.000Z',uploader_name:'Тестовый мастер'}];
    }
    export async function authedImage(path,options={}){
      window.__calls.photo++;
      if(!path.includes('/synthetic-order/photos/synthetic-photo/file'))
        throw Error('Unexpected private photo '+path);
      if(!window.__authToken)throw Error('No bearer token');
      if(window.__photoFailures-->0)throw Error('Temporary private photo error');
      if(options.signal?.aborted)throw Error('Request aborted');
      const canvas=document.createElement('canvas');canvas.width=640;canvas.height=1200;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#254454';ctx.fillRect(0,0,640,1200);
      const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      const url=URL.createObjectURL(image);
      window.__loadedUrls.push(url);
      return url;
    }
  `,
  ui:`
    import {useCallback,useEffect,useRef,useState} from 'react';
    export function useLoad(fn,deps){
      const [data,setData]=useState(null),[error,setError]=useState(null);
      const current=useRef(fn);current.current=fn;
      const reload=useCallback(async()=>{
        try{setData(await current.current());setError(null)}
        catch(e){setError(e.message)}
      },[]);
      useEffect(()=>{setData(null);void reload()},deps);
      return {data,error,reload};
    }
    export const useToast=()=>message=>window.__toasts.push(message);
  `,
  glyph:`
    import React from 'react';
    export const NavGlyph=({glyph})=>React.createElement('span',{'aria-hidden':true},glyph);
  `,
};
const plugin={
  name:'order-photo-mocked-transport',
  setup(p){
    const modules=new Map([
      ['../api.ts','api'],['../ui.tsx','ui'],
      ['../navGlyph.tsx','glyph'],['./orderPhotos.css','css']
    ]);
    p.onResolve({filter:/./},args=>{
      if(!args.importer.endsWith('/web/src/screens/orderPhotos.tsx'))return;
      const key=modules.get(args.path);
      if(key)return {path:key,namespace:'photo-test'};
    });
    p.onLoad({filter:/.*/,namespace:'photo-test'},args=>
      ({contents:snippets[args.path]||'',loader:'js',resolveDir:process.cwd()}));
  }
};
const harness=`
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {OrderPhotoCapture,OrderPhotoGallery} from './web/src/screens/orderPhotos.tsx';
  const root=createRoot(document.getElementById('root'));
  root.render(React.createElement(React.Fragment,null,
    React.createElement(OrderPhotoCapture,{orderId:'synthetic-order',reviewOnly:true}),
    React.createElement(OrderPhotoGallery,{orderId:'synthetic-order'})));
  window.renderCapture=(orderId,reviewOnly=false)=>root.render(orderId
    ?React.createElement(OrderPhotoCapture,{orderId,reviewOnly}):null);
  window.renderGallery=(tow=false)=>root.render(React.createElement(OrderPhotoGallery,{orderId:'synthetic-order',tow}));
`;
const compiled=await build({
  stdin:{contents:harness,resolveDir:process.cwd(),sourcefile:'order-photo-harness.tsx',loader:'tsx'},
  platform:'browser',format:'iife',bundle:true,write:false,jsx:'automatic',
  plugins:[plugin],define:{'process.env.NODE_ENV':'"production"'},
});
const browser=await chromium.launch();
const jsErrors=[];
try{
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'ru-RU'});
  page.on('pageerror',err=>jsErrors.push(err.message));
  await page.goto('about:blank');
  await page.setContent('<!doctype html><html><body><div id="root"></div></body></html>');
  await page.evaluate(()=>{
    window.__authToken='synthetic-bearer';
    window.__galleryFailures=1;
    window.__photoFailures=1;
    window.__calls={gallery:0,photo:0};
    window.__loadedUrls=[];
    window.__revokedUrls=[];
    window.__toasts=[];
    const nativeRevoke=URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL=url=>{window.__revokedUrls.push(url);nativeRevoke(url)};
  });
  await page.addStyleTag({content:await readFile('web/src/screens/orderPhotos.css','utf8')});
  await page.addScriptTag({content:compiled.outputFiles[0].text});
  await page.getByRole('img',{name:/только демонстрация/}).waitFor();
  assert(await page.getByRole('button',{name:/Фото заявки — безопасное демо/}).count()===0,
    'Review-only photo action is still a dead interactive button');

  await page.getByRole('alert',{name:'Ошибка загрузки фотографий заявки'}).waitFor();
  await page.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
  await page.getByRole('button',{name:/Повторить загрузку фото ремонта/}).waitFor();
  const failures=await page.evaluate(()=>({...window.__calls}));
  assert(failures.gallery===2&&failures.photo===1,
    'Gallery/private image failure was not exercised: '+JSON.stringify(failures));

  await page.getByRole('button',{name:/Повторить загрузку фото ремонта/}).click();
  await page.getByRole('button',{name:/Посмотреть фото ремонта/}).waitFor();
  await page.getByRole('button',{name:/Посмотреть фото ремонта/}).click();
  const preview=page.getByRole('dialog',{name:'Фото ремонта'});
  await preview.waitFor();
  const previewImage=preview.getByRole('img',{name:'Фотография ремонта, прикреплённая к заявке'});
  await previewImage.evaluate(async img=>{
    await img.decode();
    if(img.naturalWidth!==640||img.naturalHeight!==1200)throw Error('Synthetic photo did not decode to its expected dimensions');
  });
  for(const [width,height] of [[320,640],[640,320],[390,844]]){
    await page.setViewportSize({width,height});
    const geometry=await preview.evaluate(el=>{
      const box=el.getBoundingClientRect(),button=el.querySelector('button').getBoundingClientRect(),img=el.querySelector('img').getBoundingClientRect();
      const point=document.elementFromPoint(button.left+button.width/2,button.top+button.height/2);
      return {boxTop:box.top,boxBottom:box.bottom,boxLeft:box.left,boxRight:box.right,
        buttonTop:button.top,buttonBottom:button.bottom,buttonHeight:button.height,imgTop:img.top,imgBottom:img.bottom,imgHeight:img.height,
        hit:!!point&&el.querySelector('button').contains(point)};
    });
    assert(geometry.boxTop>=-1&&geometry.boxBottom<=height+1&&geometry.boxLeft>=-1&&geometry.boxRight<=width+1&&
      geometry.buttonHeight>=44&&geometry.buttonTop>=0&&geometry.buttonBottom<=height&&geometry.imgHeight>0&&geometry.imgTop>=geometry.buttonBottom-1&&geometry.imgBottom<=geometry.boxBottom+1&&geometry.hit,
      'Photo preview overflows or hides close control '+width+'x'+height+' '+JSON.stringify(geometry));
  }
  await page.keyboard.press('Tab');
  assert(await preview.getByRole('button',{name:'Закрыть фото'}).evaluate(el=>el===document.activeElement),'Tab escaped photo dialog');
  await page.keyboard.press('Shift+Tab');
  assert(await preview.getByRole('button',{name:'Закрыть фото'}).evaluate(el=>el===document.activeElement),'Reverse Tab escaped photo dialog');
  await page.evaluate(()=>{
    const nav=document.createElement('button');nav.id='fake-background-navigation';
    nav.style.cssText='position:fixed;bottom:0;left:0;width:100%;height:50px;z-index:2147483647';
    nav.onclick=()=>window.__backgroundClick=true;
    document.body.append(nav);
  });
  const point=await page.evaluate(()=>document.elementFromPoint(10,innerHeight-5)?.id);
  assert(point!=='fake-background-navigation','Background navigation painted above modal');
  await page.evaluate(()=>document.getElementById('fake-background-navigation')?.remove());
  await page.keyboard.press('Escape');
  await preview.waitFor({state:'detached'});
  assert(await page.getByRole('button',{name:/Посмотреть фото ремонта/}).evaluate(el=>el===document.activeElement),'Photo focus did not return');
  assert(await page.getByRole('dialog',{name:'Фото ремонта'}).count()===0,
    'Escape did not close photo preview');

  await page.getByRole('button',{name:/Посмотреть фото ремонта/}).click();
  await preview.waitFor();
  const intercepted=await page.evaluate(()=>!window.dispatchEvent(new Event('traksos-native-back',{cancelable:true})));
  assert(intercepted,'Native Back was not consumed while repair photo open');
  await preview.waitFor({state:'detached'});
  assert(await page.getByRole('button',{name:/Посмотреть фото ремонта/}).evaluate(el=>el===document.activeElement),'Native Back did not restore focus');
  assert(await page.evaluate(()=>window.dispatchEvent(new Event('traksos-native-back',{cancelable:true}))), 'Closed photo continued consuming Back');

  // Browser storage logout is an explicit token-boundary event. The old blob
  // must be released, never left visible in a second user's gallery.
  await page.evaluate(()=>{
    window.__authToken=null;
    window.dispatchEvent(new Event('traksos-auth-external-change'));
  });
  await page.getByRole('button',{name:/Повторить загрузку фото ремонта/}).waitFor();
  const final=await page.evaluate(()=>({
    counts:window.__calls,
    urls:window.__loadedUrls,
    revoked:window.__revokedUrls,
  }));
  assert(final.revoked.includes(final.urls[0]),
    'Old-account private Blob URL not revoked on external sign-out: '+JSON.stringify(final));
  assert(final.counts.gallery===2&&final.counts.photo===2,
    'Unexpected server request/automatic photo retry: '+JSON.stringify(final.counts));
  // Real file conversion and a deferred transport; no actual server upload.
  // Use the SAME component instance across order changes (no key-based reset).
  await page.evaluate(()=>{
    window.__authToken='upload-token';
    window.__uploadFixture={decodes:[],posts:[],events:[]};
    const realDecode=window.createImageBitmap.bind(window);
    window.createImageBitmap=async(file,...args)=>{
      const bitmap=await realDecode(file,...args);
      return new Promise(resolve=>window.__uploadFixture.decodes.push(()=>resolve(bitmap)));
    };
    window.addEventListener('traksos-photo-added',event=>window.__uploadFixture.events.push(event.detail.orderId));
    window.renderCapture('synthetic-A');
  });
  const fileInput=page.locator('input[type=file]');
  await fileInput.waitFor({state:'attached'});
  // A deterministic noisy synthetic image is large enough for safeJpeg's
  // actual min/max JPEG contract. No user photo or external data.
  const png=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=c.height=128;
    const ctx=c.getContext('2d'), data=ctx.createImageData(128,128);
    let seed=11;
    for(let i=0;i<data.data.length;i+=4){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      data.data[i]=seed>>>24;data.data[i+1]=(seed>>>16)&255;data.data[i+2]=(seed>>>8)&255;data.data[i+3]=255;
    }
    ctx.putImageData(data,0,0);
    return c.toDataURL('image/png').split(',')[1];
  });
  const pick=()=>fileInput.setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  const waitDecode=count=>page.waitForFunction(n=>window.__uploadFixture.decodes.length===n,count);
  const releaseDecode=i=>page.evaluate(i=>window.__uploadFixture.decodes[i](),i);
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const posts=()=>page.evaluate(()=>window.__uploadFixture.posts.length);
  await pick();await waitDecode(1);
  assert(await fileInput.isDisabled(),'Pending file conversion must lock input');
  await page.evaluate(()=>window.renderCapture('synthetic-B'));
  await page.waitForFunction(()=>!document.querySelector('input[type=file]').disabled);
  await pick();await waitDecode(2);
  await releaseDecode(0);await settle();
  assert(await posts()===0,'Old-order JPEG was submitted after route switch');
  assert(await fileInput.isDisabled(),'Old-order conversion unlocked new upload');
  await releaseDecode(1);
  await page.waitForFunction(()=>window.__uploadFixture.posts.length===1);
  const posted=await page.evaluate(()=>window.__uploadFixture.posts.map(x=>({path:x.path,jpeg:x.body.dataUrl.startsWith('data:image/jpeg;base64,')})));
  assert(posted[0].path==='/api/orders/synthetic-B/photos'&&posted[0].jpeg,'Active-order photo did not reach expected JPEG endpoint');
  // Simulate switching account while the write result is pending: no old
  // success toast/event and no automatic replay under replacement token.
  const toastCount=await page.evaluate(()=>window.__toasts.length);
  await page.evaluate(()=>{
    window.__authToken='replacement-token';
    window.dispatchEvent(new Event('traksos-auth-external-change'));
    window.__uploadFixture.posts[0].resolve({ok:true});
  });
  await settle();
  assert(await page.evaluate(()=>window.__uploadFixture.events.length)===0,'Old upload completion notified replacement workspace');
  assert(await page.evaluate(()=>window.__toasts.length)===toastCount,'Old upload completion notified replacement account');
  await pick();await waitDecode(3);
  await page.evaluate(()=>window.renderCapture('synthetic-B',true));
  await page.getByRole('img',{name:/только демонстрация/}).waitFor();
  await releaseDecode(2);await settle();
  assert(await posts()===1,'Review-only transition submitted old file');
  await page.evaluate(()=>window.renderCapture('synthetic-A'));
  await fileInput.waitFor({state:'attached'});
  await pick();await waitDecode(4);
  await page.evaluate(()=>window.renderCapture(null));
  await fileInput.waitFor({state:'detached'});
  await releaseDecode(3);await settle();
  assert(await posts()===1,'Unmounted capture submitted old file');
  // Positive control: a current upload completes, emits only its own event
  // and clears the file. Cancellation tests cannot pass by disabling uploads.
  await page.evaluate(()=>window.renderCapture('synthetic-B'));
  await fileInput.waitFor({state:'attached'});
  await pick();await waitDecode(5);await releaseDecode(4);
  await page.waitForFunction(()=>window.__uploadFixture.posts.length===2);
  await page.evaluate(()=>window.__uploadFixture.posts[1].resolve({ok:true}));
  await page.waitForFunction(()=>window.__uploadFixture.events.length===1 &&
    !document.querySelector('input[type=file]').disabled &&
    document.querySelector('input[type=file]').value==='');
  assert(await page.evaluate(()=>window.__uploadFixture.events[0])==='synthetic-B','Wrong current upload event');
  // Account switch during conversion (including a repeated token value
  // accompanied by an explicit auth boundary) must never send that file.
  await pick();await waitDecode(6);
  await page.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-external-change')));
  await page.waitForFunction(()=>!document.querySelector('input[type=file]').disabled);
  await releaseDecode(5);await settle();
  assert(await posts()===2,'Old JPEG submitted after explicit auth boundary');
  assert(await page.evaluate(()=>window.__uploadFixture.events.length)===1,'Auth-cancelled conversion emitted an event');
  // Tow gallery uses only the same synthetic transport/pixels, never a real photo.
  await page.evaluate(()=>{
    window.__authToken='synthetic-bearer';
    window.__galleryFailures=1;window.__photoFailures=1;
    window.renderGallery(true);
  });
  const uncertain=page.getByRole('alert',{name:'Ошибка загрузки фотографий заявки'});
  await uncertain.waitFor();
  await uncertain.getByText('Не удалось проверить наличие фотографий. Проверьте соединение и повторите запрос.',{exact:true}).waitFor();
  assert(await uncertain.getByText(/Снимки в заявке не удалены/).count()===0,'Unsupported deletion claim');
  await uncertain.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
  await page.getByRole('heading',{name:'Фотографии эвакуации',exact:true}).waitFor();
  await page.getByText('Этап съёмки и приёмку машины фотографии сами по себе не подтверждают.',{exact:true}).waitFor();
  await page.getByRole('button',{name:/Повторить загрузку фото эвакуации/}).waitFor();
  await page.getByRole('button',{name:/Повторить загрузку фото эвакуации/}).click();
  await page.getByRole('button',{name:/Посмотреть фото эвакуации/}).click();
  const towPreview=page.getByRole('dialog',{name:'Фото эвакуации'});
  await towPreview.waitFor();
  await towPreview.getByRole('img',{name:'Фотография эвакуации, прикреплённая к заявке'}).waitFor();
  await towPreview.getByRole('button',{name:'Закрыть фото'}).click();
  await towPreview.waitFor({state:'detached'});
  assert(await page.getByRole('heading',{name:'Фотографии ремонта',exact:true}).count()===0,'Incorrect repair label in tow gallery');
  assert(await posts()===2,'Tow review must not upload photos');
  console.log('PASS tow photo labels, stage uncertainty and retry');
  assert(!jsErrors.length,'Runtime error: '+jsErrors.join('; '));
  console.log('PASS: order photo error/retry UI; review-only accessibility; private blob cleanup on logout; delayed upload route/auth/review boundaries');
} catch(error) {
  if(jsErrors.length)console.error('Browser runtime errors:',jsErrors.join('; '));
  throw error;
} finally {
  await browser.close();
}
