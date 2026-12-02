import type {Db} from '../db/index.ts';
import {bad,type Ctx,type Router} from './router.ts';
import {ShopBrandPreferences} from '../services/shopBrandPreferences.ts';
import {assertShopBrandPreferenceGate} from '../services/shopBrandPreferenceGate.ts';
import type {ShopService} from '../services/shop.ts';
import type {ShopCatalogService} from '../services/shopCatalog.ts';

export const SHOP_BRAND_PREFERENCE_PATH='/api/shop/brand-preferences';
export const SHOP_BRAND_PREFERENCE_RECEIPT_PATH='/api/shop/brand-preferences/receipt';
export const SHOP_BRAND_PREFERENCE_HISTORY_PATH='/api/shop/brand-preferences/history';
export const SHOP_PREFERRED_BROWSE_PATH='/api/shop/preferred-browse';
export const SHOP_BRAND_CHOICES_PATH='/api/shop/brand-choices';

// Registered only for explicitly enabled disposable shop fixtures in createApp.
// Only personal preferences; no caller-provided user or organization ID.
export function registerShopBrandPreferenceRoutes(r:Router,db:Db,options:{enabled?:boolean;shopEnabled:()=>Promise<boolean>;browse?:{shop:ShopService;catalog:ShopCatalogService}}){
  if(options.enabled!==true||db.driver!=='pg')return false;
  const preferences=new ShopBrandPreferences(db,assertShopBrandPreferenceGate);
  r.get(SHOP_BRAND_PREFERENCE_PATH,true,async(c:Ctx)=>{
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
    const values=c.query.getAll('category');
    if(values.length!==1||[...c.query.keys()].some(k=>k!=='category'))throw bad('validation','Выберите одну категорию');
    const result=await preferences.read(c.user,c.headers.authorization,values[0]);
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
    return result;
  });
  r.put(SHOP_BRAND_PREFERENCE_PATH,true,async(c:Ctx)=>{
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
    if(c.query.toString()!=='')throw bad('validation','Передайте параметры в теле запроса');
    return preferences.change(c.user,c.headers.authorization,c.body);
  });
  r.post(SHOP_BRAND_PREFERENCE_RECEIPT_PATH,true,async(c:Ctx)=>{
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
    if(c.query.toString()!=='')throw bad('validation','Передайте параметры в теле запроса');
    const result=await preferences.receipt(c.user,c.headers.authorization,c.body);
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
    return result;
  });
  r.post(SHOP_BRAND_PREFERENCE_HISTORY_PATH,true,async(c:Ctx)=>{
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
    if(c.query.toString()!=='')throw bad('validation','Передайте параметры в теле запроса');
    const result=await preferences.history(c.user,c.headers.authorization,c.body);
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
    return result;
  });
  r.post(SHOP_BRAND_CHOICES_PATH,true,async(c:Ctx)=>{
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
    if(c.query.toString()!=='')throw bad('validation','Передайте параметры в теле запроса');
    const result=await preferences.choices(c.user,c.headers.authorization,c.body);
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
    return result;
  });
  const browse=options.browse;
  if(browse)r.post(SHOP_PREFERRED_BROWSE_PATH,true,async(c:Ctx)=>{
    if(c.query.toString()!=='')throw bad('validation','Передайте параметры в теле запроса');
    return preferences.browse(c.user,c.headers.authorization,c.body,browse.shop,browse.catalog,options.shopEnabled);
  });
  return true;
}
