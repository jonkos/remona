import { config } from './config.js';
import * as store from './store.js';
import { processNextVideoJob, releaseStaleVideoJobs, videoQueueStatus } from './video.js';

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const once = process.argv.includes('--once') || process.env.REMONA_VIDEO_WORKER_ONCE === '1';
let stopping = false;

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    stopping = true;
  });
}

await store.initStore();

if (once) {
  const released = releaseStaleVideoJobs();
  const result = await processNextVideoJob();
  console.log(
    JSON.stringify({
      event: 'video-worker-once',
      released,
      ...result,
      queue: videoQueueStatus(),
      dataDir: config.dataDir,
      postgres: store.postgresEnabled(),
    })
  );
  process.exit(0);
}

console.log(
  JSON.stringify({
    event: 'video-worker-start',
    mode: 'external',
    dataDir: config.dataDir,
    postgres: store.postgresEnabled(),
    pollMs: config.videoWorkerPollMs,
  })
);

let processed = 0;
while (!stopping) {
  try {
    if (store.postgresEnabled()) {
      await store.refreshStoreFromPostgres().catch(() => undefined);
    }
    const result = await processNextVideoJob();
    if (result.processed) {
      processed += 1;
      console.log(JSON.stringify({ event: 'video-worker-job', ...result, processed }));
    } else {
      await sleep(config.videoWorkerPollMs);
    }
  } catch (err) {
    console.error(JSON.stringify({ event: 'video-worker-error', error: (err as Error).message || String(err) }));
    await sleep(config.videoWorkerPollMs);
  }
}

console.log(JSON.stringify({ event: 'video-worker-stop', processed }));
process.exit(0);
