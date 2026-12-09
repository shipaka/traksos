// Synthetic document preview only: no real identity photos, uploads or API calls.
import { build } from 'esbuild';
import { chromium } from 'playwright';
const snippets={
 api:`
 export const getToken=()=>window.token;
 export const get=()=>{throw Error('unexpected GET')};
 export const post=()=>{throw Error('unexpected POST')};
 export const del=()=>{throw Error('unexpected DELETE')};
 export const compressImage=()=>{throw Error('unexpected upload')};
 export const authedImage=(path,options)=>{
   if(path!=='/api/documents/synthetic/file'||!options.signal||!options.allowedMimeTypes.includes('image/png'))throw Error('unexpected photo request');
   return new Promise((resolve,reject)=>window.requests.push({resolve,reject,signal:options.signal}));
 };
 `,
 ui:`
 export const useMe=()=>({me:{id:'fixture'},reload:async()=>{}});
 export const useAction=()=>({run:()=>{throw Error('unexpected mutation')}});
 export const useToast=()=>()=>{};
 export const Loading=()=>null;
 export const Back=()=>null;
 export const go=()=>{};
 `,
 privateRead:`
 export const usePrivateRead=()=>({data:{required:[{kind:'passport',name:'Тестовый документ',doc:{id:'synthetic',status:'approved'}},{kind:'selfie',name:'Тестовое селфи',camera:'user',doc:null}],verification:'approved',complete:true},reload:async()=>{}});
 `
};
const plugin={name:'verification-photo-fixture',setup(p){
 const modules={'../api.ts':'api','../ui.tsx':'ui','./privateRead20261124.ts':'privateRead'};
 p.onResolve({filter:/.*/},a=>{if(a.importer.endsWith('/web/src/screens/documents.tsx')&&modules[a.path])return {path:modules[a.path],namespace:'fixture'}});
 p.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:snippets[a.path],loader:'js'}));
}};
const compiled=await build({stdin:{contents:`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {Documents} from './web/src/screens/documents.tsx';
 const root=createRoot(document.getElementById('root'));
 window.renderDocuments=(show)=>root.render(show?<Documents/>:null);
 window.renderDocuments(true);
 `,resolveDir:process.cwd(),loader:'tsx'},bundle:true,format:'iife',platform:'browser',write:false,jsx:'automatic',plugins:[plugin]});
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:320,height:568}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<div id="root"></div>');
 await page.evaluate(()=>{
   window.token='fixture';window.requests=[];window.revoked=[];
   const revoke=URL.revokeObjectURL.bind(URL);
   URL.revokeObjectURL=url=>{window.revoked.push(url);revoke(url)};
   window.makePhoto=async()=>{const c=document.createElement('canvas');c.width=c.height=8;
     return URL.createObjectURL(await new Promise(resolve=>c.toBlob(resolve,'image/png')))};
 });
 await page.addScriptTag({content:compiled.outputFiles[0].text});
 const waitRequests=n=>page.waitForFunction(n=>window.requests.length===n,n);
 const assert=(ok,message)=>{if(!ok)throw Error(message)};
 const retry=page.getByRole('button',{name:'Повторить загрузку фото: Тестовый документ'});
 const photo=page.getByRole('img',{name:'Тестовый документ'});
 await waitRequests(1);
 const capture=page.getByRole('button',{name:'Снять: Тестовое селфи'});
 await capture.focus();
 const chooser=page.waitForEvent('filechooser');
 await capture.press('Enter');
 await chooser; // Picker opened by a keyboard action; no actual file selected/uploaded.
 await page.getByText('Загружаем фото…',{exact:true}).waitFor();
 await page.evaluate(()=>window.requests[0].reject(Error('temporary 503')));
 await retry.waitFor();
 await page.getByText('Принято',{exact:true}).waitFor();
 await retry.click();await waitRequests(2);
 await page.evaluate(async()=>{window.firstUrl=await window.makePhoto();window.requests[1].resolve(window.firstUrl)});
 await photo.waitFor();await photo.evaluate(img=>img.decode());
 await page.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-external-change')));
 await photo.waitFor({state:'detached'});
 assert(await page.evaluate(()=>window.revoked.includes(window.firstUrl)),'Private preview URL survived auth boundary');
 assert(await page.evaluate(()=>window.requests.length===2),'Unexpected automatic retry');
 await page.evaluate(()=>window.renderDocuments(false));
 await page.getByRole('heading',{name:'Проверка',exact:true}).waitFor({state:'detached'});
 await page.evaluate(()=>window.renderDocuments(true));
 await waitRequests(3);
 await page.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-external-change')));
 await page.evaluate(async()=>{window.lateUrl=await window.makePhoto();window.requests[2].resolve(window.lateUrl)});
 await page.waitForFunction(()=>window.revoked.includes(window.lateUrl));
 assert(await photo.count()===0,'Late private photo appeared after auth boundary');
 assert(await page.evaluate(()=>window.requests[2].signal.aborted),'Old request was not aborted');
 assert(!errors.length,'Runtime errors '+errors.join('; '));
 console.log('PASS: document preview loading/failure/retry, preserved verification status, auth cleanup and late blob rejection');
}finally{await browser.close()}
