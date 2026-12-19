#!/usr/bin/env node
/**
 * Remona demo CI
 *
 * Runs configuration, knowledge, links, steps and hotspot checks (plus optional
 * deep screen drift / live reachability) for every demo in a workspace.
 *
 * Usage:
 *   REMONA_URL=http://127.0.0.1:8787 REMONA_API_KEY=... node scripts/demo-ci.mjs
 *   REMONA_URL=... REMONA_API_KEY=... node scripts/demo-ci.mjs --demo acme-demo --deep
 *   REMONA_URL=... REMONA_API_KEY=... node scripts/demo-ci.mjs --json
 *
 * Exit code 0 when every demo passes (warnings are allowed), 1 on any failure.
 */
const base = (process.env.REMONA_URL || process.env.PUBLIC_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const apiKey = process.env.REMONA_API_KEY || process.env.OPENDEMO_API_KEY || '';
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const demoIndex = args.indexOf('--demo');
const demoFilter = demoIndex !== -1 ? args[demoIndex + 1] : '';
const deep = flags.has('--deep');
const json = flags.has('--json');
const archived = flags.has('--archived');
const fix = flags.has('--fix');
const help = flags.has('--help') || flags.has('-h');

if (help) {
  console.log(`Usage: node scripts/demo-ci.mjs [--demo <slug-or-id>] [--deep] [--fix] [--json] [--archived]
  --fix  apply deterministic safe autofixes (opening, goal, guardrails, hotspots, links, limits)
Environment: REMONA_URL (default http://127.0.0.1:8787), REMONA_API_KEY`);
  process.exit(0);
}

if (!apiKey) {
  console.error('REMONA_API_KEY is required (create one in Dashboard → Developers).');
  process.exit(2);
}

async function api(path, options = {}) {
  const res = await fetch(`${base}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) throw new Error(`${options.method || 'GET'} ${path} → HTTP ${res.status}: ${data.error || data.raw || text.slice(0, 200)}`);
  return data;
}

const icon = (status) => (status === 'pass' ? '✓' : status === 'warn' ? '!' : '✗');

async function main() {
  const list = await api(`/api/v1/demos${archived ? '?archived=1' : ''}`);
  let demos = list.demos || [];
  if (demoFilter) {
    demos = demos.filter((d) => d.id === demoFilter || d.slug === demoFilter || d.token === demoFilter || d.name === demoFilter);
    if (!demos.length) throw new Error(`No demo matches “${demoFilter}”.`);
  }
  if (!demos.length) {
    console.log('No demos found.');
    return 0;
  }
  const reports = [];
  for (const demo of demos) {
    const demoKey = encodeURIComponent(demo.slug || demo.token || demo.id);
    let report = await api(`/api/v1/demos/${demoKey}/check`, {
      method: 'POST',
      body: JSON.stringify({ deep }),
    });
    let applied = [];
    let fixMessage = '';
    if (fix) {
      const fixed = await api(`/api/v1/demos/${demoKey}/autofix`, { method: 'POST', body: '{}' });
      applied = fixed.applied || [];
      fixMessage = fixed.message || '';
      report = deep
        ? await api(`/api/v1/demos/${demoKey}/check`, { method: 'POST', body: JSON.stringify({ deep: true }) })
        : fixed.report || report;
    }
    reports.push({ demo, report, ...(fix ? { applied, fixMessage } : {}) });
  }
  if (json) {
    console.log(JSON.stringify({ base, deep, fix, reports }, null, 2));
  } else {
    console.log(`Remona demo CI · ${base} · ${reports.length} demo(s)${deep ? ' · deep checks' : ''}${fix ? ' · autofix' : ''}`);
    for (const { demo, report, applied, fixMessage } of reports) {
      const health = report.health ? ` · health ${report.health.score}/100 (${report.health.grade})` : '';
      console.log(`\n${report.ok ? '✓' : '✗'} ${demo.name} (${report.demo})${health} — ${report.summary.pass} pass, ${report.summary.warn} warn, ${report.summary.fail} fail`);
      if (fix) {
        console.log(applied?.length ? `  ↻ autofixed: ${applied.join('; ')}` : `  ↻ autofix: ${fixMessage || 'nothing safe to fix'}`);
      }
      for (const check of report.checks) {
        console.log(`  ${icon(check.status)} ${check.title}: ${check.detail}`);
      }
      if (report.suggestions?.length) {
        console.log('  Suggested fixes:');
        for (const suggestion of report.suggestions) {
          console.log(`    ${suggestion.autoFixable ? '[auto]' : '[manual]'} ${suggestion.title}: ${suggestion.recommendation}`);
        }
      }
    }
    const failed = reports.filter((r) => !r.report.ok).length;
    console.log(`\n${failed ? `✗ ${failed} demo(s) failed` : '✓ All demos passed'}`);
  }
  return reports.some((r) => !r.report.ok) ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(`demo-ci failed: ${err.message}`);
    process.exit(2);
  });
