import { bad, forbidden, HttpError, type Ctx, type Router } from './router.ts';
import { readFeatureReview, type FeatureReviewProvider } from '../services/featureUsageReport.ts';

export interface FeatureReviewDependencies {
  provider: FeatureReviewProvider;
  // Must recheck the actual authenticated session, current admin role and
  // explicit analytics permission; cached request roles are not sufficient.
  authorize(ctx: Ctx): Promise<boolean>;
  now?: () => Date;
}
/** Default off: no route exists unless the host explicitly supplies dependencies.
 * Must not mount in production until real source, disclosure and access gates
 * have been reviewed. No export or historical/filter endpoint.
 */
export function registerFeatureUsageReview(r: Router, deps?: FeatureReviewDependencies) {
  if (!deps) return;
  r.get('/api/admin/analytics/feature-review', ['admin'], async (c: Ctx) => {
    if (!c.user?.roles.includes('admin')) throw forbidden();
    if ([...c.query.keys()].length) throw bad('feature_review_filters', 'Отчёт не принимает фильтры');
    const result = await readFeatureReview(deps.provider, c.user.id, () => deps.authorize(c), deps.now);
    if (result.status === 'denied') throw forbidden();
    if (result.status === 'limited') throw new HttpError(429, 'feature_review_limit', 'Повторите позже');
    if (result.status !== 'ok') return { status: 'unavailable' as const };
    return result.report;
  });
}
