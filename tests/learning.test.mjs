import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Learning plan: turns sessions and findings into reviewable knowledge, script and A/B suggestions', async () => {
  const { buildLearningPlan } = await import(path.join(root, 'dist', 'learning.js'));
  const now = new Date().toISOString();
  const flow = {
    id: 'f1',
    name: 'Acme',
    knowledge: 'Acme creates invoices.',
    ab: { enabled: true, openingB: 'Shorter opening' },
  };
  const makeSession = (i, extra = {}) => ({
    id: `s${i}`,
    teamId: 't',
    flowId: 'f1',
    status: 'ended',
    transcript: [{ role: 'user', text: 'How much is Pro?', at: now }],
    visitor: { email: `lead${i}@example.com` },
    screensReached: ['Home', 'New invoice'],
    startedAt: now,
    createdAt: now,
    completed: i % 2 === 0,
    variant: i % 2 === 0 ? 'A' : 'B',
    durationSeconds: 70,
    ...extra,
  });
  const sessions = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => makeSession(i));
  const findings = [
    { id: 'find1', teamId: 't', demoId: 'f1', kind: 'unanswered', text: 'Could not answer: "Do you support Stripe?"', handled: false, timesSeen: 7, lastSeenAt: now, createdAt: now },
    { id: 'find2', teamId: 't', demoId: 'f1', kind: 'confusion', text: 'Visitors are stuck on the settings step', handled: false, timesSeen: 2, lastSeenAt: now, createdAt: now },
  ];
  const plan = buildLearningPlan(flow, sessions, findings, 30);
  assert.equal(plan.sessionsAnalyzed, 8);
  assert.equal(plan.topFindings[0].id, 'find1');
  assert.equal(plan.knowledgeAdditions.length, 2);
  assert.match(plan.knowledgeAdditions[0].suggestion, /verified answer/i);
  assert.ok(plan.scriptSuggestions.some((s) => /Completion is/.test(s)));
  assert.ok(plan.scriptSuggestions.some((s) => /Most visitors leave after/.test(s)));
  assert.ok(plan.openingSuggestion);
  assert.ok(plan.abSuggestion);
  assert.ok(plan.summary.length >= 2);
});
