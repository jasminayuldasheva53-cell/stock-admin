import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? (f === 'node_modules' ? [] : walk(p)) : p.endsWith('.js') || p.endsWith('.mjs') ? [p] : []; });
let bad = 0;
for (const f of [...walk('server'), ...walk('scripts'), ...walk('src/utils')]) {
  const r = spawnSync('node', ['--check', f], { encoding: 'utf8' });
  if (r.status) { bad++; console.error(f, r.stderr); }
}
console.log(bad ? `${bad} ta xato` : 'Sintaksis: hammasi joyida');
process.exit(bad ? 1 : 0);
