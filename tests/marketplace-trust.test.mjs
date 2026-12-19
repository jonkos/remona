import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distServer = path.join(root, 'dist', 'server.js');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

async function waitHealth(base, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not become healthy');
}

test('Marketplace verified authors, reviews, featured collections and private team catalog', { timeout: 90000 }, async (t) => {
  if (!fs.existsSync(distServer)) {
    t.skip('dist/server.js not found — run pnpm build first');
    return;
  }
  let dnsTxt = '';
  const dnsServer = dgram.createSocket('udp4');
  dnsServer.on('message', (msg, rinfo) => {
    let offset = 12;
    while (offset < msg.length && msg[offset] !== 0) offset += 1 + msg[offset];
    const qEnd = offset + 1 + 4;
    const hasAnswer = Boolean(dnsTxt);
    const header = Buffer.alloc(12);
    msg.copy(header, 0, 0, 2);
    header.writeUInt16BE(0x8180, 2);
    header.writeUInt16BE(1, 4);
    header.writeUInt16BE(hasAnswer ? 1 : 0, 6);
    header.writeUInt16BE(0, 8);
    header.writeUInt16BE(0, 10);
    const parts = [header, msg.subarray(12, qEnd)];
    if (hasAnswer) {
      parts.push(Buffer.from([0xc0, 0x0c]));
      const meta = Buffer.alloc(8);
      meta.writeUInt16BE(16, 0);
      meta.writeUInt16BE(1, 2);
      meta.writeUInt32BE(60, 4);
      parts.push(meta);
      const txt = Buffer.from(dnsTxt, 'utf8');
      const len = Buffer.alloc(2);
      len.writeUInt16BE(txt.length + 1, 0);
      parts.push(len, Buffer.from([txt.length]), txt);
    }
    dnsServer.send(Buffer.concat(parts), rinfo.port, rinfo.address);
  });
  await new Promise((resolve) => dnsServer.bind(0, '127.0.0.1', resolve));
  const dnsPort = dnsServer.address().port;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remona-marketplace-trust-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [distServer], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      PUBLIC_URL: base,
      DATA_DIR: dataDir,
      TTS_ENABLED: 'off',
      LLM_API_KEY: '',
      RATE_LIMIT_ENABLED: 'off',
      LOG_LEVEL: 'error',
      REMONA_DNS_SERVERS: `127.0.0.1:${dnsPort}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d.toString()));
  const headers = { 'Content-Type': 'application/json' };
  try {
    await waitHealth(base);
    const makeFlow = async (body) => {
      const res = await fetch(`${base}/api/flows`, { method: 'POST', headers, body: JSON.stringify(body) });
      assert.equal(res.status, 201, `${stderr}\n${await res.clone().text().catch(() => '')}`);
      return (await res.json()).flow;
    };
    const template = await makeFlow({
      name: 'Verified Marketplace Demo',
      slug: 'verified-marketplace-demo',
      product: 'Acme CRM',
      goal: 'Book a call',
      targetUrl: `${base}/demo-app/`,
      listed: true,
      marketplace: { category: 'Sales', tags: ['crm'], description: 'A marketplace template.', author: 'Acme RevOps' },
    });
    const privateCatalogDemo = await makeFlow({
      name: 'Internal Team Demo',
      slug: 'internal-team-demo',
      product: 'Acme Internal',
      targetUrl: `${base}/demo-app/`,
      listed: false,
      marketplace: { category: 'Internal', teamCatalog: true, description: 'Private team catalog only.' },
    });
    assert.equal(privateCatalogDemo.marketplace.teamCatalog, true);

    // Verified author profile: save, request token, fail before DNS, succeed after TXT is published.
    const authorSaveRes = await fetch(`${base}/api/marketplace/author`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ displayName: 'Acme RevOps', website: 'https://acme.example.test', supportEmail: 'support@acme.example.test' }),
    });
    assert.equal(authorSaveRes.status, 200, await authorSaveRes.clone().text());
    const savedAuthor = await authorSaveRes.json();
    assert.equal(savedAuthor.author.displayName, 'Acme RevOps');
    assert.equal(savedAuthor.author.verified, false);
    assert.equal(savedAuthor.instructions, null);

    const requestRes = await fetch(`${base}/api/marketplace/author/verify/request`, { method: 'POST', headers, body: '{}' });
    assert.equal(requestRes.status, 200);
    const verification = await requestRes.json();
    assert.equal(verification.instructions.txtName, '_remona-author.acme.example.test');
    assert.match(verification.instructions.txtValue, /^remona-author=[a-f0-9]+$/);

    const failedVerifyRes = await fetch(`${base}/api/marketplace/author/verify`, { method: 'POST', headers, body: '{}' });
    assert.equal(failedVerifyRes.status, 400);

    dnsTxt = verification.instructions.txtValue;
    const verifyRes = await fetch(`${base}/api/marketplace/author/verify`, { method: 'POST', headers, body: '{}' });
    assert.equal(verifyRes.status, 200, await verifyRes.clone().text());
    const verified = await verifyRes.json();
    assert.equal(verified.author.verified, true);
    assert.match(verified.detail, /TXT record matched/);

    const catalogAfterVerify = await (await fetch(`${base}/api/marketplace/templates`)).json();
    const listedTemplate = catalogAfterVerify.templates.find((item) => item.id === template.id);
    assert.equal(listedTemplate.author.displayName, 'Acme RevOps');
    assert.equal(listedTemplate.author.verified, true);
    assert.equal(listedTemplate.author.website, 'https://acme.example.test');
    assert.deepEqual(listedTemplate.rating, { average: 0, count: 0, distribution: [{ stars: 5, count: 0 }, { stars: 4, count: 0 }, { stars: 3, count: 0 }, { stars: 2, count: 0 }, { stars: 1, count: 0 }] });
    assert.ok(!catalogAfterVerify.templates.some((item) => item.id === privateCatalogDemo.id));

    // Reviews: create, update by email (no duplicates), another reviewer, aggregate, moderate and delete.
    const createReviewRes = await fetch(`${base}/api/marketplace/templates/${template.slug}/reviews`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ authorName: 'Dana', email: 'dana@example.test', rating: 4, title: 'Solid start', body: 'Saved us setup time.' }),
    });
    assert.equal(createReviewRes.status, 201, await createReviewRes.clone().text());
    const createdReview = await createReviewRes.json();
    assert.equal(createdReview.summary.count, 1);
    assert.equal(createdReview.summary.average, 4);
    assert.equal(createdReview.review.email, undefined);

    const updateReviewRes = await fetch(`${base}/api/marketplace/templates/${template.slug}/reviews`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ authorName: 'Dana', email: 'DANA@example.test', rating: 2, title: 'Changed my mind', body: 'Needs more steps.' }),
    });
    assert.equal(updateReviewRes.status, 201);
    const updatedReview = await updateReviewRes.json();
    assert.equal(updatedReview.review.id, createdReview.review.id);
    assert.equal(updatedReview.summary.count, 1);
    assert.equal(updatedReview.summary.average, 2);

    const anonymousReviewRes = await fetch(`${base}/api/marketplace/templates/${template.slug}/reviews`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ authorName: 'Visitor', rating: 5, body: 'Worked well for our team.' }),
    });
    assert.equal(anonymousReviewRes.status, 201, await anonymousReviewRes.clone().text());

    const invalidReviewRes = await fetch(`${base}/api/marketplace/templates/${template.slug}/reviews`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ authorName: 'Bad', rating: 9 }),
    });
    assert.equal(invalidReviewRes.status, 400);

    const publicReviews = await (await fetch(`${base}/api/marketplace/templates/${template.slug}/reviews`)).json();
    assert.equal(publicReviews.summary.count, 2);
    assert.equal(publicReviews.summary.average, 3.5);
    assert.ok(publicReviews.reviews.every((review) => review.email === undefined));

    const catalogWithRatings = await (await fetch(`${base}/api/marketplace/templates`)).json();
    const ratedTemplate = catalogWithRatings.templates.find((item) => item.id === template.id);
    assert.equal(ratedTemplate.rating.count, 2);
    assert.equal(ratedTemplate.rating.average, 3.5);

    const ownershipReviews = await (await fetch(`${base}/api/flows/${template.id}/reviews`)).json();
    assert.equal(ownershipReviews.reviews.length, 2);
    assert.equal(ownershipReviews.reviews.find((review) => review.id === createdReview.review.id).email, 'dana@example.test');

    const hideRes = await fetch(`${base}/api/marketplace/reviews/${createdReview.review.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ hidden: true }),
    });
    assert.equal(hideRes.status, 200);
    const hiddenReview = await hideRes.json();
    assert.equal(hiddenReview.review.hidden, true);
    assert.equal(hiddenReview.summary.count, 1);
    assert.equal(hiddenReview.summary.average, 5);

    const afterHide = await (await fetch(`${base}/api/marketplace/templates/${template.slug}/reviews`)).json();
    assert.equal(afterHide.reviews.length, 1);
    assert.equal(afterHide.reviews[0].authorName, 'Visitor');

    const restoreRes = await fetch(`${base}/api/marketplace/reviews/${createdReview.review.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ hidden: false }),
    });
    assert.equal(restoreRes.status, 200);
    assert.equal((await restoreRes.json()).summary.count, 2);

    const deleteReviewRes = await fetch(`${base}/api/marketplace/reviews/${createdReview.review.id}`, { method: 'DELETE' });
    assert.equal(deleteReviewRes.status, 200);
    const afterDelete = await (await fetch(`${base}/api/marketplace/templates/${template.slug}/reviews`)).json();
    assert.equal(afterDelete.summary.count, 1);

    // Featured collections: public listing, update and delete.
    const missingNameRes = await fetch(`${base}/api/marketplace/collections`, { method: 'POST', headers, body: JSON.stringify({ templateIds: [template.id] }) });
    assert.equal(missingNameRes.status, 400);
    const emptyCollectionRes = await fetch(`${base}/api/marketplace/collections`, { method: 'POST', headers, body: JSON.stringify({ name: 'Empty', templateIds: [] }) });
    assert.equal(emptyCollectionRes.status, 400);
    const createCollectionRes = await fetch(`${base}/api/marketplace/collections`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Sales starter pack', description: 'Curated sales templates.', templateIds: [template.id], featured: true }),
    });
    assert.equal(createCollectionRes.status, 201, await createCollectionRes.clone().text());
    const collection = (await createCollectionRes.json()).collection;
    assert.equal(collection.featured, true);
    assert.deepEqual(collection.templateIds, [template.id]);

    const publicCollections = await (await fetch(`${base}/api/marketplace/collections`)).json();
    assert.equal(publicCollections.collections.length, 1);
    assert.equal(publicCollections.collections[0].name, 'Sales starter pack');
    assert.equal(publicCollections.collections[0].templates[0].id, template.id);
    assert.equal(publicCollections.collections[0].templates[0].author.verified, true);
    assert.equal(publicCollections.collections[0].templates[0].rating.count, 1);
    assert.equal(publicCollections.collections[0].createdByTeamId, undefined);

    const collectionPatchRes = await fetch(`${base}/api/marketplace/collections/${collection.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ description: 'Updated collection.', featured: false }),
    });
    assert.equal(collectionPatchRes.status, 200);
    const patchedCollection = (await collectionPatchRes.json()).collection;
    assert.equal(patchedCollection.featured, undefined);
    assert.equal(patchedCollection.description, 'Updated collection.');

    const collectionDeleteRes = await fetch(`${base}/api/marketplace/collections/${collection.id}`, { method: 'DELETE' });
    assert.equal(collectionDeleteRes.status, 200);
    assert.equal((await (await fetch(`${base}/api/marketplace/collections`)).json()).collections.length, 0);

    // Private team catalog: listing is workspace-only, install forks it as a private draft.
    const privateCatalog = await (await fetch(`${base}/api/marketplace/private`)).json();
    assert.deepEqual(privateCatalog.demos.map((demo) => demo.id), [privateCatalogDemo.id]);

    const publicForkRes = await fetch(`${base}/api/marketplace/private/${template.id}/fork`, { method: 'POST', headers, body: '{}' });
    assert.equal(publicForkRes.status, 404);

    const privateForkRes = await fetch(`${base}/api/marketplace/private/${privateCatalogDemo.id}/fork`, { method: 'POST', headers, body: '{}' });
    assert.equal(privateForkRes.status, 201, await privateForkRes.clone().text());
    const privateFork = await privateForkRes.json();
    assert.equal(privateFork.flow.forkedFrom.demoId, privateCatalogDemo.id);
    assert.equal(privateFork.flow.status, 'paused');
    assert.equal(privateFork.flow.listed, false);
    assert.equal(privateFork.flow.privateFork, true);
    assert.equal(privateFork.template.marketplace.installs, 1);

    // Changing the website invalidates a prior author verification.
    const websiteChangeRes = await fetch(`${base}/api/marketplace/author`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ website: 'https://new-site.example.test' }),
    });
    assert.equal(websiteChangeRes.status, 200);
    const changed = await websiteChangeRes.json();
    assert.equal(changed.author.verified, false);
    assert.equal(changed.instructions, null);
  } finally {
    child.kill('SIGTERM');
    dnsServer.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
