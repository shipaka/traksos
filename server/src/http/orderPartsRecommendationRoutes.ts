import { bad, type Router, type AuthedCtx } from './router.ts';
import type { OrderPartsRecommendations } from '../services/orderPartsRecommendations.ts';

function noQuery(c: AuthedCtx) {
  if (c.query.toString()) throw bad('parts_unexpected_query');
}

/** The caller must opt in explicitly. No purchase, price, or payment endpoint. */
export function registerOrderPartsRecommendationRoutes(r: Router, service: OrderPartsRecommendations) {
  const path = '/api/orders/:id/parts-recommendation';
  r.get(path, true, async (c: AuthedCtx) => {
    noQuery(c);
    return { current: await service.current(c.user, c.params.id) };
  });
  r.get(path+'/history', true, async (c: AuthedCtx) => {
    noQuery(c);
    return {current:await service.archive(c.user,c.params.id)};
  });
  r.post(path+'/submit', ['master'], (c: AuthedCtx) => {
    noQuery(c);
    return service.submit(c.user,c.params.id,c.body);
  });
  r.post(path+'/decide', ['client'], (c: AuthedCtx) => {
    noQuery(c);
    return service.decide(c.user,c.params.id,c.body);
  });
}
