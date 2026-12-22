import type { Db } from '../db/index.ts';
import { sandboxShopEnabled } from '../domain/paymentPolicy.ts';

/** Called after the isolated DB and provider checks in config.ts.
 * Supply a first-run default without undoing an administrator's later closure.
 */
export async function prepareSandboxShop(db: Db, env: NodeJS.ProcessEnv = process.env) {
  if (!sandboxShopEnabled(env)) return;
  await db.tx(async q => {
    await q.query('select pg_advisory_xact_lock(hashtext($1))', ['traksos-settings:shop']);
    await q.query(`insert into settings(key,value) values ('shop','{"enabled":true}'::jsonb)
      on conflict (key) do update set value=settings.value || excluded.value, updated_at=now()
      where jsonb_typeof(settings.value)='object' and not (settings.value ? 'enabled')`);
  });
}
