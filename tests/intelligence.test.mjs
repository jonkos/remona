import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Lead intelligence: scores a hot qualified lead and a cold anonymous visit', async () => {
  const { sessionIntelligence } = await import(path.join(root, 'dist', 'intelligence.js'));
  const base = {
    id: 's1',
    teamId: 'team',
    flowId: 'f1',
    status: 'ended',
    transcript: [],
    startedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    screensReached: [],
    completed: false,
  };
  const hot = sessionIntelligence({
    ...base,
    visitor: { id: 'u1', email: 'ana@acme.com', name: 'Ana', company: 'Acme' },
    transcript: [
      { role: 'user', text: 'How much does the Pro plan cost?', at: '' },
      { role: 'assistant', text: 'Pro is $99.', at: '' },
      { role: 'user', text: 'Can I book a call with a person? We need an integration.', at: '' },
    ],
    durationSeconds: 90,
    screensReached: ['a', 'b', 'c'],
    answers: [{ question: 'Team size', answer: '40' }, { question: 'Need', answer: 'Approvals' }],
    ready: true,
    completed: true,
    rating: 5,
  });
  assert.equal(hot.intent, 'hot');
  assert.ok(hot.score >= 65, `score ${hot.score}`);
  assert.match(hot.nextAction, /sales|call/i);
  assert.ok(hot.signals.includes('email captured'));
  assert.ok(hot.signals.includes('qualified as ready'));

  const cold = sessionIntelligence({ ...base, transcript: [], status: 'active' });
  assert.equal(cold.intent, 'cold');
  assert.equal(cold.score, 0);
  assert.deepEqual(cold.signals, []);

  const warm = sessionIntelligence({
    ...base,
    visitor: { email: 'warm@example.com' },
    transcript: [{ role: 'user', text: 'Where is the export button?', at: '' }],
    completed: true,
  });
  assert.equal(warm.intent, 'warm');
  assert.ok(warm.score >= 30 && warm.score < 65, `score ${warm.score}`);
});
