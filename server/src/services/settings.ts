import type { Db, Queryable } from '../db/index.ts';
import { legacyCashFixtureEnabled, shopFixtureEnabled, mockCheckoutFixtureEnabled, isolatedSandboxMockEnabled } from '../domain/paymentPolicy.ts';
import { conflict } from '../http/router.ts';
import { defaultSettings, type Settings, type SettingsKey } from '../domain/defaults.ts';

/** Настройки площадки: значения по умолчанию + то, что поменял админ. Кэш на 5 секунд. */
export class SettingsService {
  private cache: { at: number; value: Settings } | null = null;
  private cacheVersion = 0;
  constructor(private db: Db) {}

  private applyPolicy(merged: Pick<Settings, 'legal' | 'payments' | 'shop'>) {
    // Brand identity is immutable even when old admin settings exist in the database.
    merged.legal.brand = 'TrakSOS';
    // Existing database settings cannot reactivate a cancelled cash policy.
    merged.payments.cash = legacyCashFixtureEnabled();
    // This build has MOCK acquiring only. No bank-confirmed online or invoice
    // checkout can be enabled by an old DB value or stale admin interface.
    // Only the isolated fake-user sandbox gets built-in mock checkout. Live
    // production remains closed regardless of a restored database setting.
    merged.payments.online = isolatedSandboxMockEnabled() || (mockCheckoutFixtureEnabled() && !!merged.payments.online);
    merged.payments.invoice = isolatedSandboxMockEnabled() || (mockCheckoutFixtureEnabled() && !!merged.payments.invoice);
    // An old admin toggle or restored DB must not reopen the unreleased store.
    merged.shop.enabled = shopFixtureEnabled() && !!merged.shop.enabled;
  }

  private mergeRows(rows:{key:string;value:any}[]):Settings {
    const merged: any = structuredClone(defaultSettings);
    for (const r of rows) {
      if (Object.hasOwn(defaultSettings, r.key) && r.value !== null &&
          typeof r.value === 'object' && !Array.isArray(r.value) &&
          typeof merged[r.key] === 'object' && !Array.isArray(merged[r.key])) {
        merged[r.key] = { ...merged[r.key], ...r.value };
      }
    }
    this.applyPolicy(merged);
    return merged;
  }

  /** Fresh canonical snapshot inside the planning transaction. No stale cache,
   * no extra pool connection; same locks as settings.set on relevant keys. */
  async plannedCheckoutSnapshot(q:Queryable):Promise<Settings>{
    for(const key of ['amount','cancel','dispatch','fees','legal','payments','pricing'])
      await q.query('select pg_advisory_xact_lock(hashtext($1))',['traksos-settings:'+key]);
    return this.mergeRows(await q.query<{key:string;value:any}>('select key,value from settings'));
  }

  async all(q?:Queryable): Promise<Settings> {
    // A caller holding a transaction must not borrow a second connection
    // when the global cache expires under concurrent settlement.
    if(q)return this.mergeRows(await q.query<{key:string;value:any}>('select key, value from settings'));
    const age = this.cache ? Date.now() - this.cache.at : Infinity;
    if (this.cache && age >= 0 && age < 5_000) return structuredClone(this.cache.value);
    const version = this.cacheVersion;
    const rows = await this.db.query<{ key: string; value: any }>('select key, value from settings');
    const merged=this.mergeRows(rows);
    // An in-flight SELECT from before a completed admin write must not
    // repopulate the cache with a stale snapshot after set() invalidates it.
    if (version === this.cacheVersion)
      this.cache = { at: Date.now(), value: merged };
    // Consumers may transform a result locally; never expose the shared
    // cached object or its nested collections as mutable configuration.
    return structuredClone(merged);
  }

  async get<K extends SettingsKey>(key: K,q?:Queryable): Promise<Settings[K]> {
    return (await this.all(q))[key];
  }

  // Editor snapshots must not come from another server instance's cached read.
  async dispatchForEdit():Promise<Settings['dispatch']>{
    return this.mergeRows(await this.db.query<{key:string;value:any}>("select key,value from settings where key='dispatch'")).dispatch;
  }

  async set<K extends SettingsKey>(key: K, patch: Partial<Settings[K]>, actorId: string | null, expected?:Partial<Settings[K]>) {
    if (!Object.hasOwn(defaultSettings, key)) throw new Error(`Нет такой настройки: ${key}`);
    // Key-level advisory lock serializes independent app instances, including
    // the first INSERT when the settings row does not exist yet. Read/merge,
    // policy clamps, durable value and audit must commit as ONE operation.
    const committed = await this.db.tx(async q => {
      await q.query('select pg_advisory_xact_lock(hashtext($1))', ['traksos-settings:' + key]);
      const current = (await q.one<{ value: any }>(
        'select value from settings where key=$1 for update', [key]))?.value ?? {};
      const stored = current !== null && typeof current === 'object' && !Array.isArray(current) ? current : {};
      if(expected){
        const effective={...defaultSettings[key],...stored} as Record<string,unknown>;
        for(const [field,prior] of Object.entries(expected)){
          if(effective[field]!==prior)throw conflict('settings_changed','Настройки изменились в другом сеансе. Перечитайте актуальные значения.');
        }
      }
      const value = { ...stored, ...patch };
      // Only these documented nested editors have member-patch semantics.
      // Preserve the existing/default siblings inside the same advisory lock.
      const member=key==='pricing'?'consult':key==='cancel'?'scale':null;
      if(member&&Object.hasOwn(patch,member)){
        const object=(v:any)=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v:{};
        (value as any)[member]={...object((defaultSettings[key] as any)[member]),...object(stored[member]),...object((patch as any)[member])};
      }
      if (key === 'legal') (value as { brand?: string }).brand = 'TrakSOS';
      if (key === 'payments') {
        const v = value as { cash?: boolean; online?: boolean; invoice?: boolean };
        v.cash = legacyCashFixtureEnabled();
        v.online = isolatedSandboxMockEnabled() || (mockCheckoutFixtureEnabled() && !!v.online);
        v.invoice = isolatedSandboxMockEnabled() || (mockCheckoutFixtureEnabled() && !!v.invoice);
      }
      if (key === 'shop')
        (value as { enabled?: boolean }).enabled = shopFixtureEnabled() &&
          !!(value as { enabled?: boolean }).enabled;
      await q.query(
        `insert into settings(key, value, updated_by) values ($1,$2,$3)
         on conflict (key) do update set value = excluded.value,
           updated_at = now(), updated_by = excluded.updated_by`,
        [key, value, actorId],
      );
      await q.query('insert into audit_log(actor_id, action, target, data) values ($1,$2,$3,$4)', [
        actorId, 'settings.update', key, patch,
      ]);
      // Return this transaction's committed section, not an unrelated later SELECT.
      const result = structuredClone(defaultSettings);
      Object.assign(result, { [key]: { ...result[key], ...value } });
      this.applyPolicy(result);
      return result[key];
    });
    this.cacheVersion++;
    this.cache = null;
    return committed;
  }
}
