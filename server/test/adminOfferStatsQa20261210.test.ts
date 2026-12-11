import test from 'node:test';
import assert from 'node:assert/strict';
import {firstMoscowPublicationDay,validOfferDate,validOfferVersion,validOfferEdition,validBoundary,statsMaximum,validStatsNumbers} from '../../web/src/screens/adminOfferStatsQa20261210.ts';
import {OffersService} from '../src/services/offers.ts';
test('notice preview uses server clock and rounds up to a Moscow midnight',async()=>{
 const service=new OffersService({one:async()=>({exists:true})} as never,{} as never,()=>new Date('2026-12-10T05:54:00Z'));
 const boundary=await service.publicationBoundary('performer');
 assert.equal(boundary.earliestAt,'2026-12-25T05:54:00.000Z');
 assert.equal(firstMoscowPublicationDay(boundary.earliestAt),'2026-12-26');
 assert.equal(validOfferDate('2026-12-25','2026-12-26'),false);
 assert.equal(validOfferDate('2026-12-26','2026-12-26'),true);
 assert.equal(validOfferDate('2026-12-32','2026-12-26'),false);
 assert.equal(firstMoscowPublicationDay('2026-12-25T21:00:00Z'),'2026-12-26');
 assert.equal(validBoundary(boundary,'client'),false);
 assert.equal((await service.publicationBoundary('client')).requiresNotice,false);
 const first=new OffersService({one:async()=>null} as never,{} as never,()=>new Date('2026-12-10T05:54:00Z'));
 assert.equal((await first.publicationBoundary('performer')).requiresNotice,false);
});
test('archive must identify exact audience and ID; publication version has 20 character limit',()=>{
 const edition={id:'old',audience:'client',version:'1.0',body:'Read only',effective_at:'2026-10-04T22:00:00Z'};
 assert.equal(validOfferEdition(edition,'client','old'),true);
 assert.equal(validOfferEdition(edition,'client','new'),false);
 assert.equal(validOfferEdition(edition,'performer','old'),false);
 assert.equal(validOfferEdition({...edition,body:''},'client'),false);
 assert.equal(validOfferVersion('x'.repeat(20)),true);
 assert.equal(validOfferVersion('x'.repeat(21)),false);
});
test('empty statistical days show zero; missing rates are not fabricated',()=>{
 assert.equal(statsMaximum([{created:0},{created:0}]),0);
 assert.equal(statsMaximum([{created:1},{created:4}]),4);
 assert.equal(validStatsNumbers(undefined,['completion'],['completion']),false);
 assert.equal(validStatsNumbers({completion:null},['completion'],['completion']),true);
 assert.equal(validStatsNumbers({completion:0},['completion'],['completion']),true);
 assert.equal(validStatsNumbers({completion:'0'},['completion'],['completion']),false);
});
