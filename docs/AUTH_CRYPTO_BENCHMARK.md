# Local Argon2id benchmark

Run `npm run bench:auth -- 20 2` in backend. Arguments are sequential sample
count (1–1000) and concurrent batch size (1–4). The defaults are 20 and 2.
The script reports individual durations, nearest-rank p95 for at least 20 hashes,
process peak RSS and batch wall time. It uses random ephemeral input.

Earlier baseline on Linux x64, Node 26.13.1, Intel Core i7-7500U at 2.70 GHz, four available
logical CPUs. argon2 0.45.3 with Argon2id, 65536 KiB, timeCost 3, parallelism 1.

| Measurement | Local result |
|---|---:|
| Median hash | 220.5 ms |
| p95 hash | 247 ms |
| Verification range | 200–255 ms |
| Two concurrent hashes, elapsed | 233 ms |
| Peak process RSS | 182944 KiB |

Hash samples in ms were 217, 200, 216, 244, 247, 215, 210, 211, 230, 218,
253, 239, 239, 196, 214, 226, 240, 234, 215 and 223. Verification samples
were 200, 206, 246, 246, 231, 210, 220, 227, 229, 234, 255, 231, 203, 224,
215, 220, 229, 231, 230 and 230.

Keep the current profile pending deployment measurements. Repeat under expected
CPU and memory quotas with real request rates. Budget roughly 64 MiB per active
hash plus process overhead, limit simultaneous work and monitor queue latency.
Peak RSS includes the entire benchmark process. These numbers are local observations,
not a production latency target.

## Current closure run

Node 26.13.1, npm 11.20.0, 20 samples on the [Siddharth checkout](WEEK_2_IMPLEMENTATION_FREEZE.md) under local test load. Median 226 ms,
p95 378 ms, two-job batch 352 ms, process peak RSS 182964 KiB. Re-run on the
deployment host before sizing capacity. Do not infer a regression from unequal load.

The password module now bounds hash, verify and dummy jobs together to four
per Node module instance with no pending queue. Saturation returns branded
AUTH_CAPACITY_EXCEEDED 503. At the existing profile allow about 256 MiB for
four jobs plus native, application and database overhead. Multiply by worker
count. Limit requests at the HTTP boundary as well. Track latency, RSS and
saturation by worker without recording passwords, hashes or tokens.
