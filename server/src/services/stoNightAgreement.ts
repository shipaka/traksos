import {
  decideNight, nightState, proposeNight,
  type NightAgreement, type NightBinding, type NightParty, type NightPolicy,
} from '../domain/stoNightAgreement.ts';

export type NightScope = {
  binding: NightBinding; party: NightParty; policy: NightPolicy;
  /** True only while the canonical booking allows negotiations. */
  canNegotiate: boolean;
};
export type NightCommand = {
  bookingId: string; expectedRevision: number;
  expectedBookingRevision: string; expectedScheduleRevision: string;
} & (
  | {kind: 'propose'; startLocal: string; endLocal: string; expiresMs: number}
  | {kind: 'accept' | 'withdraw'}
);

export interface NightAgreementTx {
  /**
   * Resolve actor from live authenticated session, not request payload.
   * Lock canonical booking, current customer membership and station ownership,
   * and the schedule/policy revision until commit. Return null if unauthorized.
   * Schedule revision must change on hours, closed days or policy changes.
   */
  lockAuthorizedScope(sessionId: string, bookingId: string): Promise<NightScope | null>;
  latest(bookingId: string): Promise<NightAgreement | null>;
  /** Append immutable revision with actor audit. False on CAS failure. */
  append(sessionId: string, expectedRevision: number, next: NightAgreement): Promise<boolean>;
}
export interface NightAgreementStore {
  transaction<T>(work: (tx: NightAgreementTx) => Promise<T>): Promise<T>;
}
export class NightAgreementService {
  constructor(private store: NightAgreementStore, private clock: () => Date = () => new Date()) {}

  async read(sessionId: string, bookingId: string) {
    return this.store.transaction(async tx => {
      const scope = await tx.lockAuthorizedScope(sessionId, bookingId);
      if (!scope || scope.binding.bookingId !== bookingId) throw new Error('not_found');
      const current = await tx.latest(bookingId);
      if (current && (current.bookingId !== bookingId || current.centerId !== scope.binding.centerId))
        throw new Error('binding_conflict');
      const now=this.clock().getTime();
      const state=current?(scope.canNegotiate?nightState(current,scope.binding,now):'stale'):null;
      // Do not disclose a prior participant's slot after any canonical rebind,
      // including withdrawn history (nightState checks withdrawal first).
      const same=current&&current.bookingRevision===scope.binding.bookingRevision&&
        current.scheduleRevision===scope.binding.scheduleRevision;
      return {binding:scope.binding,party:scope.party,canNegotiate:scope.canNegotiate,
        latestRevision:current?.revision??0, observedAtMs:now, policy:{startMinute:scope.policy.startMinute,endMinute:scope.policy.endMinute,maxDurationMinutes:scope.policy.maxDurationMinutes},
        agreement:same&&state!=='stale'?current:null,state:current&&!same?'stale':state};
    });
  }

  async change(sessionId: string, command: NightCommand) {
    return this.store.transaction(async tx => {
      const scope = await tx.lockAuthorizedScope(sessionId, command.bookingId);
      if (!scope || scope.binding.bookingId !== command.bookingId) throw new Error('not_found');
      if (!scope.canNegotiate) throw new Error('booking_not_negotiable');
      if (scope.binding.bookingRevision !== command.expectedBookingRevision ||
          scope.binding.scheduleRevision !== command.expectedScheduleRevision)
        throw new Error('binding_conflict');
      const prior = await tx.latest(command.bookingId);
      if (prior && (prior.bookingId !== command.bookingId || prior.centerId !== scope.binding.centerId))
        throw new Error('binding_conflict');
      const now = this.clock().getTime();
      let next: NightAgreement;
      if (command.kind === 'propose') {
        next = proposeNight(scope.binding, prior, scope.party, command.expectedRevision,
          command, scope.policy, now);
      } else {
        if (!prior) throw new Error('agreement_not_found');
        next = decideNight(prior, scope.binding, scope.party, command.expectedRevision, command.kind, now);
      }
      if (!await tx.append(sessionId, command.expectedRevision, next)) throw new Error('revision_conflict');
      return { agreement: next, state: nightState(next, scope.binding, now) };
    });
  }
}
