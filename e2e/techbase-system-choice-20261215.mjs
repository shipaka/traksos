export async function systemChoice(page,name){
 const grid=page.locator('.techbase-tree-options');
 await grid.getByRole('button').first().waitFor();
 const target=grid.getByRole('button',{name,exact:true});
 const pages=page.locator('.techbase-tree-pages');
 const previous=pages.getByRole('button',{name:'Предыдущая',exact:true});
 const next=pages.getByRole('button',{name:'Следующая',exact:true});
 const status=pages.getByRole('status');
 async function move(button){
  const before=(await status.innerText()).trim();
  await button.click();
  await status.getByText(before,{exact:true}).waitFor({state:'hidden'});
 }
 if(await target.count()===0){
  while(await previous.count()>0&&await previous.isEnabled())await move(previous);
  while(await target.count()===0&&await next.count()>0&&await next.isEnabled())await move(next);
 }
 await target.waitFor({state:'visible'});
 return target;
}

// A legacy material keeps its own route, even beside new structured blocks.
export async function legacyDiagnosticChoice(page){
 const grid=page.locator('.techbase-tree-options');
 const type=grid.getByRole('button',{name:'Диагностика',exact:true});
 const blockTitle=page.getByRole('heading',{name:'Блок',exact:true});
 await blockTitle.or(type).first().waitFor();
 if(await blockTitle.isVisible()){
  await (await systemChoice(page,'Блок не указан')).click();
  await page.getByRole('navigation',{name:'Путь по каталогу'}).getByRole('button',{name:'Блок не указан',exact:true}).waitFor();
 }
 await type.click();
}
