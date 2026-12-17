import type { Db, Queryable } from '../db/index.ts';

const DAY = 86_400_000;
type State = { last_visit: Date; active_days: number; next_prompt: Date };
const after = (now: Date, days: number, random: () => number) =>
  new Date(now.getTime() + (days + Math.floor(random() * 8)) * DAY);

export function feedbackVisit(previous: State | null, now: Date, random = Math.random) {
  if (!previous) return { show: false, state: {
    last_visit: now, active_days: 1, next_prompt: after(now, 7, random)
  } };
  const last = previous.last_visit.getTime();
  if (now.getTime() <= last || Math.floor(now.getTime() / DAY) === Math.floor(last / DAY))
    return { show: false, state: previous };
  const days = Math.min(3, previous.active_days + 1);
  const show = days >= 3 && now >= previous.next_prompt;
  return { show, state: {
    last_visit: now, active_days: show ? 0 : days,
    next_prompt: show ? after(now, 30, random) : previous.next_prompt
  } };
}

async function lock(q: Queryable, id: string) {
  await q.query('select pg_advisory_xact_lock(hashtext($1))', ['feedback:' + id]);
}

async function save(q: Queryable, id: string, state: State) {
  await q.query(`insert into feedback_prompt_state(user_id,last_visit,active_days,next_prompt)
    values ($1,$2,$3,$4) on conflict (user_id) do update set
    last_visit=excluded.last_visit, active_days=excluded.active_days, next_prompt=excluded.next_prompt`,
    [id, state.last_visit, state.active_days, state.next_prompt]);
}

export async function claimFeedbackPrompt(db: Db, id: string, now: Date) {
  return db.tx(async q => {
    await lock(q, id);
    const previous = await q.one<State>(
      'select last_visit,active_days,next_prompt from feedback_prompt_state where user_id=$1', [id]);
    const { show, state } = feedbackVisit(previous, now);
    if (state !== previous) await save(q, id, state);
    return { show };
  });
}

// Also cool down a voluntary submission made before a prompt was due.
export async function feedbackSent(q: Queryable, id: string, now: Date) {
  await lock(q, id);
  await save(q, id, {last_visit: now, active_days: 0, next_prompt: after(now, 30, Math.random)});
}
