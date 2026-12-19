#!/usr/bin/env node
/**
 * Remona golden-question eval runner.
 * Usage:
 *   REMONA_URL=http://127.0.0.1:8787 REMONA_API_KEY=... node scripts/eval-golden.mjs --demo acme-demo
 *   REMONA_URL=... REMONA_API_KEY=... node scripts/eval-golden.mjs --json
 */
const base = (process.env.REMONA_URL || process.env.PUBLIC_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const apiKey = process.env.REMONA_API_KEY || process.env.OPENDEMO_API_KEY || '';
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const demoIndex = args.indexOf('--demo');
const demoFilter = demoIndex !== -1 ? args[demoIndex + 1] : '';
const json = flags.has('--json');
const help = flags.has('--help') || flags.has('-h');
if (help) {
  console.log('Usage: node scripts/eval-golden.mjs [--demo <slug-or-id>] [--json]\nEnvironment: REMONA_URL, REMONA_API_KEY');
  process.exit(0);
}
if (!apiKey) {
  console.error('REMONA_API_KEY is required (create one in Dashboard → Developers).');
  process.exit(2);
}
async function api(path) {
  const res = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${apiKey}` } });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) throw new Error(`GET ${path} → HTTP ${res.status}: ${data.error || data.raw || text.slice(0, 200)}`);
  return data;
}
async function main() {
  const list = await api('/api/v1/demos');
  let demos = list.demos || [];
  if (demoFilter) {
    demos = demos.filter((d) => d.id === demoFilter || d.slug === demoFilter || d.token === demoFilter || d.name === demoFilter);
    if (!demos.length) throw new Error(`No demo matches “${demoFilter}”.`);
  }
  const reports = [];
  for (const demo of demos) {
    const result = await api(`/api/v1/demos/${encodeURIComponent(demo.slug || demo.token || demo.id)}/evals`);
    reports.push({ demo: { id: demo.id, name: demo.name, slug: demo.slug }, result });
  }
  const failedDemos = reports.filter((item) => item.result.failed > 0);
  if (json) {
    console.log(JSON.stringify({ base, reports, failedDemos: failedDemos.length }, null, 2));
  } else {
    console.log(`Remona golden evals · ${base} · ${reports.length} demo(s)`);
    for (const { demo, result } of reports) {
      console.log(`\n${result.failed ? '✗' : '✓'} ${demo.name} — ${result.passed}/${result.total} passed · ${result.score}% score`);
      if (result.total === 0) console.log('  No golden questions configured.');
      for (const item of result.results) {
        console.log(`  ${item.passed ? '✓' : '✗'} ${item.id}: ${item.question} (${item.score}%)${item.reason ? ` — ${item.reason}` : ''}`);
      }
    }
    console.log(`\n${failedDemos.length ? `✗ ${failedDemos.length} demo(s) have failing golden questions` : '✓ All golden questions passed'}`);
  }
  return failedDemos.length ? 1 : 0;
}
main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(`eval-golden failed: ${err.message}`);
    process.exit(2);
  });
