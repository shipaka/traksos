import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';
const {outputFiles}=await build({
 stdin:{sourcefile:'characteristics-e2e.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {TechMaterialFigure,validIllustratedMaterial} from './web/src/screens/techMaterialFigure.tsx';
  const root=createRoot(document.querySelector('#root'));
  window.renderExample=m=>root.render(<main style={{padding:14,maxWidth:560}}>{validIllustratedMaterial(m)&&<TechMaterialFigure material={m}/>}</main>);
 `},bundle:true,format:'iife',jsx:'automatic',platform:'browser',write:false
});
const item={status:'approved',caption:'Только синтетическая схема для проверки интерфейса',path:['Узел А','Учебный разъём','Блок Б']};
const vals=[
 {id:'pressure',label:'Учебное давление',value:'7–8',unit:'бар',conditions:'Учебный замер после стабилизации',confirmed:true},
 {id:'voltage',label:'Учебное напряжение',value:'5',unit:'В',conditions:'Тестовый разъём без нагрузки',confirmed:true},
 {id:'unverified',label:'Несверенное значение',value:'33',unit:'В',conditions:'Источник не подтверждён',confirmed:false},
 {id:'missing',label:'Норма без условий',value:'63',unit:'бар',conditions:'',confirmed:true},
 {id:'fake',label:'Неизвестный параметр',value:'нет',unit:'В',conditions:'Только тест',confirmed:true},
 {id:'pressure',label:'Повтор характеристики',value:'99',unit:'бар',conditions:'Не использовать для проверки',confirmed:true},
];
const b=await chromium.launch();
try{
 await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async([width,height])=>{
  const p=await b.newPage({viewport:{width,height},locale:'ru-RU',reducedMotion:'reduce'});
  const errors=[],requests=[];p.on('pageerror',e=>errors.push(String(e)));p.on('request',r=>requests.push(r.url()));
  try{
   await p.setContent('<!doctype html><meta name="viewport" content="width=device-width"><div id="root"></div>');
   await p.addScriptTag({content:outputFiles[0].text});
   const draw=data=>p.evaluate(x=>window.renderExample(x),data);
   const controls=p.getByText('Характеристики',{exact:true});
   const figure=p.getByRole('figure');
   await draw(item);await figure.waitFor();assert.equal(await controls.count(),0);
   await draw({...item,characteristics:vals});await controls.waitFor();
   assert.equal(await p.getByText('Учебное давление',{exact:true}).isVisible(),false);
   await controls.press('Enter');
   await p.getByText('Учебное давление',{exact:true}).waitFor();
   await p.getByText(/7–8 бар/).waitFor();
   await p.getByText('Учебный замер после стабилизации',{exact:true}).waitFor();
   await p.getByText('Учебное напряжение',{exact:true}).waitFor();
   assert.equal(await controls.evaluate(e=>document.activeElement===e),true);
   for(const forbidden of vals.slice(2))assert.equal(await p.getByText(forbidden.label,{exact:true}).count(),0);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await draw({...item,status:'review',characteristics:vals});
   await controls.waitFor({state:'detached'});
   await p.getByText('Карта диагностики · на проверке',{exact:true}).waitFor();
   await draw({...item,characteristics:vals.slice(2,5)});
   await p.getByText('Схема связи',{exact:true}).waitFor();
   assert.equal(await controls.count(),0);
   assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
   console.log('PASS scoped optional TechBase characteristics',width,height);
  }finally{await p.close();}
 }));
}finally{await b.close();}
