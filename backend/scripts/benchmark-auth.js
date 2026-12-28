'use strict';

const os = require('node:os');
const { randomBytes } = require('node:crypto');
const { createPasswordService, parameters, maxConcurrent } = require('../src/modules/auth/password');

async function run() {
  const count = Number(process.argv[2] ?? 20);
  const concurrency = Number(process.argv[3] ?? 2);
  if (!Number.isInteger(count) || count < 1 || count > 1000 ||
      !Number.isInteger(concurrency) || concurrency < 1 || concurrency > maxConcurrent) {
    throw new Error('Expected 1–1000 samples and 1–4 concurrent hashes');
  }
  const service = createPasswordService();
  const password = randomBytes(32).toString('base64url');
  const timings = [];
  const checks = [];
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    const encoded = await service.hash(password);
    const hashed = performance.now();
    if (!await service.verify(password, encoded)) throw new Error('Verification failed');
    timings.push(Math.round(hashed - start));
    checks.push(Math.round(performance.now() - hashed));
  }
  const sorted = timings.toSorted((a, b) => a - b);
  const start = performance.now();
  await Promise.all(Array.from({ length: concurrency }, () => service.hash(password)));
  console.log({
    node: process.version, platform: process.platform, arch: process.arch,
    cpu: os.cpus()[0]?.model, parallelismAvailable: os.availableParallelism(),
    parameters, hashMs: timings, verifyMs: checks,
    medianMs: (sorted[Math.floor((count - 1) / 2)] + sorted[Math.floor(count / 2)]) / 2,
    p95Ms: count >= 20 ? sorted[Math.ceil(count * 0.95) - 1] : 'need 20 samples',
    concurrency, concurrentBatchMs: Math.round(performance.now() - start),
    peakRssKiB: process.resourceUsage().maxRSS,
  });
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
