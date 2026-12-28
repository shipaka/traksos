import {modelSearch,scopedModelTerms} from './shopModels.ts';
// Магазин: товары добавляет админ вручную; клиент — корзина и заказ; админ ведёт заказы и может закрыть магазин одной кнопкой.

import {fitColumn,matchedIds,type ShopTarget} from './shopFitment.ts';
import {archivePage,archiveSeed,safePart,numberKey,type ArchivePart} from './shopArchive.ts';
import {originalLookup} from './shopOriginals.ts';
import {shopOffers} from './shopOffers.ts';
import {findSuppliedExactReference} from './shopSuppliedExact.ts';
import { createHash } from 'node:crypto';
import { shopSearchPlan,referenceExactQueryNumber } from '../domain/shopSearchTerms.ts';
import type { Db } from '../db/index.ts';
import {technicalFilterPredicate,type ShopTechnicalFilter} from '../domain/shopTechnicalSpecs.ts';
import type { Notifier } from './notify.ts';
import type { SettingsService } from './settings.ts';
import { bad, conflict, forbidden, notFound, type AuthUser } from '../http/router.ts';

export const SHOP_CATEGORIES: Record<string, string> = {
  traksos: 'Разработки TrakSOS',
  kit: 'Наборы', socket: 'Розетки', plug: 'Разъёмы', cable: 'Провода', light: 'Свет', fuse: 'Предохранители', air: 'Пневматика', other: 'Разное',
  engine: 'Двигатель', fuel: 'Топливная система', cooling: 'Охлаждение', filtration: 'Фильтры и расходники',
  transmission: 'КПП и сцепление', drivetrain: 'Кардан и редуктор', brakes: 'Тормозная система',
  steer: 'Рулевое управление', suspension: 'Подвеска', electric: 'Электрика',
  sensors: 'Датчики и управление', exhaust: 'Выпускная система',
  hydraulic: 'Гидравлика', cabin: 'Кабина и кузов', wheels: 'Колёса и ступицы',
  trailer_axles: 'Оси прицепов', trailer_brakes: 'Тормоза прицепов',
  trailer_ebs: 'ABS / EBS прицепов', trailer_suspension: 'Подвеска прицепов',
  trailer_coupling: 'Сцепные устройства', trailer_body: 'Кузов и фурнитура',
  trailer_lights: 'Фонари прицепов', trailer_air: 'Пневматика прицепов',
  trailer_wheels: 'Колёса и ступицы прицепов',
  fasteners:'Крепёж', bearings:'Подшипники, втулки и шарниры', climate:'Отопление и кондиционер',
  seals: 'Прокладки и уплотнения', tools: 'Инструменты и дорожные товары',
};
/** Grouped navigation for heavy trucks and trailers; legacy categories remain valid. */
export const SHOP_CATEGORY_GROUPS = [
  { id: 'truck', title: 'Грузовые автомобили', categories: [
    'engine', 'fuel', 'cooling', 'filtration', 'transmission', 'drivetrain', 'brakes', 'steer',
    'suspension', 'electric', 'sensors', 'exhaust', 'hydraulic', 'cabin', 'climate', 'wheels',
  ] },
  { id: 'trailer', title: 'Прицепы и полуприцепы', categories: [
    'trailer_axles', 'trailer_brakes', 'trailer_ebs', 'trailer_suspension',
    'trailer_coupling', 'trailer_body', 'trailer_lights', 'trailer_air', 'trailer_wheels',
  ] },
  { id: 'universal', title: 'Универсальные запчасти и помощь в дороге', categories: [
    'socket', 'plug', 'cable', 'light', 'fuse', 'air', 'fasteners', 'bearings', 'seals', 'tools', 'kit', 'other',
  ] },
];

export const SHOP_STATUS: Record<string, string> = {
  new: 'Новый', confirmed: 'Подтверждён', ready: 'Собран, ждёт', shipped: 'В пути', done: 'Получен', cancelled: 'Отменён',
};
const NEXT: Record<string, string[]> = { new: ['confirmed', 'cancelled'], confirmed: ['ready', 'shipped', 'cancelled'], ready: ['shipped', 'done', 'cancelled'], shipped: ['done', 'cancelled'] };
const MIMES = ['image/jpeg', 'image/png', 'image/webp'];
// Read authorization belongs to the same SQL snapshot as the private order.
// An old session or historical created_by alone never grants fleet access.
const SHOP_ORDER_READ_ACL = `exists (
  select 1 from users buyer where buyer.id=$2 and buyer.status='active' and buyer.deleted_at is null
    and buyer.roles && '{client,driver,master,tow,service}'::text[]
    and ((buyer.owner_id is null and buyer.id=s.client_id)
      or (buyer.owner_id=s.client_id and 'driver'=any(buyer.roles) and s.created_by=buyer.id
        and exists(select 1 from users owner where owner.id=buyer.owner_id and owner.status='active' and owner.deleted_at is null)
        and (s.vehicle_id is null or exists(select 1 from vehicles v
          where v.id=s.vehicle_id and v.owner_id=s.client_id and v.driver_id=buyer.id))))
)`;


export interface ProductInput {
  category?: string; name?: string; spec?: string | null; description?: string | null; price?: number; stock?: number | null;
  leadDays?: number; isKit?: boolean; active?: boolean; sort?: number; photoDataUrl?: string | null;
  brand?: string | null; article?: string | null; searchTerms?: string | null;
}

const view = (p: any) => ({
  id: p.id, category: p.category, categoryName: SHOP_CATEGORIES[p.category] ?? p.category, name: p.name, spec: p.spec, description: p.description,
  price: p.price, stock: p.stock, inStock: p.stock != null && p.stock > 0, leadDays: p.lead_days, isKit: p.is_kit, active: p.active, sort: p.sort,
  hasPhoto: !!p.photo_mime, photoVersion: p.updated_at ? new Date(p.updated_at).getTime() : 0,
  brand: p.brand ?? null, article: p.article ?? null, searchTerms: p.search_terms ?? null,
});

export class ShopService {
  constructor(private db: Db, private notifier: Notifier, private settings: SettingsService, private lookup=originalLookup) {}

  private cols = 'id, category, name, spec, description, price, stock, lead_days, is_kit, active, sort, photo_mime, updated_at, brand, article, search_terms';

  /** Витрина: выключен — только табличка «скоро» */
  async catalog(light = false) {
    const s = await this.settings.get('shop');
    const base = { checkoutIdempotencyVersion: 1, enabled: s.enabled, closedTitle: s.closedTitle, closedText: s.closedText, note: s.note, categories: SHOP_CATEGORIES, categoryGroups: SHOP_CATEGORY_GROUPS,
      delivery: { pickup: s.pickup, pickupAddress: s.pickupAddress, delivery: s.delivery, deliveryPrice: s.deliveryPrice, deliveryNote: s.deliveryNote, withMaster: s.withMaster } };
    if (!s.enabled) return { ...base, products: [] };
    if (light) {
      const kits = await this.db.query(`select ${this.cols} from shop_products where active and is_kit order by sort, name limit 8`);
      return { ...base, products: kits.map(view) };
    }
    const rows = await this.db.query(`select ${this.cols} from shop_products where active order by is_kit desc, sort, name`);
    return { ...base, products: rows.map(view) };
  }

  async photo(id: string) {
    const p = await this.db.one<{ photo_mime: string | null; photo: Buffer | null }>('select photo_mime, photo from shop_products where id=$1', [id]);
    if (!p?.photo_mime || !p.photo) throw notFound();
    const v: unknown = p.photo;
    return { mime: p.photo_mime, body: Buffer.isBuffer(v) ? v : Buffer.from(String(v).replace(/^\\x/, ''), 'hex') };
  }

  // ——— Админ: товары ———
  async adminProducts() {
    return (await this.db.query(`select ${this.cols} from shop_products order by active desc, is_kit desc, sort, name`)).map(view);
  }

  private decodePhoto(dataUrl: string) {
    const m = /^data:([\w/+.-]+);base64,(.+)$/s.exec(dataUrl);
    if (!m || !MIMES.includes(m[1])) throw bad('bad_image', 'Нужна картинка JPEG, PNG или WEBP');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 1_500_000) throw bad('too_large', 'Картинка больше 1,5 МБ');
    return { mime: m[1], buf };
  }

  async saveProduct(actor: AuthUser, id: string | null, p: ProductInput) {
    if (p.category && !SHOP_CATEGORIES[p.category]) throw bad('bad_category', 'Нет такой категории');
    const photo = p.photoDataUrl ? this.decodePhoto(p.photoDataUrl) : null;
    // Product core, optional metadata and audit are one ACID unit. A missing
    // audit or metadata write must never leave half-saved stock/pricing.
    return this.db.tx(async(q)=>{
    let row: any;
    const previous=id?await q.one<any>(`select ${this.cols} from shop_products where id=$1 for update`,[id]):null;
    if(id&&!previous)throw notFound('Товар не найден');
    if (!id) {
      if (!p.name?.trim() || p.price == null) throw bad('need_name', 'Укажите название и цену');
      row = await q.one(
        `insert into shop_products(category, name, spec, description, price, stock, lead_days, is_kit, active, sort, photo_mime, photo)
         values ($1,$2,$3,$4,$5,$6,coalesce($7,2),coalesce($8,false),coalesce($9,true),coalesce($10,100),$11,$12) returning ${this.cols}`,
        [p.category ?? 'other', p.name.trim(), p.spec?.trim() || null, p.description?.trim() || null, p.price, p.stock ?? null,
          p.leadDays ?? null, p.isKit ?? null, p.active ?? null, p.sort ?? null, photo?.mime ?? null, photo ? '\\x' + photo.buf.toString('hex') : null]);
    } else {
      const has = (k: keyof ProductInput) => Object.prototype.hasOwnProperty.call(p, k);
      row = await q.one(
        `update shop_products set category=coalesce($2,category), name=coalesce($3,name),
           spec=case when $4::boolean then $5 else spec end, description=case when $6::boolean then $7 else description end,
           price=coalesce($8,price), stock=case when $9::boolean then $10::int else stock end, lead_days=coalesce($11,lead_days),
           is_kit=coalesce($12,is_kit), active=coalesce($13,active), sort=coalesce($14,sort),
           photo_mime=case when $15::boolean then $16 else photo_mime end, photo=case when $15::boolean then $17::bytea else photo end,
           updated_at=now()
         where id=$1 returning ${this.cols}`,
        [id, p.category ?? null, p.name?.trim() || null, has('spec'), p.spec?.trim() || null, has('description'), p.description?.trim() || null,
          p.price ?? null, has('stock'), p.stock ?? null, p.leadDays ?? null, p.isKit ?? null, p.active ?? null, p.sort ?? null,
          has('photoDataUrl'), photo?.mime ?? null, photo ? '\\x' + photo.buf.toString('hex') : null]);
      if (!row) throw notFound('Товар не найден');
    }
    // Optional metadata is independent of the legacy manual product form.
    // Explicit null clears it; omitted fields preserve the existing value.
    if (['brand', 'article', 'searchTerms'].some((k) => Object.prototype.hasOwnProperty.call(p, k))) {
      const has = (k: keyof ProductInput) => Object.prototype.hasOwnProperty.call(p, k);
      await q.query(
        `update shop_products set brand=case when $2::boolean then $3 else brand end,
           article=case when $4::boolean then $5 else article end,
           search_terms=case when $6::boolean then $7 else search_terms end, updated_at=now() where id=$1`,
        [row.id, has('brand'), p.brand?.trim() || null, has('article'), p.article?.trim() || null, has('searchTerms'), p.searchTerms?.trim() || null]);
      row = await q.one(`select ${this.cols} from shop_products where id=$1`, [row.id]);
    }
    // A changed identity or fitment-relevant description invalidates the
    // old technical review, not just its visibility. Price/stock edits do not.
    if(previous&&['category','is_kit','brand','article','name','spec','description'].some(k=>previous[k]!==row[k])){
      await q.query('update shop_product_analogs set verified=false where (product_id=$1 or analog_id=$1) and verified=true',[row.id]);
    }
    await q.query('insert into audit_log(actor_id, action, target, data) values ($1,$2,$3,$4)', [actor.id, id ? 'shop.product_update' : 'shop.product_create', row.id, { name: row.name, price: row.price, stock: row.stock }]);
    return view(row);
    });
  }

  async deleteProduct(actor: AuthUser, id: string) {
    // Hiding a product and its required audit must succeed or fail together.
    return this.db.tx(async(q)=>{
      const updated=await q.one<{id:string}>(
        'update shop_products set active=false, updated_at=now() where id=$1 returning id',[id]);
      if(!updated)throw notFound('Товар не найден');
      await q.query('insert into audit_log(actor_id, action, target, data) values ($1,$2,$3,$4)',
        [actor.id,'shop.product_hide',id,{}]);
      return {ok:true};
    });
  }

  // ——— Internal supplier identifiers (admin only, never in client catalog) ———
  async supplierRef(productId: string) {
    const product = await this.db.one<{ id: string }>('select id from shop_products where id=$1', [productId]);
    if (!product) throw notFound('Товар не найден');
    const row = await this.db.one<any>(
      'select supplier_article, supplier_brand, source_note, verified, updated_at from shop_supplier_refs where product_id=$1', [productId]);
    return {
      supplier: 'autokontinent', article: row?.supplier_article ?? null,
      brand: row?.supplier_brand ?? null, sourceNote: row?.source_note ?? null,
      verified: !!row?.verified, updatedAt: row?.updated_at ?? null,
      connected: false, // No live supplier API calls until licensing/credentials.
    };
  }

  async setSupplierRef(actor: AuthUser, productId: string, input: {
    article: string; brand?: string | null; sourceNote?: string | null; verified?: boolean;
  }) {
    const source = input.sourceNote?.trim() || null;
    if (input.verified && (!source || source.length < 3))
      throw bad('need_source', 'Для подтверждения артикула укажите источник сверки');
    return this.db.tx(async(q)=>{
      // Lock the product to prevent concurrent hide/remove from splitting
      // a supplier mapping from its audited modification.
      const product=await q.one<{id:string}>(
        'select id from shop_products where id=$1 for update',[productId]);
      if(!product)throw notFound('Товар не найден');
      const row=await q.one<any>(
        `insert into shop_supplier_refs(product_id, supplier_article, supplier_brand, source_note, verified, updated_by)
         values ($1,$2,$3,$4,$5,$6)
         on conflict(product_id) do update set
           supplier_article=excluded.supplier_article, supplier_brand=excluded.supplier_brand,
           source_note=excluded.source_note, verified=excluded.verified,
           updated_by=excluded.updated_by, updated_at=now()
         returning supplier_article,supplier_brand,source_note,verified,updated_at`,
        [productId,input.article.trim(),input.brand?.trim()||null,source,!!input.verified,actor.id]);
      await q.query(
        'insert into audit_log(actor_id, action, target, data) values ($1,$2,$3,$4)',
        [actor.id,'shop.supplier_ref_set',productId,
          {supplier:'autokontinent',verified:!!input.verified}]);
      return {
        supplier:'autokontinent',article:row.supplier_article,
        brand:row.supplier_brand,sourceNote:row.source_note,
        verified:!!row.verified,updatedAt:row.updated_at,connected:false,
      };
    });
  }

  async clearSupplierRef(actor: AuthUser, productId: string) {
    return this.db.tx(async(q)=>{
      await q.query('delete from shop_supplier_refs where product_id=$1',[productId]);
      await q.query('insert into audit_log(actor_id, action, target, data) values ($1,$2,$3,$4)',
        [actor.id,'shop.supplier_ref_clear',productId,{supplier:'autokontinent'}]);
      return {ok:true};
    });
  }

  async supplierStatus() {
    const counts = await this.db.one<{ mapped: number; verified: number }>(
      `select count(*)::int as mapped, count(*) filter (where verified)::int as verified from shop_supplier_refs`);
    return {
      supplier: 'autokontinent', connected: false, liveOffers: false, automaticOrders: false,
      mapped: counts?.mapped ?? 0, verified: counts?.verified ?? 0,
      message: 'Артикулы готовятся внутри TrakSOS. API поставщика не подключён.',
    };
  }

  /** Paginated live stock/price results. Never download the entire shop for a search. */
  async search(q = '', category = '', page = 0, limit = 24, technical:ShopTechnicalFilter={}, inStock=false, includeKits=false,target?:ShopTarget) {
    const setting = await this.settings.get('shop');
    if (!setting.enabled) return { items: [], total: 0, page: 0, limit: 24, technicalFilterVersion:1 };
    const suppliedExact=findSuppliedExactReference(q);
    const originalLookup=this.lookup;
    const safePage = Number.isFinite(page) ? Math.max(0, Math.min(10000, Math.floor(page))) : 0;
    const take = Number.isFinite(limit) ? Math.max(1, Math.min(originalLookup?24:48, Math.floor(limit))) : 24;
    const params: unknown[] = [];
    const oeMode=!!target&&!!originalLookup&&((!!category&&category!=='all')||!!q.trim())&&category!=='traksos'&&category!=='kit'&&!inStock;
    if(target?.kind==='vehicle'&&q.trim()){
      const match=modelSearch(q);
      if(match){
        const v=await this.db.one<{brand:string;model:string|null;year:number|null;engine:string|null}>('select brand,model,year,engine from vehicles where id=$1',[target.id]);
        const terms=v?scopedModelTerms(match,v):undefined;
        if(terms===undefined)
          return {items:[],quotes:[],total:0,page:safePage,limit:take,fitmentVersion:1,technicalFilterVersion:1,inStockOnly:inStock,oeMode};
        // Remove only the repeated vehicle and its matching qualifiers. All
        // authorization and OE filters below remain mandatory.
        q=terms;
      }
    }
    const filters = ['active=true'];
    if(target)params.push(target.id);
    let suppliedLocalExact='';
    if(suppliedExact){
      params.push(suppliedExact.reference.brand,suppliedExact.numberKeys);
      suppliedLocalExact=`(lower(btrim(brand))=lower($${params.length-1})
        and upper(translate(article,' ._/-',''))=any($${params.length}::text[]))`;
      filters.push('price>0');
    }
    let directExact='';
    if(target){
      // An already-reviewed local replacement with actual local stock can be
      // found by its own exact identifier. It is not an OE supplier seed.
      if(oeMode&&target.kind==='vehicle'){
        const exact=suppliedLocalExact?[suppliedLocalExact]:[];
        const bare=referenceExactQueryNumber(q);
        if(bare){params.push(bare);exact.push(`upper(translate(coalesce(article,''),' ._/-',''))=$${params.length}`);}
        const qualified=q.trim().match(/^(.+?)\s+([^\s]+)$/u);
        const qualifiedNumber=qualified&&referenceExactQueryNumber(qualified[2]);
        if(qualified&&qualifiedNumber){
          params.push(qualified[1],qualifiedNumber);
          exact.push(`(lower(btrim(brand))=lower($${params.length-1}) and upper(translate(coalesce(article,''),' ._/-',''))=$${params.length})`);
        }
        if(exact.length)directExact=`(${exact.join(' or ')})`;
      }
      const originalConstraint=oeMode?` and not shop_products.is_kit and (f.is_original${directExact?` or (shop_products.stock>0 and shop_products.price>0 and ${directExact})`:''})`:'';
      filters.push(`exists(select 1 from shop_fitments f where f.${fitColumn(target)}=$1 and f.product_id=shop_products.id${originalConstraint})`);
    }
    if(!includeKits)filters.push('is_kit=false');
    if(category!=='traksos')filters.push("category<>'traksos'");
    if(inStock)filters.push('stock>0');
    if (category && category !== 'all') {
      if (!SHOP_CATEGORIES[category]) throw bad('bad_category', 'Неизвестный раздел каталога');
      if(includeKits&&category==='kit')filters.push('is_kit=true');
      else {params.push(category); filters.push(`category=$${params.length}`);}
    }
    // Words can appear in any order across the part name, article, brand and synonyms.
    // Deliberately bound each term: no user supplied SQL wildcards or expressions.
    const {terms,requiredCategory,nameTerms,anyNameTerms,blockedNameTerms,categories,requiresClarification}=shopSearchPlan(q);
    if(requiresClarification)return { items: [], total: 0, page: safePage, limit: take, technicalFilterVersion:1 };
    if(categories){params.push(categories);filters.push(`category=any($${params.length}::text[])`);}
    for(const word of nameTerms??[]){params.push(word);filters.push(`position($${params.length} in lower(name))>0`);}
    if(requiredCategory){params.push(requiredCategory);filters.push(`category=$${params.length}`);}
    if(anyNameTerms){params.push(anyNameTerms);filters.push(`exists (select 1 from unnest($${params.length}::text[]) as stem where position(stem in lower(name))>0)`);}
    for(const word of blockedNameTerms??[]){params.push(word);filters.push(`position($${params.length} in lower(name))=0`);}
    const textStart=filters.length;
    // Common singular/plural pairs only. Do not stem identifiers or brands.
    const forms:Record<string,string>={
      'фонарь':'фонари','фонари':'фонарь','колодка':'колодки','колодки':'колодка',
      'фильтры':'фильтр','датчики':'датчик','розетка':'розетки','розетки':'розетка',
      'фара':'фары','фары':'фара','разъёмы':'разъем','разъемы':'разъем',
      'лампы':'лампа','лампа':'лампы','провода':'провод','ремень':'ремни','ремни':'ремень',
    };
    for (const term of terms) {
      params.push(term);
      const p = '$' + params.length;
      const alternative=forms[term.toLowerCase()];
      let nameMatch='';
      if(typeof alternative==='string'){
        params.push(alternative);
        nameMatch=` or position($${params.length} in replace(lower(name),'ё','е'))>0`;
      }
      filters.push(`(position(lower(${p}) in lower(name))>0${nameMatch}
        or position(lower(${p}) in lower(coalesce(article,'')))>0
        or position(lower(${p}) in lower(coalesce(brand,'')))>0
        or position(lower(${p}) in lower(coalesce(search_terms,'')))>0
        or position(lower(${p}) in lower(coalesce(spec,'')))>0)`);
    }
    // Rank a complete part number ahead of incidental text hits. Keep all
    // manufacturers and retain category, stock and technical constraints.
    const exactProducts=suppliedLocalExact?[suppliedLocalExact]:[];
    let linked='';
    const number=q.trim().replace(/[ ._/-]/g,'');
    if(!nameTerms&&!requiredCategory&&terms.length&&q.length<=100&&
       /^[a-zа-яё0-9]{2,64}$/i.test(number)&&/[0-9]/.test(number)){
      params.push(number);
      exactProducts.push(`lower(translate(coalesce(article,''),' ._/-',''))=lower($${params.length}::text)`);
      // Only general search expands the local, approved one-hop cross list.
      linked=target?'':` or exists (
        select 1 from shop_product_analogs a
        join shop_products seed on seed.id=case when a.product_id=shop_products.id then a.analog_id else a.product_id end
        where a.verified and (a.product_id=shop_products.id or a.analog_id=shop_products.id)
        and seed.active and seed.category=shop_products.category and seed.is_kit=shop_products.is_kit
        and lower(translate(coalesce(seed.article,''),' ._/-',''))=lower($${params.length}::text))`;
    }
    let priority='';
    if(exactProducts.length){
      const text=filters.splice(textStart).join(' and ');
      filters.push(`(${exactProducts.join(' or ')} or (${text})${linked}${directExact?` or ${directExact}`:''})`);
      priority=exactProducts.map(exact=>`(${exact}) desc nulls last, `).join('');
    }
    const technicalPredicate=technicalFilterPredicate(technical,params);
    if(technicalPredicate)filters.push(technicalPredicate);
    const liveArchive=originalLookup&&!target&&!inStock&&!technicalPredicate&&category!=='kit'&&category!=='traksos'&&
      ((category&&category!=='all')||q.trim().length>=2);
    // These local items cannot make a separate remote availability request.
    // Retain only confirmed local stock in paths that normally check offers.
    if(suppliedExact&&!inStock&&(oeMode||liveArchive||!target&&shopOffers&&category!=='traksos'))filters.push('stock>0');
    const where = filters.join(' and ');
    const catalogReference=suppliedExact?.reference;
    const referenceEligible=catalogReference&&!target&&!inStock&&!technicalPredicate&&
      (!category||category==='all'||category===catalogReference.category);
    const countParams=[...params];
    let referenceAlreadyListed='';
    if(referenceEligible){
      // Check the whole filtered result, including products on another page.
      countParams.push(catalogReference.category);
      referenceAlreadyListed=`, bool_or(category=$${countParams.length} and ${suppliedLocalExact}) as has_reference`;
    }
    const total = await this.db.one<{ n: number; has_reference?: boolean | null }>(
      `select count(*)::int as n${referenceAlreadyListed} from shop_products where ${where}`, countParams);
    // Capture the exact product and applicability review snapshot for a
    // scoped supplier lookup. It must still be valid after the await.
    const reviewColumns=(t:ShopTarget,param:string)=>`,shop_products.xmin::text as product_revision,
      (select f.xmin::text from shop_fitments f where f.${fitColumn(t)}=${param}
       and f.product_id=shop_products.id) as fit_revision,
      (select f.is_original from shop_fitments f where f.${fitColumn(t)}=${param}
       and f.product_id=shop_products.id) as fit_original`;
    const rows = await this.db.query(`select ${this.cols}${oeMode&&target?reviewColumns(target,'$1'):''},
      (select g.id from shop_product_gallery g where g.product_id=shop_products.id and g.state='published'
       order by case g.angle when 'front' then 0 else 1 end,g.created_at,g.id limit 1) gallery_id
      from shop_products where ${where}
      order by ${priority}sort, name, id limit $${params.length + 1} offset $${params.length + 2}`, [...params, take, safePage * take]);
    const items=rows.map(p=>({...view(p),galleryId:p.gallery_id??null,fitConfirmed:!!target}));
    if(suppliedExact){
      // Local products keep their normal filters and order. The catalogue
      // entry is a last, informational result and cannot seed supplier I/O.
      const localTotal=total?.n??0;
      const reference=referenceEligible&&!total?.has_reference?suppliedExact.reference:null;
      const start=safePage*take;
      const catalogReferences=reference&&start<=localTotal&&localTotal<start+take&&items.length<take?[reference]:[];
      const localItems=oeMode?items.map((item,index)=>({...item,oeKind:rows[index]!.fit_original===false?'cross':'original'})):items;
      return {items:localItems,catalogReferenceVersion:1,catalogReferences,total:localTotal+Number(!!reference),page:safePage,limit:take,
        technicalFilterVersion:1,inStockOnly:inStock,fitmentVersion:1,offersEnabled:false};
    }
    const remaining=take-items.length,offset=Math.max(0,safePage*take-(total?.n??0));
    if(liveArchive){
      const archive=archivePage(category,q,offset,remaining);
      const seeds=archive.rows.filter(safePart).map(archiveSeed);
      const live=await originalLookup(seeds,async articles=>{
        const local=await this.db.query('select '+this.cols+` from shop_products where active and
          upper(translate(article,' ._/-',''))=any($1::text[]) order by price desc,id`,[articles]);
        return local.map(view);
      });
      return {items,archiveMode:true,quotes:live.quotes.filter(x=>!items.some(i=>i.id===x.productId)),
        supplierFailed:live.failed,total:(total?.n??0)+archive.total,page:safePage,limit:take,
        technicalFilterVersion:1,inStockOnly:false,fitmentVersion:1,offersEnabled:!!shopOffers};
    }
    if(oeMode&&originalLookup&&target){
      const approved=async()=>{
        if(target.kind!=='vehicle'||technicalPredicate)return [];
        const refs=await this.db.query<ArchivePart & {version:string}>(`select r.brand,r.article,r.category,r.name,r.xmin::text as version
          from shop_vehicle_oe r where r.vehicle_id=$1 and ($2='' or r.category=$2)
          and not exists(select 1 from shop_fitments f join shop_products p on p.id=f.product_id
            where f.vehicle_id=r.vehicle_id and f.is_original and p.active and p.category=r.category
            and upper(p.brand)=upper(r.brand) and upper(translate(p.article,' ._/-',''))=r.article)
          order by r.category,r.article`,[target.id,category==='all'?'':category]);
        return refs.filter(r=>safePart(r)&&(!categories||categories.includes(r.category))&&
          (!requiredCategory||requiredCategory===r.category)&&
          (!anyNameTerms||anyNameTerms.some(w=>r.name.toLowerCase().includes(w)))&&
          !blockedNameTerms?.some(w=>r.name.toLowerCase().includes(w))&&
          (nameTerms??[]).every(w=>r.name.toLowerCase().includes(w))&&
          (numberKey(q)===r.article||terms.every(w=>[r.name,r.brand,r.article].join(' ').toLowerCase().includes(w.toLowerCase()))));
      };
      const refs=await approved();
      const scopedRefs=refs.slice(offset,offset+remaining);

      const directIds=new Set(rows.filter(r=>r.fit_original===false).map(r=>r.id));
      const seeds=[...items.filter(p=>!directIds.has(p.id)),...scopedRefs.map(archiveSeed)];
      const seedCategories=[...new Set(seeds.map(p=>p.category))];
      const confirmed=new Map<string,ReturnType<typeof view>>();
      const snapshot=(row:Record<string,unknown>)=>({product_revision:row.product_revision,fit_revision:row.fit_revision});
      const snapshots=new Map<string,ReturnType<typeof snapshot>>(rows.map(row=>[row.id,snapshot(row)]));
      const live=await originalLookup(seeds,async articles=>{
        const local=await this.db.query(`select ${this.cols}${reviewColumns(target,'$3')} from shop_products
          where active and not is_kit and category=any($1::text[]) and brand is not null
          and upper(translate(article,' ._/-',''))=any($2::text[])
          and exists(select 1 from shop_fitments f where f.${fitColumn(target)}=$3 and f.product_id=shop_products.id)
          order by price desc,id`,[seedCategories,articles,target.id]);
        for(const row of local){
          confirmed.set(row.id,view(row));
          if(!snapshots.has(row.id))snapshots.set(row.id,snapshot(row));
        }
        return [...confirmed.values()];
      });
      const pricedIds=new Set(live.quotes.map(x=>x.productId).filter(Boolean));
      // Recheck every original AND every sellable local cross before showing
      // the result. A withdrawn or replaced review, or a changed SKU/price,
      // must not be presented as confirmed after a slow supplier response.
      const checkedIds=[...new Set([...items.map(p=>p.id),...(!technicalPredicate?
        [...confirmed.keys()].filter(id=>pricedIds.has(id)):[])])];
      const valid=await this.db.query<{id:string;product_revision:string;fit_revision:string}>(`
        select p.id,p.xmin::text as product_revision,f.xmin::text as fit_revision
        from shop_products p join shop_fitments f on f.product_id=p.id
        where f.${fitColumn(target)}=$1 and p.id=any($2::uuid[]) and p.active and not p.is_kit`,[target.id,checkedIds]);
      if(valid.length!==checkedIds.length||valid.some(row=>{
        const old=snapshots.get(row.id);
        return !old||row.product_revision!==old.product_revision||row.fit_revision!==old.fit_revision;
      })||(scopedRefs.length&&JSON.stringify(await approved())!==JSON.stringify(refs)))
        throw conflict('fitment_changed','Подбор изменился. Повторите поиск.');
      const sellable=items.filter(p=>p.inStock||pricedIds.has(p.id)).map(p=>({...p,oeKind:directIds.has(p.id)?'cross':'original'}));
      for(const p of confirmed.values()){
        if(!technicalPredicate&&pricedIds.has(p.id)&&!items.some(x=>x.id===p.id))
          sellable.push({...p,galleryId:null,fitConfirmed:true,oeKind:'cross'});
      }
      return {items:sellable,oeMode:true,
        quotes:live.quotes.filter(x=>!x.productId&&((target.kind!=='vehicle'&&!technicalPredicate)||x.original)),supplierFailed:live.failed,
        total:(total?.n??0)+refs.length,page:safePage,limit:take,technicalFilterVersion:1,inStockOnly:inStock,
        fitmentVersion:1,offersEnabled:false};
    }
    return {items,
      total:total?.n??0,page:safePage,limit:take,technicalFilterVersion:1,inStockOnly:inStock,
      fitmentVersion:1,offersEnabled:!target&&!!shopOffers};
  }

  async availability(ids:string[],target?:ShopTarget){
    if(!shopOffers||!(await this.settings.get('shop')).enabled)return {offers:[]};
    if(target)return {offers:[]}; // Scoped lookup is driven only by the authorised category query.
    const offers=await shopOffers(this.db,ids);
    return {offers};

  }

  /** A small selection lookup keeps checkout lightweight and refreshes live prices. */
  async selection(ids: string[],target?:ShopTarget) {
    const setting = await this.settings.get('shop');
    if (!setting.enabled) return { products: [] };
    const rows = await this.db.query(`select ${this.cols} from shop_products where active=true and id=any($1::uuid[])`, [ids.slice(0, 50)]);
    const allowed=target?await matchedIds(this.db,target,ids):null;
    return {products:rows.map(p=>({...view(p),fitConfirmed:allowed?.has(p.id)??false})),fitmentVersion:1};
  }

  /** Compact article/name index, without prices, private data or stock levels.
   * Clients can store pages in IndexedDB and replace them by manifest revision. */
  async indexManifest() {
    const setting = await this.settings.get('shop');
    if (!setting.enabled) return { enabled: false, revision: null, count: 0 };
    const count = await this.db.one<{ count: number }>('select count(*)::int as count from shop_products where active');
    const version = await this.db.one<{ revision: string }>(
      'select coalesce(max(seq),0)::text as revision from shop_catalog_changes');
    return { enabled: true, revision: version?.revision ?? '0', count: count?.count ?? 0 };
  }

  async indexPage(after: string | null, limit = 750) {
    const setting = await this.settings.get('shop');
    if (!setting.enabled) return { enabled: false, rows: [], next: null };
    const take = Number.isFinite(limit) ? Math.max(1, Math.min(1000, Math.floor(limit))) : 750;
    const rows = await this.db.query<any>(
      `select id, category, brand, article, name, search_terms from shop_products
       where active=true and ($1::uuid is null or id>$1::uuid) order by id limit $2`, [after, take + 1]);
    const hasMore = rows.length > take;
    const chunk = rows.slice(0, take);
    return { enabled: true, rows: chunk.map((p: any) =>
      [p.id, p.category, p.brand, p.article, p.name, p.search_terms]),
      next: hasMore ? chunk[chunk.length - 1].id : null };
  }

  /** Incremental catalog changes. Tombstones remove obsolete/inactive articles.
   * No price, stock, VIN, order, or personal information leaves this endpoint. */
  async indexChanges(after: string, limit = 750) {
    const setting = await this.settings.get('shop');
    if (!setting.enabled) return { enabled: false, rows: [], next: null, revision: null };
    if (!/^\d{1,19}$/.test(after)) throw bad('bad_cursor', 'Неверный курсор справочника');
    const take = Number.isFinite(limit) ? Math.max(1, Math.min(1000, Math.floor(limit))) : 750;
    // A stable upper bound ensures updates arriving during this request can be
    // safely fetched next time rather than silently skipped.
    const latest = await this.db.one<{ revision: string }>(
      'select coalesce(max(seq),0)::text as revision from shop_catalog_changes');
    const revision = latest?.revision ?? '0';
    const events = await this.db.query<any>(
      `select c.seq::text as seq, c.product_id, c.removed, p.id, p.active,
              p.category, p.brand, p.article, p.name, p.search_terms
         from shop_catalog_changes c
         left join shop_products p on p.id=c.product_id
        where c.seq>$1::bigint and c.seq<=$2::bigint
        order by c.seq limit $3`, [after, revision, take + 1]);
    const hasMore = events.length > take;
    const page = events.slice(0, take);
    return {
      enabled: true,
      rows: page.map((e: any) =>
        e.removed || !e.id || !e.active
          ? [e.seq, e.product_id]
          : [e.seq, e.product_id, e.category, e.brand, e.article, e.name, e.search_terms]),
      next: hasMore ? page[page.length - 1].seq : null,
      revision,
    };
  }

  /** Only curated, verified substitutions are offered as guaranteed catalog links.
   * VIN/assembly compatibility remains a separate check, not inferred here. */
  async alternatives(id: string) {
    const setting = await this.settings.get('shop');
    if (!setting.enabled) return { enabled: false, items: [] };
    const rows = await this.db.query<any>(
      `select p.* from shop_product_analogs a
       join shop_products p on p.id=case when a.product_id=$1 then a.analog_id else a.product_id end
       join shop_products original on original.id=$1
       where (a.product_id=$1 or a.analog_id=$1) and a.verified=true and p.active=true
         and p.category=original.category and p.is_kit=original.is_kit
       order by p.price, p.name limit 30`, [id]);
    return { enabled: true, items: rows.map(view),
      compatibilityConfirmed: false };
  }

  async linkAnalog(actor: AuthUser, productId: string, analogId: string, source: string, verified = false) {
    const [first, second] = [productId.toLowerCase(), analogId.toLowerCase()].sort();
    if (first === second) throw bad('same_part', 'Одна и та же деталь не является аналогом самой себя');
    const note=source.trim();
    if(note.length<3)throw bad('missing_provenance','Укажите источник проверки аналога');
    return this.db.tx(async q=>{
      // Lock in deterministic order, serialize with product category edits.
      const parts=await q.query<{id:string;category:string;is_kit:boolean}>(
        'select id,category,is_kit from shop_products where id=any($1::uuid[]) order by id for update',[[first,second]]);
      if(parts.length!==2)throw notFound('Одна из деталей не найдена');
      if(verified&&(parts[0].category!==parts[1].category||parts[0].is_kit!==parts[1].is_kit))
        throw bad('analog_type_mismatch','Нельзя подтвердить аналог между разными категориями или набором и отдельной деталью');
      await q.query(
        `insert into shop_product_analogs(product_id, analog_id, source, verified)
         values ($1,$2,$3,$4)
         on conflict (product_id, analog_id) do update set source=excluded.source, verified=excluded.verified`,
        [first, second, note, verified]);
      await q.query('insert into audit_log(actor_id, action, target, data) values ($1,$2,$3,$4)',
        [actor.id, 'shop.analog_link', first, { second, source:note, verified }]);
      return {ok:true};
    });
  }

  /** Vehicle binding is optional, but always checked against the buyer's fleet. */
  private async allowedVehicle(user: AuthUser, vehicleId: string | null | undefined) {
    if (!vehicleId) return null;
    const ownerId = user.owner_id ?? user.id;
    const r = await this.db.one<any>(
      `select id, brand, model, plate, trailer_plate from vehicles
       where id=$1 and owner_id=$2 ${user.owner_id ? 'and driver_id=$3' : ''}`,
      user.owner_id ? [vehicleId, ownerId, user.id] : [vehicleId, ownerId]);
    if (!r) throw forbidden('Эта машина не привязана к вашему кабинету');
    return r;
  }

  async history(user: AuthUser, vehicleId: string | null, page = 0, trailerId: string | null = null) {
    if(vehicleId&&trailerId)throw bad('shop_asset','Выберите одну карточку техники');
    if(trailerId){
      if(user.owner_id||!user.roles.includes('client')||user.roles.includes('driver'))throw forbidden();
      const trailer=await this.db.one('select id from garage_trailers where owner_id=$1 and id=$2',[user.id,trailerId]);
      if(!trailer)throw forbidden('Прицеп недоступен');
    }
    await this.allowedVehicle(user, vehicleId);
    const ownerId = user.owner_id ?? user.id;
    if(!Number.isFinite(page))throw bad('bad_page','Укажите корректный номер страницы');
    const safePage = Math.max(0, Math.min(1000, Math.floor(page)));
    const params: unknown[] = [ownerId,user.id];
    const filters = ['s.client_id=$1',SHOP_ORDER_READ_ACL];
    if (vehicleId) {
      params.push(vehicleId);
      filters.push(`s.vehicle_id=$${params.length}`);
    }
    if(trailerId){params.push(trailerId);filters.push(`s.garage_trailer_id=$${params.length}`);}
    const where = filters.join(' and ');
    const take = 20;
    const rows = await this.db.query<any>(
      `select s.*, d.status as courier_status,d.received_at as courier_received_at
         from shop_orders s left join shop_courier_deliveries d on d.shop_order_id=s.id
        where ${where} order by s.created_at desc, s.id desc
        limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, take + 1, safePage * take]);
    return { items: rows.slice(0, take).map((o: any) => ({
      ...this.orderView(o),
      courierStatus: o.courier_status ?? null,
      courierReceivedAt:o.courier_status==='received'?o.courier_received_at??null:null,
      canConfirmCourierReceipt: !!o.courier_status && o.created_by === user.id
    })), hasMore: rows.length > take, page: safePage };
  }

  // ——— Клиент: заказ ———
  async order(user: AuthUser, p: { requireFitment?:boolean; items: { productId: string; qty: number }[]; delivery: 'pickup' | 'delivery' | 'master'; address?: string | null; orderId?: string | null; payment?: 'on_receipt' | 'invoice'; comment?: string | null; vehicleId?: string | null; garageTrailerId?: string | null }, idempotencyKey?: string) {
    if (!user.roles.some(r=>['client','driver','master','tow','service'].includes(r)))
      throw forbidden('Покупки доступны только в кабинете клиента или исполнителя ремонта');
    const requestKey=idempotencyKey?.trim()||null;
    if(idempotencyKey!==undefined&&(!requestKey||!/^[A-Za-z0-9._:-]{8,100}$/.test(requestKey)))
      throw bad('bad_idempotency_key','Недопустимый ключ повторного заказа');
    const want = new Map<string, number>();
    for (const it of p.items) {
      const id=it.productId.toLowerCase();
      want.set(id,(want.get(id)??0)+it.qty);
    }
    if (!want.size) throw bad('empty', 'Корзина пуста');
    if([...want.values()].some(qty=>!Number.isInteger(qty)||qty<1||qty>99))
      throw bad('bad_qty','Количество от 1 до 99');
    const requestHash=requestKey?createHash('sha256').update(JSON.stringify({
      ...(p.requireFitment?{requireFitment:true}:{}),
      items:[...want.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0),
      delivery:p.delivery,address:p.address?.trim()||null,
      orderId:p.delivery==='master'?p.orderId?.toLowerCase()||null:null,
      payment:p.payment??'on_receipt',comment:p.comment?.trim()||null,
      vehicleId:p.vehicleId?.toLowerCase()||null,garageTrailerId:p.garageTrailerId?.toLowerCase()||null,
    })).digest('hex'):null;
    const clientId = user.owner_id ?? user.id;
    const s = await this.settings.get('shop');
    return this.db.tx(async (q) => {
      // Fleet membership may be revoked while a user confirms a cart. Recheck
      // the CURRENT user/vehicle under row locks, inside the same transaction
      // that reserves parts and creates the buyer's order.
      const currentUser=await q.one<{owner_id:string|null;roles:string[]}>(
        "select owner_id,roles from users where id=$1 and status='active' and deleted_at is null for update",[user.id]);
      if(!currentUser ||
         (currentUser.owner_id??null)!==(user.owner_id??null) ||
         !currentUser.roles.some(role=>['client','driver','master','tow','service'].includes(role)) ||
         (currentUser.owner_id&&!currentUser.roles.includes('driver')))
        throw forbidden('Доступ к покупкам изменился — обновите кабинет');
      // The buyer row serializes all keyed attempts across processes. Look
      // up a committed receipt before mutable shop/stock/repair validations.
      if(requestKey){
        const previous=await q.one<any>(
          'select id,client_id,create_request_hash from shop_orders where created_by=$1 and create_request_key=$2',
          [user.id,requestKey]);
        if(previous){
          const visible=await q.one<any>(
            `select s.* from shop_orders s where s.client_id=$1 and ${SHOP_ORDER_READ_ACL} and s.id=$3`,
            [clientId,user.id,previous.id]);
          if(!visible)throw forbidden('Заказ больше недоступен');
          if(previous.create_request_hash!==requestHash)
            throw conflict('idempotency_conflict','Для изменённой корзины требуется новый ключ отправки');
          return {row:visible,reused:true};
        }
      }
      if (!s.enabled) throw conflict('shop_closed', s.closedTitle);
      if ((p.delivery === 'pickup' && !s.pickup) || (p.delivery === 'delivery' && !s.delivery) || (p.delivery === 'master' && !s.withMaster)) throw bad('bad_delivery', 'Такой способ получения сейчас недоступен');
      if (p.delivery === 'delivery' && !p.address?.trim()) throw bad('need_address', 'Куда привезти?');
      if(p.vehicleId&&p.garageTrailerId)throw bad('shop_asset','Выберите одну карточку техники');
      if(user.owner_id){
        const owner=await q.one<{fleet:any}>(
          "select fleet from users where id=$1 and status='active' and deleted_at is null for update",[user.owner_id]);
        if(!owner || owner.fleet?.allow?.shop===false)
          throw forbidden('Владелец не разрешил покупки в магазине');
      }
      if(p.payment==='invoice'){
        const u=await q.one<{company_inn:string|null}>('select company_inn from users where id=$1',[clientId]);
        if(!u?.company_inn)throw bad('need_inn','Счёт выставляем компаниям — укажите ИНН в профиле');
      }
      const vehicle=p.vehicleId?await q.one<any>(
        'select id,brand,model,plate,trailer_plate from vehicles where id=$1 and owner_id=$2 '+
        (user.owner_id?'and driver_id=$3 ':'')+'for update',
        user.owner_id?[p.vehicleId,clientId,user.id]:[p.vehicleId,clientId]):null;
      if(p.vehicleId&&!vehicle)throw forbidden('Эта машина не привязана к вашему кабинету');
      const trailer=p.garageTrailerId?await q.one<{id:string,brand:string,model:string,year:number|null,plate:string}>(
        'select id,brand,model,year,plate from garage_trailers where id=$1 and owner_id=$2 and archived_at is null for update',[p.garageTrailerId,user.id]):null;
      if(p.garageTrailerId&&(!trailer||currentUser.owner_id||!currentUser.roles.includes('client')||currentUser.roles.includes('driver')))throw forbidden('Прицеп недоступен');
      // Link to a repair job only while it remains open. A fleet driver may
      // never attach parts to another driver's work order by knowing its UUID.
      let linkOrder: string | null = null;
      if (p.delivery === 'master') {
        const o = await q.one<{ id: string;vehicle_id:string|null;garage_trailer_id:string|null }>(
          `select id,vehicle_id,garage_trailer_id from orders where id=$1 and
             (client_id=$2 or created_by=$3) and
             ($4::boolean=false or created_by=$3) and
             status in ('accepted','en_route','arrived','working')
             for update`,
          [p.orderId ?? null, clientId, user.id, !!user.owner_id]);
        if (!o) throw bad('need_order',
          'Передать с мастером можно только по своей открытой заявке');
        if(trailer&&o.garage_trailer_id!==trailer.id)throw bad('shop_trailer_order','Заявка относится к другой технике');
        if(vehicle&&o.vehicle_id!==vehicle.id)throw bad('shop_vehicle_order','Заявка относится к другой технике');
        linkOrder = o.id;
      }
      const rows = await q.query<any>(`select id, name, brand, article, price, stock, active, lead_days from shop_products where id = any($1::uuid[]) for update`, [[...want.keys()]]);
      if (rows.length !== want.size || rows.some((r) => !r.active)) throw conflict('gone', 'Часть товаров уже недоступна — обновите корзину');
      if(p.requireFitment){
        const target:ShopTarget|undefined=p.vehicleId?{kind:'vehicle',id:p.vehicleId}:
          p.garageTrailerId?{kind:'trailer',id:p.garageTrailerId}:undefined;
        if(!target||(await matchedIds(q,target,[...want.keys()],true)).size!==want.size)
          throw conflict('fitment_changed','Совместимость изменилась. Проверьте технику и состав корзины.');
      }
      const items = rows.map((r) => {
        const qty = want.get(r.id)!;
        if (qty < 1 || qty > 99) throw bad('bad_qty', 'Количество от 1 до 99');
        return { productId: r.id, name: r.name, brand: r.brand ?? null, article: r.article ?? null, price: r.price, qty, inStock: r.stock != null && r.stock >= qty, leadDays: r.lead_days };
      });
      // Что есть в наличии — резервируем сразу
      for (const it of items) if (it.inStock) await q.query('update shop_products set stock = stock - $2 where id=$1', [it.productId, it.qty]);
      const goods = items.reduce((a, it) => a + it.price * it.qty, 0);
      const dprice = p.delivery === 'delivery' ? s.deliveryPrice : 0;
      const [row] = await q.query<any>(
        `insert into shop_orders(client_id, created_by, items, goods_total, delivery, delivery_price, total, address, order_id, payment, comment, vehicle_id, vehicle_snapshot,garage_trailer_id,trailer_snapshot,create_request_key,create_request_hash)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) returning *`,
        [clientId, user.id, JSON.stringify(items), goods, p.delivery, dprice, goods + dprice, p.address?.trim() || null, linkOrder, p.payment ?? 'on_receipt', p.comment?.trim() || null, vehicle?.id ?? null, vehicle ? JSON.stringify({ brand: vehicle.brand, model: vehicle.model, plate: vehicle.plate, trailerPlate: vehicle.trailer_plate }) : null,trailer?.id??null,trailer?JSON.stringify({brand:trailer.brand,model:trailer.model,year:trailer.year,plate:trailer.plate}):null,requestKey,requestHash]);
      return {row,reused:false};
    }).then(async ({row,reused}) => {
      if(reused)return this.orderView(row);
      try {
        const staff = (await this.db.query<{ id: string }>(`select id from users where roles && '{admin}'::text[]`)).map((r) => r.id);
        await this.notifier.notify(staff, { type: 'shop', shopOrderId: row.id },
          { kind: 'normal', title: `Магазин: заказ №${row.number}`, body: `${(row.total / 100).toLocaleString('ru-RU')} ₽ · ${row.items.length} поз.`, data: { shopOrderId: row.id } });
      } catch (error) {
        // SQL already committed. Claiming checkout failure would encourage the
        // buyer to retry and reserve/place the same paid order a second time.
        console.warn('Shop order committed; admin notification failed:', error);
      }
      return this.orderView(row);
    });
  }

  /** Read-only recovery; missing receipt is not proof that no POST is in flight. */
  async checkoutReceipt(user:AuthUser,key:string|undefined){
    const requestKey=key?.trim();
    if(!requestKey||!/^[A-Za-z0-9._:-]{8,100}$/.test(requestKey))
      throw bad('bad_idempotency_key','Недопустимый ключ повторного заказа');
    const row=await this.db.one<any>(
      `select s.* from shop_orders s where s.client_id=$1 and ${SHOP_ORDER_READ_ACL}
        and s.created_by=$2 and s.create_request_key=$3`,
      [user.owner_id??user.id,user.id,requestKey]);
    if(!row)throw notFound('Подтверждение заказа пока недоступно');
    return {requestKey,order:this.orderView(row)};
  }

  private orderView(o: any) {
    return {
      id: o.id, number: o.number, status: o.status, statusName: SHOP_STATUS[o.status], items: o.items, goodsTotal: o.goods_total, delivery: o.delivery,
      deliveryPrice: o.delivery_price, total: o.total, address: o.address, orderId: o.order_id, payment: o.payment, comment: o.comment,
      adminNote: o.admin_note, cancelReason: o.cancel_reason, vehicleId: o.vehicle_id ?? null, vehicle: o.vehicle_snapshot ?? null, garageTrailerId:o.garage_trailer_id??null,trailer:o.trailer_snapshot??null, createdAt: o.created_at, updatedAt: o.updated_at,
    };
  }

  private cancelAction(user:AuthUser,o:any):'cancel'|'support'|null {
    if(o.client_id!==(user.owner_id??user.id)||(user.owner_id&&o.created_by!==user.id))return null;
    if(o.status==='new'&&(!o.courier_status||o.courier_status==='assigned'))return 'cancel';
    return ['new','confirmed','ready','shipped'].includes(o.status)?'support':null;
  }

  async myOrders(user: AuthUser) {
    const rows = await this.db.query(
      `select s.*,d.status as courier_status,d.received_at as courier_received_at
         from shop_orders s left join shop_courier_deliveries d on d.shop_order_id=s.id
        where s.client_id=$1 and ${SHOP_ORDER_READ_ACL}
        order by s.created_at desc limit 50`,
      [user.owner_id??user.id,user.id]);
    return rows.map((o: any) => ({...this.orderView(o),courierStatus:o.courier_status??null,
      courierReceivedAt:o.courier_status==='received'?o.courier_received_at??null:null,
      cancelAction:this.cancelAction(user,o),
      canConfirmCourierReceipt:!!o.courier_status&&o.created_by===user.id}));
  }

  /** Exact notification target using precisely the same live read ACL as history. */
  async myOrder(user: AuthUser, id: string) {
    const o = await this.db.one<any>(
      `select s.*,d.status as courier_status,d.received_at as courier_received_at
         from shop_orders s left join shop_courier_deliveries d on d.shop_order_id=s.id
        where s.client_id=$1 and ${SHOP_ORDER_READ_ACL} and s.id=$3`,
      [user.owner_id??user.id,user.id,id]);
    if(!o)throw notFound('Заказ не найден или недоступен');
    return {...this.orderView(o),courierStatus:o.courier_status??null,
      courierReceivedAt:o.courier_status==='received'?o.courier_received_at??null:null,
      cancelAction:this.cancelAction(user,o),
      canConfirmCourierReceipt:!!o.courier_status&&o.created_by===user.id};
  }

  async cancelMine(user: AuthUser, id: string) {
    // Same fleet != same buyer: drivers may only cancel orders THEY created.
    // The authoritative check is repeated under FOR UPDATE inside setStatus.
    return this.setStatus(null, id, 'cancelled', 'Отменил клиент', user);
  }

  // ——— Админ: заказы ———
  async adminOrders(status?: string) {
    const rows = await this.db.query(
      `select s.*, u.name as client_name, u.phone as client_phone, u.company_name,
           d.id as courier_delivery_id,d.status as courier_status,d.courier_id,
            d.code_attempts as courier_code_attempts,d.code_expires_at as courier_code_expires_at,
            d.code_resets as courier_code_resets
         from shop_orders s join users u on u.id=s.client_id
         left join shop_courier_deliveries d on d.shop_order_id=s.id
        ${status === 'open' ? `where s.status in ('new','confirmed','ready','shipped')` : ''}
        order by s.created_at desc limit 200`);
    return rows.map((o: any) => ({ ...this.orderView(o),
      courierDeliveryId:o.courier_delivery_id??null,
      courierStatus:o.courier_status??null,
      courierId:o.courier_id??null,
      courierCodeAttempts:o.courier_code_attempts??null,
      courierCodeExpiresAt:o.courier_code_expires_at??null,
      courierCodeResets:o.courier_code_resets??null,
      client: { name: o.company_name || o.client_name, phone: o.client_phone } }));
  }

  async setStatus(actor: AuthUser | null, id: string, status: string, note?: string,
    buyer?: AuthUser) {
    if (buyer && status !== 'cancelled') throw forbidden('Покупатель может только отменить заказ');
    const o = await this.db.one<any>('select * from shop_orders where id=$1', [id]);
    const mayCancel=(order:{client_id:string;created_by:string})=>
      !!buyer && order.client_id===(buyer.owner_id??buyer.id) &&
      (!buyer.owner_id||order.created_by===buyer.id);
    // Fail closed before exposing a foreign shop order's existence or status.
    if (!o || (buyer && !mayCancel(o))) throw notFound('Заказ не найден');
    if (!(NEXT[o.status] ?? []).includes(status)) throw conflict('bad_status', `Из «${SHOP_STATUS[o.status]}» в «${SHOP_STATUS[status] ?? status}» нельзя`);
    await this.db.tx(async (q) => {
      if(buyer){
        const current=await q.one<{owner_id:string|null;roles:string[]}>(
          "select owner_id,roles from users where id=$1 and status='active' and deleted_at is null for share",[buyer.id]);
        if(!current || current.owner_id!==(buyer.owner_id??null) ||
           !current.roles.some(role=>['client','driver','master','tow','service'].includes(role)) ||
           (current.owner_id&&!current.roles.includes('driver')))
          throw notFound('Заказ не найден');
      }
      // Authorization, status transition and stock restock share ONE row lock.
      const locked=await q.one<{status:string;client_id:string;created_by:string;vehicle_id:string|null}>(
        'select status,client_id,created_by,vehicle_id from shop_orders where id=$1 for update',[id]);
      if(!locked || (buyer && !mayCancel(locked)))
        throw notFound('Заказ не найден');
      if(buyer?.owner_id && locked.vehicle_id){
        const assigned=await q.one('select id from vehicles where id=$1 and owner_id=$2 and driver_id=$3 for share',
          [locked.vehicle_id,buyer.owner_id,buyer.id]);
        if(!assigned)throw notFound('Заказ не найден');
      }
      // The customer can cancel only before the store confirms the order.
      if(buyer && locked.status!=='new')
        throw conflict('bad_status','Подтверждённый заказ отменяет только магазин');
      if(locked.status!==o.status)
        throw conflict('status_changed','Заказ изменился — обновите страницу');
      const courier=await q.one<{id:string;status:string}>(
        'select id,status from shop_courier_deliveries where shop_order_id=$1 for update',[id]);
      if(courier){
        if(status==='done'||status==='shipped')
          throw conflict('courier_handoff_required',
            'Доставку ведёт курьер. Получение подтверждает покупатель после проверки кода.');
        if(status==='cancelled'&&courier.status!=='assigned')
          throw conflict('courier_in_progress',
            'Курьер уже выехал — откройте разбирательство прежде чем отменять передачу.');
        if(status==='cancelled')await q.query(
          `update shop_courier_deliveries set status='cancelled',updated_at=now()
             where id=$1`,[courier.id]);
      }
      if (status === 'cancelled') {
        // Вернуть зарезервированное на склад
        for (const it of o.items) if (it.inStock) await q.query('update shop_products set stock = coalesce(stock, 0) + $2 where id=$1', [it.productId, it.qty]);
      }
      await q.query(`update shop_orders set status=$2, cancel_reason = case when $2='cancelled' then $3 else cancel_reason end,
                       admin_note = case when $2<>'cancelled' and $3::text is not null then $3 else admin_note end, updated_at=now() where id=$1`, [id, status, note?.trim() || null]);
      await q.query('insert into audit_log(actor_id, action, target, data) values ($1,$2,$3,$4)', [actor?.id ?? buyer?.id ?? o.created_by, 'shop.status', id, { status, note }]);
    });
    if (actor) {
      try {
        await this.notifier.notify([o.client_id, o.created_by], { type: 'shop', shopOrderId: id },
          { kind: 'normal', title: `Заказ в магазине №${o.number}: ${SHOP_STATUS[status].toLowerCase()}`, body: note?.trim() || (status === 'ready' ? 'Можно забирать' : ''), data: { shopOrderId: id } });
      } catch (error) {
        // The locked SQL status/stock transaction already committed. Never
        // signal a failed status change merely because push/email was offline.
        console.warn('Shop status committed; notification failed:', error);
      }
    }
    const r = await this.db.one('select * from shop_orders where id=$1', [id]);
    return this.orderView(r);
  }
}
