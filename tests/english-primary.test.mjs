import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = ['web/src/Admin.tsx', 'web/src/Host.tsx', 'web/src/Widget.tsx'];
const allowed = [
  "{ code: 'cs', label: 'Čeština', speech: 'cs-CZ' }",
  "{ code: 'sk', label: 'Slovenčina', speech: 'sk-SK' }",
  "{ code: 'sl', label: 'Slovenščina', speech: 'sl-SI' }",
  "'Zdravo, ovo je kratak pregled izabranog glasa.'",
];
const serbian = /[čćžšđČĆŽŠĐ]|\b(nema|nije|učitavam|sačuvaj|obrisan|uklonjen|napravljen|preimenovan|kopiran|pošalji|posalji|izaberi|otvori|zatvori|preuzmi|podeli|izvestaj|pregled|glas|član|radni prostor|ključ|zahtev|nalaz|predlog|poziv|sastanak|snimi|pusti|čuvam|šaljem|potreban|izabrano|prebačeno|obrisati|novo ime|lozinka|promenjena|promenj|kopiraj|nalepi|pokušaj|greška|ažuriran|dodato|dodat|sadržaj|veza)\b/i;

test('Admin, Host and Widget UI copy is English-primary (optional language samples stay)', () => {
  const offenders = [];
  for (const rel of files) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (allowed.some((ok) => line.includes(ok))) continue;
      if (serbian.test(line)) offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 160)}`);
    }
  }
  assert.deepEqual(offenders, [], `Found non-English UI copy:\n${offenders.join('\n')}`);
});

test('Translated UI keeps key English labels and optional language labels', () => {
  const admin = fs.readFileSync(path.join(root, 'web/src/Admin.tsx'), 'utf8');
  const host = fs.readFileSync(path.join(root, 'web/src/Host.tsx'), 'utf8');
  const widget = fs.readFileSync(path.join(root, 'web/src/Widget.tsx'), 'utf8');
  assert.match(admin, /Member added\./);
  assert.match(admin, /Save the demo first, then start the export\./);
  assert.match(admin, /No voices yet|No voice profiles yet\. Create the first voice above\./);
  assert.match(admin, /Please wait…/);
  assert.match(host, /Open demo in a new tab/);
  assert.match(host, /Send the link before the call/);
  assert.match(host, /How to host the call in/);
  assert.match(widget, /Demo is temporarily unavailable/);
  assert.match(widget, /Transcription failed:/);
  assert.match(widget, /label: 'Čeština'/);
});
