import type {Db} from '../db/index.ts';
import {bad,type Ctx,type Router} from './router.ts';
import {ShopBrandPreferences} from '../services/shopBrandPreferences.ts';

export const SHOP_BRAND_PREFERENCE_PATH='/api/shop/brand-preferences';

// Do not register until the candidate schema and feature gate are approved.
// Only personal preferences; no caller-provided user or organization ID.
export function registerShopBrandPreferenceRoutes(r:Router,db:Db,options:{enabled?:boolean;shopEnabled:()=>Promise<boolean>}){
  if(options.enabled!==true||db.driver!=='pg')return false;
  const preferences=new ShopBrandPreferences(db);
  r.get(SHOP_BRAND_PREFERENCE_PATH,true,async(c:Ctx)=>{
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
    const values=c.query.getAll('category');
    if(values.length!==1||[...c.query.keys()].some(k=>k!=='category'))throw bad('validation','Выберите одну категорию');
    return preferences.read(c.user,c.headers.authorization,values[0]);
  });
  r.put(SHOP_BRAND_PREFERENCE_PATH,true,async(c:Ctx)=>{
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
    if(c.query.toString()!=='')throw bad('validation','Передайте параметры в теле запроса');
    return preferences.change(c.user,c.headers.authorization,c.body);
  });
  return true;
}
