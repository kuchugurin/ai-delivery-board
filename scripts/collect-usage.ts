// Collect usage from the agent logs into the projects' ledgers (<project>/board/usage.json): the same as the button on the
// Economics tab.
//
//   npm run usage:collect
//
// The projects root is KANBAN_PROJECTS_ROOT or the folder above this one, as in the board server.
import { resolve } from 'node:path';
import { Store } from '../server/store';
import { collectUsage } from '../server/usage/collect';

const root = process.env.KANBAN_PROJECTS_ROOT ?? resolve(process.cwd(), '..');
const report = await collectUsage(new Store(root));
for (const s of report.sources) {
  console.log(`${s.harness}: sessions with tokens ${s.sessions}, newly read ${s.read}${s.error ? ` - ERROR: ${s.error}` : ''}`);
}
for (const t of report.tenants) {
  console.log(`  ${t.name}: sessions in the ledger ${t.sessions}${t.written ? ', ledger updated' : ''}${t.error ? ` - ERROR: ${t.error}` : ''}`);
}
console.log(`Done in ${(report.took_ms / 1000).toFixed(1)} s.`);
if (report.sources.some((s) => s.error) || report.tenants.some((t) => t.error)) process.exitCode = 1;
