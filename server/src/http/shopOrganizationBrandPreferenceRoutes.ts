import type {Db} from '../db/index.ts';
import {bad,type Ctx,type Router} from './router.ts';
import {ShopOrganizationBrandPreferences,type OrgBrandAuthority} from '../services/shopOrganizationBrandPreferences.ts';
import type {ShopService} from '../services/shop.ts';
import type {ShopCatalogService} from '../services/shopCatalog.ts';

export const ORG_BRAND_READ='/api/shop/organization-brand-preferences/read';
export const ORG_BRAND_WRITE='/api/shop/organization-brand-preferences';
export const ORG_BRAND_BROWSE='/api/shop/organization-preferred-browse';
export const ORG_BRAND_CAPABILITY='/api/shop/organization-brand-preferences/capability';
export const ORG_BRAND_CHOICES='/api/shop/organization-brand-choices';

// No fallback to personal settings, legacy owner_id or staged membership alone.
export function registerShopOrganizationBrandPreferenceRoutes(r:Router,db:Db,options:{
  enabled?:boolean;authority?:OrgBrandAuthority;shopEnabled:()=>Promise<boolean>;
  browse?:{shop:ShopService;catalog:ShopCatalogService};
}){
  if(options.enabled!==true||db.driver!=='pg'||typeof options.authority!=='function')return false;
  const service=new ShopOrganizationBrandPreferences(db,options.authority);
  const guard=async(c:Ctx)=>{
    if(c.query.toString()!=='')throw bad('validation','Передайте параметры в теле запроса');
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
  };
  r.post(ORG_BRAND_READ,true,async(c:Ctx)=>{
    await guard(c);
    return service.read(c.user,c.headers.authorization,c.body);
  });
  r.put(ORG_BRAND_WRITE,true,async(c:Ctx)=>{
    await guard(c);
    return service.change(c.user,c.headers.authorization,c.body);
  });
  r.post(ORG_BRAND_CAPABILITY,true,async(c:Ctx)=>{
    await guard(c);
    const result=await service.capability(c.user,c.headers.authorization,c.body);
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
    return {...result,canBrowse:result.canBrowse&&!!options.browse};
  });
  r.post(ORG_BRAND_CHOICES,true,async(c:Ctx)=>{
    await guard(c);
    const result=await service.choices(c.user,c.headers.authorization,c.body);
    if(!await options.shopEnabled())throw bad('shop_closed','Магазин закрыт');
    return result;
  });
  const browse=options.browse;
  if(browse)r.post(ORG_BRAND_BROWSE,true,async(c:Ctx)=>{
    await guard(c);
    return service.browse(c.user,c.headers.authorization,c.body,browse.shop,browse.catalog,options.shopEnabled);
  });
  return true;
}
