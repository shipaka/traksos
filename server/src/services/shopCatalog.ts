// Offline-friendly reference catalog for heavy trucks and trailers.
// Records have no sale price. Bulk imports are never published automatically.
import { createHash } from 'node:crypto';
import { shopSearchPlan } from '../domain/shopSearchTerms.ts';
import {catalogAdmissionReason,catalogAdmissionMessage,catalogQueryContainsVin,catalogArticleContainsVin} from '../domain/shopCatalogAdmission.ts';
import {referenceDisplayKey,referenceNumberKey,referenceCanonicalArticle,referenceExactQueryNumber,referenceNumberCollisionMessage} from '../domain/shopReferenceIdentity.ts';
import type { Db } from '../db/index.ts';
import type { SettingsService } from './settings.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';
import { SHOP_CATEGORIES } from './shop.ts';
import { diagnosticExactReferences, diagnosticNumber } from './shopDiagnosticReferences.ts';

export interface CatalogEntryInput {
  brand: string;
  article: string;
  name: string;
  category: string;
  searchTerms?: string | null;
}
export interface CatalogBatchInput {
  sourceNote: string;
  rightsConfirmed: boolean;
  dryRun: boolean;
  rows: CatalogEntryInput[];
}
interface Validated extends CatalogEntryInput {
  brandKey: string;
  articleKey: string;
  numberKey: string;
  searchTerms: string | null;
}

function validateEntries(batch: CatalogBatchInput): Validated[] {
  if (!batch.rightsConfirmed) throw bad('rights_not_confirmed', 'Подтвердите право на использование данных');
  if (batch.sourceNote.trim().length < 3) throw bad('source_required', 'Укажите происхождение каталога');
  if (!batch.rows.length || batch.rows.length > 200) throw bad('batch_size', 'От 1 до 200 позиций за запрос');
  const seen = new Set<string>();
  const normalized = new Set<string>();
  return batch.rows.map((r, index) => {
    const brand = r.brand.trim().replace(/\s+/g, ' ');
    const article = r.article.trim().replace(/\s+/g, ' ');
    const name = r.name.trim().replace(/\s+/g, ' ');
    const searchTerms = r.searchTerms?.trim() || null;
    if (!brand || brand.length > 80 || article.length < 2 || article.length > 100 ||
        name.length < 2 || name.length > 120 || (searchTerms?.length ?? 0) > 400 ||
        !Object.prototype.hasOwnProperty.call(SHOP_CATEGORIES, r.category)) {
      throw bad('invalid_catalog_entry', `Проверьте бренд, артикул, название и категорию в строке ${index + 1}`);
    }
    const reason=catalogAdmissionReason({brand,article,name,searchTerms});
    if(reason)throw bad(reason,catalogAdmissionMessage(reason));
    const brandKey = referenceDisplayKey(brand);
    const articleKey = referenceDisplayKey(article);
    const numberKey=referenceNumberKey(articleKey);
    if(!numberKey)throw bad('invalid_catalog_entry','Нужен содержательный номер детали');
    const identity = JSON.stringify([brandKey, articleKey]);
    if (seen.has(identity)) throw bad('duplicate_catalog_entry', `Повтор артикула в загружаемой партии: ${brand} / ${article}`);
    const canonical=JSON.stringify([brandKey,numberKey]);
    if(normalized.has(canonical))throw bad('catalog_number_collision',referenceNumberCollisionMessage);
    seen.add(identity);normalized.add(canonical);
    return { brand, article, name, category: r.category, searchTerms, brandKey, articleKey, numberKey };
  });
}

export class ShopCatalogService {
  constructor(private db: Db, private settings: SettingsService) {}

  async importBatch(actor: AuthUser, batch: CatalogBatchInput) {
    if (!actor.roles.includes('admin')) throw forbidden();
    const rows = validateEntries(batch);
    const sourceNote = batch.sourceNote.trim();
    return this.db.tx(async (q) => {
      // Sequence values are allocated before commit. Serialize catalogue writers
      // before any row lock so a newer committed delta cannot hide an older one.
      if (!batch.dryRun) await q.query("select pg_advisory_xact_lock(hashtext('shop_catalog_reference_writer'))");
      const admin = await q.one<{id:string}>(
        "select id from users where id=$1 and status='active' and deleted_at is null "+
        "and 'admin'=any(roles) for share", [actor.id]);
      if (!admin) throw forbidden();
      const args: string[] = [];
      const params: string[] = [];
      for (const row of rows) {
        params.push(row.brandKey, row.numberKey);
        const n = params.length;
        args.push(`($${n - 1},$${n})`);
      }
      // Recheck the exact canonical group under the same writer lock used
      // by imports and review. A dry-run cannot reserve a number.
      const existing = await q.query<{ brand_key: string; article_key: string; number_key:string }>(
        `select brand_key, article_key, shop_catalog_reference_number(article_key) as number_key
           from shop_catalog_entries
          where (brand_key, shop_catalog_reference_number(article_key)) in (values ${args.join(',')})`, params);
      const present = new Set(existing.map((r) => JSON.stringify([r.brand_key, r.article_key])));
      const numberPresent=new Set(existing.map(r=>JSON.stringify([r.brand_key,r.number_key])));
      for(const row of rows){
        // Exact existing display-key import remains idempotent even if a
        // legacy formatting conflict is still pending. Never add a new
        // spelling to that group or rewrite an existing display record.
        if(!present.has(JSON.stringify([row.brandKey,row.articleKey]))&&
          numberPresent.has(JSON.stringify([row.brandKey,row.numberKey])))
          throw conflict('catalog_number_collision',referenceNumberCollisionMessage);
      }
      const newRows = rows.filter((r) => !present.has(JSON.stringify([r.brandKey, r.articleKey]))).length;
      if (batch.dryRun) return { dryRun: true, processed: rows.length, newRows,
        existingRows: rows.length - newRows, published: 0 };

      // Keep each batch atomic. Repeated identical file uploads do not undo prior review.
      // Changes to the reference (including its provenance) invalidate old verification.
      const ordered = [...rows].sort((a,b) => a.brandKey < b.brandKey ? -1 : a.brandKey > b.brandKey ? 1 :
        a.articleKey < b.articleKey ? -1 : a.articleKey > b.articleKey ? 1 : 0);
      for (const r of ordered) {
        await q.query(`insert into shop_catalog_entries(
          brand, article, brand_key, article_key, name, category, search_terms, source_note, updated_by)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
          on conflict (brand_key, article_key) do update set
            brand=excluded.brand, article=excluded.article, name=excluded.name,
            category=excluded.category, search_terms=excluded.search_terms,
            source_note=excluded.source_note, reviewed=false, reviewed_by=null,
            reviewed_at=null, updated_by=excluded.updated_by, updated_at=now()
          where (shop_catalog_entries.brand, shop_catalog_entries.article,
                 shop_catalog_entries.name, shop_catalog_entries.category,
                 shop_catalog_entries.search_terms, shop_catalog_entries.source_note)
             is distinct from
                (excluded.brand, excluded.article, excluded.name, excluded.category,
                 excluded.search_terms, excluded.source_note)`,
          [r.brand, r.article, r.brandKey, r.articleKey, r.name, r.category,
            r.searchTerms, sourceNote, actor.id]);
      }
      // Capture membership even for an idempotent upload (ON CONFLICT WHERE
      // may return no row). The same transaction/lock protects this snapshot.
      // Audit only opaque entry IDs and a versioned digest, not raw row data.
      const exactParams = ordered.flatMap(r => [r.brandKey, r.articleKey]);
      const membership = await q.query<{id:string}>(
        `select id from shop_catalog_entries
          where (brand_key, article_key) in (values ${args.join(',')}) order by id`, exactParams);
      if (membership.length !== rows.length || new Set(membership.map(r => r.id)).size !== rows.length)
        throw new Error('catalog_import_membership_mismatch');
      const batchDigestSha256 = createHash('sha256').update(JSON.stringify([
        'shop.catalog.import.v1', sourceNote,
        ordered.map(r => [r.brand, r.article, r.name, r.category, r.searchTerms]),
      ])).digest('hex');
      await q.query('insert into audit_log(actor_id, action, target, data) values ($1,$2,$3,$4)',
        [actor.id, 'shop.catalog_import', null, { count: rows.length, newRows, sourceNote,
          receiptVersion: 1, batchDigestSha256, entryIds: membership.map(r => r.id),
          rightsConfirmed: true }]);
      return { dryRun: false, processed: rows.length, newRows,
        existingRows: rows.length - newRows, published: 0 };
    });
  }

  /** Small revision check for the reviewed, reference-only catalog. */
  async indexManifest() {
    const settings = await this.settings.get('shop');
    if (!settings.enabled) return { enabled: false, revision: '0', count: 0 };
    const snapshot = await this.db.one<{ n: number; revision: string }>(`select
      (select count(*)::int from shop_catalog_entries where reviewed=true) as n,
      (select coalesce(max(seq),0)::text from shop_catalog_reference_changes) as revision`);
    return { enabled: true, revision: snapshot?.revision ?? '0', count: snapshot?.n ?? 0 };
  }

  /** Snapshot: six small strings per entry, ordered by UUID for cursor paging. */
  async indexPage(after: string | null, limit = 750) {
    const settings = await this.settings.get('shop');
    if (!settings.enabled) return { enabled: false, rows: [], next: null };
    const take = Number.isFinite(limit) ? Math.max(1, Math.min(1000, Math.floor(limit))) : 750;
    const pages = await this.db.query<any>(
      `select id, category, brand, article, name, search_terms from shop_catalog_entries
       where reviewed=true and ($1::uuid is null or id>$1::uuid)
       order by id limit $2`, [after, take + 1]);
    const chunks = pages.slice(0, take);
    const next = pages.length > take ? chunks[chunks.length - 1].id : null;
    return {
      enabled: true,
      rows: chunks.map((p: any) => [p.id, p.category, p.brand, p.article, p.name, p.search_terms]),
      next,
    };
  }

  /** Deltas include explicit tombstones for revoked or deleted references. */
  async indexChanges(after: string, limit = 750) {
    const settings = await this.settings.get('shop');
    if (!settings.enabled) return { enabled: false, rows: [], next: null, revision: '0' };
    if (!/^\d{1,19}$/.test(after) || BigInt(after) > 9223372036854775807n)
      throw bad('bad_cursor', 'Неверная версия справочника');
    const take = Number.isFinite(limit) ? Math.max(1, Math.min(1000, Math.floor(limit))) : 750;
    // Revision and page must observe the same PostgreSQL statement snapshot.
    // LEFT JOIN LATERAL retains the watermark even when the page is empty.
    const snapshot = await this.db.query<any>(
      `with watermark as (select coalesce(max(seq),0) as revision from shop_catalog_reference_changes)
       select w.revision::text as revision, e.*
       from watermark w left join lateral (
         select c.seq::text as seq, c.seq as seq_order, c.entry_id, c.removed,
           p.id, p.reviewed, p.category, p.brand, p.article, p.name, p.search_terms
         from shop_catalog_reference_changes c
         left join shop_catalog_entries p on p.id=c.entry_id
         where c.seq>$1::bigint and c.seq<=w.revision
         order by c.seq limit $2
       ) e on true order by e.seq_order`, [after, take + 1]);
    const revision = snapshot[0]?.revision ?? '0';
    const events = snapshot.filter(p=>p.seq !== null);
    const page = events.slice(0, take);
    return {
      enabled: true,
      rows: page.map((p: any) => p.removed || !p.reviewed || !p.id
        ? [p.seq, p.entry_id]
        : [p.seq, p.entry_id, p.category, p.brand, p.article, p.name, p.search_terms]),
      next: events.length > take ? page[page.length - 1].seq : null,
      revision,
    };
  }

  async stats() {
    const s = await this.db.one<{ total: number; approved: number; pending: number }>(
      `select count(*)::int as total, count(*) filter (where reviewed)::int as approved,
       count(*) filter (where not reviewed)::int as pending from shop_catalog_entries`);
    return s ?? { total: 0, approved: 0, pending: 0 };
  }

  async adminList(query: string, state: string, page = 0) {
    const take = 40;
    const offset = Number.isFinite(page) ? Math.min(1000, Math.max(0, Math.floor(page))) * take : 0;
    const filters: string[] = [];
    const params: unknown[] = [];
    if (state === 'pending' || state === 'approved') {
      params.push(state === 'approved');
      filters.push(`reviewed=$${params.length}`);
    }
    const terms = query.trim().slice(0, 100).split(/\s+/).filter(Boolean).slice(0, 5);
    for (const term of terms) {
      params.push(term);
      const p = '$' + params.length;
      filters.push(`(position(lower(${p}) in lower(name))>0
        or position(lower(${p}) in lower(brand))>0
        or position(lower(${p}) in lower(article))>0)`);
    }
    const where = filters.length ? 'where ' + filters.join(' and ') : '';
    const count = await this.db.one<{ n: number }>(
      `select count(*)::int as n from shop_catalog_entries ${where}`, params);
    const rows = await this.db.query(
      `select id, brand, article, name, category, search_terms as "searchTerms",
        source_note as "sourceNote", reviewed, updated_at as "updatedAt"
        from shop_catalog_entries ${where}
        order by reviewed asc, updated_at desc, id limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, take, offset]);
    return { items: rows, total: count?.n ?? 0, page: offset / take, limit: take };
  }

  async review(actor: AuthUser, id: string, approved: boolean, expected?: {
    expectedUpdatedAt?: string;
    expectedName?: string;
    expectedSourceNote?: string;
    expectedBrand?: string;
    expectedArticle?: string;
    expectedCategory?: string;
    expectedSearchTerms?: string | null;
  }) {
    if (!actor.roles.includes('admin')) throw forbidden();
    return this.db.tx(async (q) => {
      await q.query("select pg_advisory_xact_lock(hashtext('shop_catalog_reference_writer'))");
      const admin = await q.one<{id:string}>(
        "select id from users where id=$1 and status='active' and deleted_at is null "+
        "and 'admin'=any(roles) for share", [actor.id]);
      if (!admin) throw forbidden();
      // Import ON CONFLICT updates and moderator approvals must serialize on
      // the SAME row. Checking provenance outside this transaction allowed a
      // concurrent re-import to turn an unreviewed replacement into approved.
      const row = await q.one<{
        id: string; source_note: string; name: string; brand: string; brand_key:string;
        article: string; article_key:string; category: string; search_terms: string | null;
        reviewed: boolean; updated_at: Date | string;
      }>(
        'select id, source_note, name, brand, brand_key, article, article_key, category, search_terms, reviewed, updated_at ' +
        'from shop_catalog_entries where id=$1 for update', [id]);
      if (!row) throw notFound('Позиция каталога не найдена');
      if (expected?.expectedUpdatedAt) {
        const oldTime = new Date(expected.expectedUpdatedAt).getTime();
        const currentTime = new Date(row.updated_at).getTime();
        if (!Number.isFinite(oldTime) || oldTime !== currentTime ||
            (expected.expectedName !== undefined && expected.expectedName !== row.name) ||
            (expected.expectedSourceNote !== undefined &&
             expected.expectedSourceNote !== row.source_note) ||
            (expected.expectedBrand !== undefined && expected.expectedBrand !== row.brand) ||
            (expected.expectedArticle !== undefined && expected.expectedArticle !== row.article) ||
            (expected.expectedCategory !== undefined && expected.expectedCategory !== row.category) ||
            (expected.expectedSearchTerms !== undefined &&
             expected.expectedSearchTerms !== row.search_terms)) {
          throw bad('catalog_entry_changed',
            'Запись изменена другим участником. Обновите список и проверьте её повторно.');
        }
      }
      if (approved && row.source_note.trim().length < 3)
        throw bad('missing_provenance', 'Для публикации необходим источник проверки');
      if(approved){
        const reason=catalogAdmissionReason({brand:row.brand,article:row.article,name:row.name,searchTerms:row.search_terms});
        if(reason)throw bad(reason,catalogAdmissionMessage(reason));
        const other=await q.one<{id:string}>(`select id from shop_catalog_entries
          where reviewed=true and brand_key=$1 and shop_catalog_reference_number(article_key)=shop_catalog_reference_number($2)
          and id<>$3 limit 1`,[row.brand_key,row.article_key,id]);
        if(other)throw conflict('catalog_number_collision',referenceNumberCollisionMessage);
      }
      if (row.reviewed === approved) return { ok: true, reviewed: approved, unchanged: true };
      await q.query(`update shop_catalog_entries set reviewed=$2,
        reviewed_by=case when $2 then $3::uuid else null end,
        reviewed_at=case when $2 then now() else null end,
        updated_at=now() where id=$1`, [id, approved, actor.id]);
      await q.query('insert into audit_log(actor_id, action, target, data) values ($1,$2,$3,$4)',
        [actor.id, 'shop.catalog_review', id, { reviewed: approved }]);
      return { ok: true, reviewed: approved, unchanged: false };
    });
  }

  /** Exact article; share the same reviewed/availability boundary as search. */
  async reviewedExactArticle(article: string) {
    const setting = await this.settings.get('shop');
    if (!setting.enabled || catalogArticleContainsVin(article)) return [];
    const normalized=referenceCanonicalArticle(article);
    if(!normalized)return [];
    return this.db.query<{article:string;brand:string;name:string}>(
      'select article, brand, name from shop_catalog_entries where reviewed=true and shop_catalog_reference_number(article_key)=$1 order by brand, name, id limit 24',
      [normalized]);
  }

  /** Explicit exact-number lookup only. No product, review, fitment or supplier reads. */
  async diagnosticSearch(query:string,category:string,page:string){
    const setting=await this.settings.get('shop');
    if(!setting.enabled)return {enabled:false,diagnosticReferences:[]};
    if(!['all','trailer_ebs'].includes(category)||page!=='0'||!diagnosticNumber(query))
      throw bad('bad_diagnostic_reference','Введите точный номер детали (9–11 цифр)');
    return {enabled:true,diagnosticReferences:diagnosticExactReferences(query)};
  }

  /** Confirmed catalog-only results are informational, never directly purchasable.
   * Storefront closure still blocks public discovery. */
  async search(query: string, category: string, page = 0) {
    const setting = await this.settings.get('shop');
    if (!setting.enabled) return { enabled: false, items: [], total: 0, page: 0, limit: 24 };
    if(catalogQueryContainsVin(query))return {enabled:true,items:[],total:0,page:0,limit:24};
    if (category && category !== 'all' && !Object.prototype.hasOwnProperty.call(SHOP_CATEGORIES, category))
      throw bad('bad_category', 'Неизвестный раздел каталога');
    const params: unknown[] = [];
    const filters = ['reviewed=true'];
    if (category && category !== 'all') {
      params.push(category);
      filters.push(`category=$${params.length}`);
    }
    const {terms,requiredCategory,nameTerms,anyNameTerms,blockedNameTerms,categories,requiresClarification}=shopSearchPlan(query);
    if(requiresClarification)return { enabled:true, items:[], total:0, page:0, limit:24 };
    if(categories){params.push(categories);filters.push(`category=any($${params.length}::text[])`);}
    for(const word of nameTerms??[]){params.push(word);filters.push(`position($${params.length} in lower(name))>0`);}
    if(anyNameTerms){params.push(anyNameTerms);filters.push(`exists (select 1 from unnest($${params.length}::text[]) as stem where position(stem in lower(name))>0)`);}
    if(requiredCategory){params.push(requiredCategory);filters.push(`category=$${params.length}`);}
    for(const word of blockedNameTerms??[]){params.push(word);filters.push(`position($${params.length} in lower(name))=0`);}
    const termFilters:string[]=[];
    for (const term of terms) {
      params.push(term);
      const p = '$' + params.length;
      termFilters.push(`(position(lower(${p}) in lower(name))>0 or
        position(lower(${p}) in lower(brand))>0 or
        position(lower(${p}) in lower(article))>0 or
        position(lower(${p}) in lower(coalesce(search_terms,'')))>0)`);
    }
    // Preserve every ordinary title/jargon/section condition; add only an
    // exact canonical alternative for archive-style number-shaped queries.
    const normalized=!requiredCategory&&!categories&&!nameTerms&&!anyNameTerms&&!blockedNameTerms&&
      !catalogArticleContainsVin(query)?referenceExactQueryNumber(query):null;
    if(normalized&&termFilters.length){
      params.push(normalized);
      filters.push(`((${termFilters.join(' and ')}) or shop_catalog_reference_number(article_key)=$${params.length})`);
    }else filters.push(...termFilters);
    const where = filters.join(' and ');
    const safePage = Number.isFinite(page) ? Math.min(1000, Math.max(0, Math.floor(page))) : 0;
    const total = await this.db.one<{ n: number }>(
      `select count(*)::int as n from shop_catalog_entries where ${where}`, params);
    const items = await this.db.query<{id:string;brand:string;article:string;name:string;category:string}>(
      `select id, brand, article, name, category from shop_catalog_entries
       where ${where} order by name, brand, article, id limit $${params.length + 1}
       offset $${params.length + 2}`, [...params, 24, safePage * 24]);
    return { enabled: true, items, total: total?.n ?? 0, page: safePage, limit: 24 };
  }
}
