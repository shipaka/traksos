// Actual React image states, isolated local synthetic image responses; no accounts or writes.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const bundle=await build({
  stdin:{contents:`
    import {useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {VehiclePhotoLink,VehicleModelPhoto} from './web/src/vehicleVisual.tsx';
    function Fixture(){
      const [vehicle,setVehicle]=useState({brand:'Scania',model:'R',year:2020});
      window.setVehicle=setVehicle;
      return <><div id="linked"><VehiclePhotoLink {...vehicle} href="#/garage/truck-test"/></div>
        <div id="standalone"><VehicleModelPhoto {...vehicle} familyExample/></div></>;
    }
    createRoot(document.getElementById('root')).render(<Fixture/>);
  `,resolveDir:process.cwd(),sourcefile:'photo-state-fixture.tsx',loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',loader:{'.css':'empty'},
});
const browser=await chromium.launch();
try{
  for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
    const context=await browser.newContext({viewport:{width,height},locale:'ru-RU'});
    try{
      const page=await context.newPage(),errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('http://photo-test.invalid/**',async route=>{
        const path=new URL(route.request().url()).pathname;
        if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ru"><body><div id="root"></div></body></html>'});
        if(path.endsWith('/kamaz-54901-k5.webp'))return route.fulfill({
          contentType:'image/webp',path:new URL('../web/public/vehicles/models/kamaz-54901-k5.webp',import.meta.url).pathname
        });
        if(/^\/vehicles\/models\/mercedes-actros-(?:mp3|2019)\.webp$/.test(path))return route.fulfill({
          contentType:'image/webp',path:new URL('../web/public'+path,import.meta.url).pathname
        });
        if(path.endsWith('/scania-r520-2016.webp'))return route.fulfill({status:404,body:''});
        if(path.endsWith('/renault-premium-2006.webp'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><rect width="12" height="12" fill="black"/></svg>'});
        return route.fulfill({status:404,body:''});
      });
      await page.goto('http://photo-test.invalid/');
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      const linked=page.locator('#linked'), standalone=page.locator('#standalone');
      const caption=linked.locator('.trak-vehicle-photo-caption small');
      const credit=linked.locator('.trak-vehicle-photo-credits');
      await standalone.getByText('Не удалось загрузить фото модели',{exact:true}).waitFor();
      await linked.getByText('Не удалось загрузить фото модели',{exact:true}).waitFor();
      assert.match(await caption.innerText(),/Не удалось загрузить/);
      assert.equal(await credit.count(),0);
      assert.equal(await linked.getByRole('link').getAttribute('href'),'#/garage/truck-test');
      // Same model outside the verified generation: the link must not show a later truck.
      await page.evaluate(()=>window.setVehicle({brand:'КАМАЗ',model:'54901',year:2021}));
      await linked.getByText('Точное фото модели пока не добавлено',{exact:true}).waitFor();
      assert.match(await caption.innerText(),/Фото для этой модели пока нет/);
      assert.equal(await credit.count(),0);
      await page.evaluate(()=>window.setVehicle({brand:'КАМАЗ',model:'54901',year:2024}));
      await page.waitForFunction(()=>{
        const img=document.querySelector('#linked img');
        return img?.complete && img.naturalWidth>0 && img.src.endsWith('/kamaz-54901-k5.webp');
      });
      await credit.waitFor();
      assert.match(await caption.innerText(),/Фото соответствующей модели/);
      await page.evaluate(()=>window.setVehicle({brand:'Renault',model:'Premium',year:2010}));
      await credit.waitFor();
      assert.match(await caption.innerText(),/Фото соответствующей модели/);
      await page.waitForFunction(()=>document.querySelector('#standalone img')?.naturalWidth>0);
      // A variant explicitly marked MP3 cannot inherit the broad later-generation Actros image.
      const showActros=async(model,year)=>page.evaluate(
        data=>window.setVehicle(data),{brand:'Mercedes-Benz',model,year}
      );
      const waitActrosPhoto=async file=>page.waitForFunction(file=>{
        const imgs=[...document.querySelectorAll('#linked img,#standalone img')];
        return imgs.length===2&&imgs.every(img=>img.complete&&img.naturalWidth>0&&img.src.endsWith('/'+file));
      },file);
      await showActros('Actros',2019);
      await waitActrosPhoto('mercedes-actros-2019.webp');
      for(const model of ['Actros 1844 MP3','Actros MP3 1844']){
        await showActros(model,2019);
        await linked.getByRole('link',{name:new RegExp(model+' 2019')}).waitFor();
        await linked.getByText('Точное фото модели пока не добавлено',{exact:true}).waitFor({timeout:1500});
        await standalone.getByText('Точное фото модели пока не добавлено',{exact:true}).waitFor();
        assert.equal(await linked.locator('img').count(),0);
        assert.equal(await standalone.locator('img').count(),0);
        assert.equal(await credit.count(),0);
        assert.match(await caption.innerText(),/Фото для этой модели пока нет/);
        assert.equal(await linked.getByRole('link').getAttribute('href'),'#/garage/truck-test');
      }
      await linked.getByRole('link').press('Enter');
      await page.waitForURL('**/#/garage/truck-test');
      await page.evaluate(()=>location.hash='');
      await showActros('Actros 1841 MP3',2012);
      await waitActrosPhoto('mercedes-actros-mp3.webp');
      await linked.locator('.trak-vehicle-photo-link').click();
      await page.waitForURL('**/#/garage/truck-test');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
  console.log('PASS vehicle photo: error vs unavailable, new model recovery, caption, credit and history link');
}finally{await browser.close();}
