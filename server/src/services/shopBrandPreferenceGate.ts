import type {Queryable} from '../db/index.ts';
import {bad} from '../http/router.ts';
import {shopFixtureEnabled} from '../domain/paymentPolicy.ts';

/** Use only inside the personal preference transaction, before account locks.
 * The row lock orders preferences against SettingsService.set and direct SQL
 * updates/deletes. Missing or malformed settings fail closed. No new setting.
 */
export async function assertShopBrandPreferenceGate(q:Queryable,env:NodeJS.ProcessEnv=process.env):Promise<void>{
  const closed=()=>bad('shop_closed','Магазин закрыт');
  if(!shopFixtureEnabled(env))throw closed();
  const row=await q.one<{value:unknown}>("select value from settings where key='shop' for share");
  const value=row?.value;
  if(!value||typeof value!=='object'||Array.isArray(value)||
      (value as Record<string,unknown>).enabled!==true||!shopFixtureEnabled(env))throw closed();
}
