/**
 * Real Chromium ProductForm photo upload/validation.
 * Synthetic admin HTTP data only; no live supplier or database access.
 */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const BASE=process.env.BASE_URL??'http://127.0.0.1:8080';
if(!['localhost','127.0.0.1'].includes(new URL(BASE).hostname))
  throw Error('CI local origin required');
const rootDir=new URL('../',import.meta.url).pathname;
const entry=[
  "import React from 'react';",
  "import {createRoot} from 'react-dom/client';",
  "import {AdminShop} from '../web/src/screens/shop.tsx';",
  "createRoot(document.getElementById('root')).render(React.createElement(AdminShop));",
].join('\n');
const mockApi=[
  "export const API_URL='';",
  "export const getToken=()=>window.__ciToken;",
  "export const getSessionEpoch=()=>window.__ciSessionEpoch;",
  "export const authedImage=async(path)=>window.__ciGalleryImage?window.__ciGalleryImage(path):Promise.reject(Error('Unexpected private image read'));",
  "export const get=path=>window.__ciGet(path);",
  "export const post=(path,body)=>{if(!window.__ciGalleryPost)throw Error('Unexpected POST');return window.__ciGalleryPost(path,body);};",
  "export const put=()=>{throw Error('Unexpected PUT')};",
  "export const del=()=>{throw Error('Unexpected DELETE')};",
  "export const rub=n=>String(n)+' ₽';",
  "export const fmtTime=()=>'';",
  "export const onEvent=()=>()=>{};",
].join('\n');
const mockUI=[
  "export const useToast=()=>()=>{};",
  "import React from 'react';",
  "export const useMe=()=>({me:{id:'admin-CI',roles:['admin'],company_inn:null}});",
  "export function useLoad(fn,deps){",
  " const [data,setData]=React.useState(null),[error,setError]=React.useState(null);",
  " const f=React.useRef(fn);f.current=fn;",
  " const reload=async()=>{try{setData(await f.current());setError(null)}",
  " catch(e){setData(null);setError(String(e.message))}};",
  " React.useEffect(()=>{setData(null);void reload()},deps);",
  " return {data,error,reload};",
  "}",
  "export function useAction(){const [busy,setBusy]=React.useState(false);",
  " const run=async fn=>{setBusy(true);try{return await fn()}",
  " catch(e){window.__ciLastActionError=String(e.message);return undefined}",
  " finally{setBusy(false)}};",
  " return {busy,run};}",
  "export const go=()=>{};",
  "export const Loading=({error})=>React.createElement('div',{},error||'Загрузка…');",
  "export const Back=()=>null;",
  "export const Field=({label,children})=>React.createElement('section',{},label,children);",
  "export const RubInput=()=>null;",
].join('\n');
const compiled=await build({
  stdin:{contents:entry,resolveDir:new URL('../e2e/',import.meta.url).pathname,
    sourcefile:'shop-admin-photo-entry.tsx',loader:'tsx'},
  // Match production JSX runtime; real screens import hooks, not a React global.
  bundle:true,write:false,platform:'browser',format:'esm',target:'es2022',jsx:'automatic',
  plugins:[{name:'mock-photo-ci-api',setup(b){
    b.onResolve({filter:/\/api\.ts$/},()=>({path:'api',namespace:'mock-photo'}));
    b.onResolve({filter:/\/ui\.tsx$/},()=>({path:'ui',namespace:'mock-photo'}));
    b.onResolve({filter:/\/shopOffline\.ts$/},()=>({path:'offline',namespace:'mock-photo'}));
    b.onResolve({filter:/\/shopReferenceOffline\.ts$/},()=>({path:'ref',namespace:'mock-photo'}));
    b.onResolve({filter:/\/shopCatalogAdmin\.tsx$/},()=>({path:'adminCatalog',namespace:'mock-photo'}));
    b.onLoad({filter:/.*/,namespace:'mock-photo'},arg=>({
      contents:arg.path==='api'?mockApi:arg.path==='ui'?mockUI:
        arg.path==='offline'?
          'export const syncOfflineParts=async()=>({});export const searchOfflineParts=async()=>[];':
        arg.path==='ref'?
          'export const syncOfflineReferences=async()=>({});export const searchOfflineReferences=async()=>[];':
          'export const AdminShopCatalog=()=>null;',
      loader:'js',resolveDir:rootDir,
    }));
  }}],
});
const browser=await chromium.launch();
const crashes=[];
try{
  const page=await browser.newPage({serviceWorkers:'block'});
  page.on('pageerror',error=>{crashes.push(error.message);console.error('Shop admin browser error:',error.stack??error.message)});
  await page.route('**/__ci_shop_photo_host',r=>r.fulfill({
    contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><div id="root"></div>',
  }));
  await page.route('**/__ci_shop_photo.mjs',r=>r.fulfill({
    contentType:'text/javascript',body:compiled.outputFiles[0].text,
  }));
  await page.goto(BASE+'/__ci_shop_photo_host');
  await page.evaluate(()=>{
    window.__ciToken='admin-token-CI';window.__ciSessionEpoch=0;
    window.__ciRevoked=[];
    const orig=URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL=url=>{window.__ciRevoked.push(url);orig(url)};
    window.__ciGet=async path=>{
      if(path==='/api/admin/settings')return {shop:{enabled:false,
        closedTitle:'Пока в разработке',closedText:'',note:'',pickup:true,
        pickupAddress:'CI',delivery:false,deliveryPrice:0,withMaster:false}};
      if(path==='/api/admin/shop/products')return window.__ciInventory??[];
      if(/^\/api\/admin\/shop\/products\/[^/]+\/gallery$/.test(path)&&window.__ciGallery)return {items:window.__ciGallery};
      if(path==='/api/shop')return {categories:{engine:'Двигатель',other:'Разное'}};
      throw Error('Unexpected GET '+path);
    };
  });
  await page.evaluate(()=>import('/__ci_shop_photo.mjs'));
  await page.getByRole('tab',{name:'Товары'}).click();
  await page.getByRole('button',{name:/Добавить товар/}).click();
  const file=page.locator('input[type=file]');
  // The actual photo control is a visible label wrapping a deliberately hidden input.
  // Exercise the visible control, not an impossible visibility assertion on its input.
  await file.waitFor({state:'attached'});
  assert.equal(await file.isHidden(),true,'native file input must remain hidden behind the approved photo control');
  const photoControl=page.locator('label').filter({has:file});
  await photoControl.waitFor({state:'visible'});
  const selectPhoto=async payload=>{
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),photoControl.click()]);
    assert.equal(await chooser.element().evaluate(el=>el.matches('input[type=file][hidden]')),true,
      'visible photo control must open the intended hidden file input');
    await chooser.setFiles(payload);
  };
  await selectPhoto({
    name:'test.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.3\n'),
  });
  await page.getByText(/Выберите фотографию JPEG, PNG или WEBP/).waitFor();
  assert.equal(await page.evaluate(()=>window.__ciRevoked.length),0,
    'reject unsupported files before allocating object URLs');
  await page.waitForFunction(()=>{
    const input=document.querySelector('input[type=file]');
    return input && input.value==='' && !input.disabled;
  });
  // One-pixel valid PNG; resized to genuine JPEG data URL.
  await selectPhoto({
    name:'pixel.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64'),
  });
  const preview=page.locator('img[src^="data:image/jpeg"]');
  await preview.waitFor();
  await preview.evaluate(async img=>{
    await img.decode();
    if(img.naturalWidth!==1||img.naturalHeight!==1)throw Error('JPEG preview must decode to the expected dimensions');
  });
  assert.equal(await page.evaluate(()=>window.__ciRevoked.length),1,
    'blob URL must be revoked even on successful decode');
  assert.equal(await file.inputValue(),'','same file can be selected again after reset');
  assert.deepEqual(crashes,[],'invalid photo must not produce unhandled React errors');
  console.log('PASS: real ProductForm rejects invalid media and releases blob URL after JPEG conversion');
  // Existing product on a narrow phone: removal sends the exact revision and reason.
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{
    const product='11111111-2222-4333-8444-000000000001',photo='11111111-2222-4333-8444-000000000002',rev='11111111-2222-4333-8444-000000000003';
    const base='/api/admin/shop/products/'+product+'/gallery';
    window.__ciInventory=[{id:product,name:'Стендовый фонарь',brand:'CI',article:'L-1',active:true,category:'other',price:10000,stock:1}];
    window.__ciGallery=[{id:photo,revision:rev,angle:'connector',state:'pending',width:1,height:1,sourceNote:'Учебный источник',rightsNote:'Учебные права'}];
    window.__ciGalleryWrites=[];
    window.__ciGalleryPost=async(path,body)=>{
      if(path!==base+'/'+photo+'/remove'||body.expectedRevision!==rev||body.reason!=='Учебная причина')
        throw Error('Wrong removal identity or reason');
      window.__ciGalleryWrites.push({path,body});
      window.__ciGallery=[];return {deleted:true};
    };
    window.__ciGalleryImage=async path=>{
      if(path!==base+'/'+photo)throw Error('Wrong photo for preview');
      const buf=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
      return URL.createObjectURL(new Blob([buf],{type:'image/png'}));
    };
  });
  await page.getByRole('button',{name:'Назад',exact:true}).click();
  await page.getByRole('button',{name:/Стендовый фонарь/}).click();
  await page.getByRole('button',{name:/Фотогалерея товара/}).click();
  const tile=page.getByRole('button',{name:/Разъём.*На проверке/i});
  await tile.click();
  const remove=page.getByRole('button',{name:'Удалить фото',exact:true});
  assert.equal(await remove.isDisabled(),true);
  await page.locator('section').filter({hasText:/^Причина удаления$/}).locator('input').fill('Учебная причина');
  page.once('dialog',d=>d.dismiss());
  await remove.click();
  assert.equal(await page.evaluate(()=>window.__ciGalleryWrites.length),0);
  page.once('dialog',d=>d.accept());
  await remove.click();
  await tile.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>window.__ciGalleryWrites.length),1);
  assert.deepEqual(crashes,[]);
  console.log('PASS gallery removal: cancel saves nothing, confirmed action carries revision and reason, list reloads at 390px');
}catch(error){
  if(crashes.length)console.error('Browser runtime errors:',crashes.join('; '));
  throw error;
}finally{await browser.close()}
