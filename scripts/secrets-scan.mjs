#!/usr/bin/env node
/**
 * Lightweight tracked-file secret scan used by CI.
 * It intentionally looks for high-signal credential formats; it is not a
 * replacement for a dedicated secret scanner or GitHub secret scanning.
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const MAX_BYTES = 2 * 1024 * 1024;
const patterns = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['AWS access key', /AKIA[0-9A-Z]{16}/],
  ['GitHub token', /gh[pousr]_[A-Za-z0-9]{30,}/],
  ['Slack token', /xox[baprs]-[0-9A-Za-z-]{10,}/],
  ['Stripe live key', /sk_live_[0-9A-Za-z]{20,}/],
  ['OpenAI/Anthropic key', /(?<![A-Za-z0-9])sk-(?:proj-|ant-)?[A-Za-z0-9_-]{24,}/],
  ['Google API key', /AIza[0-9A-Za-z_-]{35}/],
  ['Slack incoming webhook', /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_]{8,}\/[A-Za-z0-9_]{8,}\/[A-Za-z0-9_]{8,}/],
];

let files;
try {
  files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
} catch {
  files = [];
  for (const entry of fs.readdirSync('.', { recursive: true })) {
    const name = String(entry);
    if (!/(^|\/)(\.git|node_modules|dist|data|models|\.venv-tts)(\/|$)/.test(name)) files.push(name);
  }
}

const findings = [];
for (const file of files) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    continue;
  }
  if (!stat.isFile() || stat.size > MAX_BYTES) continue;
  let data;
  try {
    data = fs.readFileSync(file);
  } catch {
    continue;
  }
  if (data.includes(0)) continue; // binary
  const text = data.toString('utf8');
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    for (const [name, regex] of patterns) {
      if (regex.test(lines[i])) findings.push({ file, line: i + 1, name, sample: lines[i].trim().slice(0, 160) });
    }
  }
}

if (!findings.length) {
  console.log(`No credential patterns found in ${files.length} tracked file(s).`);
  process.exit(0);
}
for (const finding of findings) {
  console.error(`${finding.file}:${finding.line} [${finding.name}] ${finding.sample}`);
}
console.error(`\n${findings.length} potential secret(s) found. Remove them and rotate the credential before pushing.`);
process.exit(1);
