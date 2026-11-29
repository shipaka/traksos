import path from 'node:path';
import { fileURLToPath } from 'node:url';

type Failure = 'invalid_target' | 'invalid_revision' | 'invalid_timeout' | 'unavailable' | 'invalid_response' | 'not_ready' | 'wrong_revision' | 'not_sandbox';
export type CandidateCheck = { ok: true; revision: string } | { ok: false; reason: Failure };

/**
 * Read-only rehearsal preflight. No auth, redirects, remote targets, proxy
 * changes or production mutations. A successful check is not cutover approval.
 */
export async function checkReleaseCandidate(origin: string, revision: string, timeoutMs = 4000): Promise<CandidateCheck> {
  const fail = (reason: Failure): CandidateCheck => ({ ok: false, reason });
  const match = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})$/.exec(origin);
  if (!match || Number(match[1]) < 1024 || Number(match[1]) > 65535) return fail('invalid_target');
  if (!/^[0-9a-f]{40}$/.test(revision)) return fail('invalid_revision');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) return fail('invalid_timeout');
  let response: Response;
  try {
    response = await fetch(origin + '/api/ready', {
      method: 'GET', redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'application/json' },
    });
  } catch {
    return fail('unavailable');
  }
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => {});
    return fail('not_ready');
  }
  if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel().catch(() => {});
    return fail('invalid_response');
  }
  // Read only a small bounded response; never print provider error details.
  const reader = response.body?.getReader();
  if (!reader) return fail('invalid_response');
  const decoder = new TextDecoder();
  let size = 0, body = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 4096) return fail('invalid_response');
      body += decoder.decode(chunk.value, { stream: true });
    }
    body += decoder.decode();
  } catch {
    return fail('unavailable');
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  let data: unknown;
  try { data = JSON.parse(body); } catch { return fail('invalid_response'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('invalid_response');
  const d = data as Record<string, unknown>;
  if (d.sandbox !== true) return fail('not_sandbox');
  if (d.buildRevision !== revision) return fail('wrong_revision');
  if (d.ready !== true || d.reason !== 'ready') return fail('not_ready');
  return { ok: true, revision };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  if (args.length !== 2) {
    console.error('Usage: checkReleaseCandidate.ts http://127.0.0.1:PORT EXPECTED_SHA');
    process.exitCode = 2;
  } else {
    const result = await checkReleaseCandidate(args[0], args[1]);
    console.log(JSON.stringify(result));
    process.exitCode = result.ok ? 0 : 1;
  }
}
