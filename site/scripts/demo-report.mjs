// Adds the demo report to the built site, at dist/reports/, the way
// site-deploy.yml adds every report. Canary's own report needs the run history
// that only that workflow has.
//
//   npm run demo-report --prefix site      (after the build)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const run = (script, ...args) =>
  execFileSync(process.execPath, [join(root, script), ...args], {
    stdio: 'inherit',
  });

const work = mkdtempSync(join(tmpdir(), 'demo-report-'));
try {
  const listed = readFileSync(join(root, '.github/site/sites.json'), 'utf8');
  const demo = JSON.parse(listed).filter(({ slug }) => slug === 'demo');
  const sites = join(work, 'sites.json');
  writeFileSync(sites, JSON.stringify(demo));
  run('scripts/demo-feed.mjs', '--out', join(work, 'demo.site.json'));
  run(
    'agents/skills/claude-code/barda/scripts/cli.mjs',
    ...['--strict', '--home', '/', '--sites', sites],
    ...['--out', join(root, 'site/dist/reports')],
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
