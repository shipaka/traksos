// Audit imports from the actual web entry without deleting any source files.
// Run from repository root. Orphans may be test-only: review before removal.
import { readdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const src = resolve('web/src');
// Reviewed leaf shared by the server catalog and the offline browser indexes.
// No other server module is an approved frontend entry.
const sharedLeaves = new Set([resolve('server/src/domain/shopSearchTerms.ts')]);
const extensions = new Set(['.ts', '.tsx', '.css']);
async function filesUnder(dir) {
  const children = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(children.map(entry => {
    const file = join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(file)
      : Promise.resolve(entry.isFile() && extensions.has(extname(file)) ? [file] : []);
  }));
  return nested.flat();
}
const all = new Set(await filesUnder(src));
const sources = new Map(await Promise.all([...all].map(async path =>
  [path, await readFile(path, 'utf8')])));
const seen = new Set();
const missing = [];
const pending = [join(src, 'main.tsx')];
const importRe = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*|\brequire\s*\(\s*)['"]((?:\.\/|\.\.\/)[^'"]+)['"]/g;
while (pending.length) {
  const path = pending.pop();
  if (seen.has(path)) continue;
  seen.add(path);
  const body = sources.get(path);
  if (body === undefined) { missing.push(path); continue; }
  for (const match of body.matchAll(importRe)) {
    const name = match[1].split(/[?#]/, 1)[0];
    const target = resolve(dirname(path), name);
    const choices = [target, target + '.ts', target + '.tsx', target + '.css',
      join(target, 'index.ts'), join(target, 'index.tsx')];
    const found = choices.find(candidate => all.has(candidate));
    if (found) pending.push(found);
    else if (/\.(ts|tsx|css)$/.test(name)) {
      if (sharedLeaves.has(target)) {
        const shared = await readFile(target, 'utf8').catch(() => null);
        // Keep this an actual dependency-free leaf, not a way to hide server imports.
        if (shared?.trim() && !/\bimport\s*(?:\(|['"])|\brequire\s*\(|\bfrom\s*['"]/.test(shared)) continue;
      }
      missing.push(relative(src, path) + ' -> ' + name);
    }
  }
}
const unused = [...all].filter(path => !seen.has(path))
  .map(path => relative(src, path)).sort();
// Deliberate inactive candidates are NOT active UI. Without the explicit
// manifest option, --strict retains the original no-orphans contract.
const staged = new Set(), stagedErrors = [], stagedMissingImports = [];
const manifestArg = process.argv.indexOf('--staged-manifest');
if (manifestArg >= 0) {
  try {
    const file = process.argv[manifestArg + 1];
    if (!file || file.startsWith('--')) throw Error('missing manifest path');
    const manifest = JSON.parse(await readFile(file, 'utf8'));
    if (manifest.version !== 1 || !Array.isArray(manifest.entries) || manifest.entries.length > 200)
      throw Error('invalid staged manifest');
    const declared = new Set();
    for (const entry of manifest.entries) {
      const {path, blob, group, evidence, blockedBy} = entry ?? {};
      if (typeof path !== 'string' || !/^(?:[\w-]+\/)*[\w-]+\.(?:tsx?|css)$/.test(path) ||
          typeof blob !== 'string' || !/^[a-f0-9]{40}$/.test(blob) ||
          typeof group !== 'string' || !/^[a-z0-9-]+$/.test(group) ||
          typeof evidence !== 'string' || !/^docs\/(?:[\w-]+\/)*[\w.-]+\.md$/.test(evidence) ||
          typeof blockedBy !== 'string' || blockedBy.trim().length < 20) {
        stagedErrors.push('Invalid staged entry: ' + String(path)); continue;
      }
      if (declared.has(path)) { stagedErrors.push('Duplicate staged entry: ' + path); continue; }
      declared.add(path);
      const full = join(src, path), body = sources.get(full);
      if (body === undefined || seen.has(full)) {
        stagedErrors.push('Staged entry missing or now reachable: ' + path); continue;
      }
      const bytes = Buffer.from(body, 'utf8');
      const actual = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
      if (actual !== blob) { stagedErrors.push('Staged content changed; review required: ' + path); continue; }
      if (!(await readFile(evidence, 'utf8').catch(() => '')).trim()) {
        stagedErrors.push('Staged evidence missing: ' + path); continue;
      }
      staged.add(path);
      for (const match of body.matchAll(importRe)) {
        const name = match[1].split(/[?#]/, 1)[0], target = resolve(dirname(full), name);
        const choices = [target, target + '.ts', target + '.tsx', target + '.css',
          join(target, 'index.ts'), join(target, 'index.tsx')];
        if (!choices.some(candidate => all.has(candidate)) && /\.(ts|tsx|css)$/.test(name)) {
          // Explicit relative dependencies outside web/src may be shared code.
          if (!(await readFile(target).catch(() => null)))
            stagedMissingImports.push(path + ' -> ' + name);
        }
      }
    }
  } catch (error) { stagedErrors.push('Invalid staged manifest: ' + error.message); }
}
const unexpected = unused.filter(path => !staged.has(path));
const result = {
  checked: all.size, reachable: seen.size,
  stagedModules: [...staged].sort(),
  stagedErrors,
  stagedMissingImports: stagedMissingImports.sort(),
  candidateModules: unexpected.filter(path => !path.endsWith('.css')),
  candidateStyles: unexpected.filter(path => path.endsWith('.css')),
  missingImports: missing.sort()
};
console.log('TrakSOS source reachability (no automatic deletion):\n' +
  JSON.stringify(result, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFile } = await import('node:fs/promises');
  await appendFile(process.env.GITHUB_STEP_SUMMARY,
    '### UI source inventory\n' +
    '- Reachable: ' + seen.size + '/' + all.size + '\n' +
    '- Deliberately inactive (not released): ' + result.stagedModules.length + '\n' +
    '- Staged inventory/dependency errors: ' + (stagedErrors.length + stagedMissingImports.length) + '\n' +
    '- Potential orphan modules: ' + result.candidateModules.length + '\n' +
    '- Potential orphan styles: ' + result.candidateStyles.length + '\n');
}
if (missing.length || stagedErrors.length || stagedMissingImports.length ||
    (process.argv.includes('--strict') && unexpected.length)) {
  process.exitCode = 1;
}
