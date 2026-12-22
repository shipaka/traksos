import { bad, forbidden, HttpError, type Ctx, type Router } from './router.ts';
import {
  AutokontinentError, validAutokontinentArticle, validAutokontinentPartId, type AutokontinentReader,
} from '../services/autokontinent.ts';

const PREFIX = '/api/admin/shop/supplier/autokontinent';

export function registerAutokontinentRoutes(router: Router, supplier?: AutokontinentReader) {
  if (!supplier) return;

  async function run<T>(context: Ctx, call: () => Promise<T>): Promise<T> {
    if (!context.user?.roles.includes('admin')) throw forbidden();
    try { return await call(); } catch (error) {
      if (!(error instanceof AutokontinentError)) throw error;
      const status = error.code === 'not_configured' || error.code === 'busy' ? 503 : 502;
      throw new HttpError(status, 'autokontinent_' + error.code, error.code === 'authentication'
        ? 'Автоконтинент не подтвердил авторизацию'
        : 'Не удалось получить данные Автоконтинента');
    }
  }

  router.get(PREFIX + '/parts', ['admin'], (context: Ctx) => run(context, async () => {
    const article = context.query.get('article')?.trim() ?? '';
    if (!validAutokontinentArticle(article)) throw bad('bad_article', 'Укажите артикул');
    return { candidates: await supplier.search(article) };
  }));

  router.get(PREFIX + '/parts/:partId/offers', ['admin'], (context: Ctx) => run(context, async () => {
    const { partId } = context.params;
    if (!validAutokontinentPartId(partId)) throw bad('bad_part_id', 'Выберите карточку поставщика');
    return { partId, offers: await supplier.offers(partId) };
  }));
}
