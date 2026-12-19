import { config } from './config.js';
import * as store from './store.js';
import { processNextMeetingJob, releaseStaleMeetingLocks } from './meeting-runner.js';

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const once = process.argv.includes('--once') || process.env.REMONA_MEETING_WORKER_ONCE === '1';
let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    stopping = true;
  });
}

await store.initStore();

if (once) {
  const released = releaseStaleMeetingLocks();
  const result = await processNextMeetingJob();
  await store.flushStore();
  console.log(
    JSON.stringify({
      event: 'meeting-worker-once',
      released,
      ...result,
      workerMode: config.meetingWorkerMode,
      dataDir: config.dataDir,
      postgres: store.postgresEnabled(),
    })
  );
  process.exit(0);
}

console.log(
  JSON.stringify({
    event: 'meeting-worker-start',
    mode: 'external',
    dataDir: config.dataDir,
    postgres: store.postgresEnabled(),
    pollMs: config.meetingWorkerPollMs,
  })
);

let processed = 0;
while (!stopping) {
  try {
    if (store.postgresEnabled()) {
      await store.refreshStoreFromPostgres().catch(() => undefined);
    }
    const result = await processNextMeetingJob();
    if (result.processed && result.meetingId) {
      processed += 1;
      console.log(JSON.stringify({ event: 'meeting-worker-job', ...result, processed }));
    } else {
      await sleep(config.meetingWorkerPollMs);
    }
  } catch (err) {
    console.error(JSON.stringify({ event: 'meeting-worker-error', error: (err as Error).message || String(err) }));
    await sleep(config.meetingWorkerPollMs);
  }
}

await store.flushStore();
console.log(JSON.stringify({ event: 'meeting-worker-stop', processed }));
process.exit(0);
