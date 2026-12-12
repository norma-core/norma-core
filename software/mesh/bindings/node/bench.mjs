import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import {
  MeshClient,
  deriveAddressFromPublicKey,
  deriveAddressFromSeedDir,
  parseAddress,
  startLocalRelay,
} from './index.mjs';

function percentileUs(sortedMs, p) {
  const idx = Math.min(sortedMs.length - 1, Math.round((sortedMs.length - 1) * p));
  return sortedMs[idx] * 1000.0;
}

async function measureSocketRtt(hostPort, iters, payloadLen = 64, concurrency = 1) {
  const [host, portStr] = hostPort.split(':');
  const port = Number(portStr);
  const msg = Buffer.alloc(payloadLen, 0x61);
  const rttsMs = [];

  await Promise.all(
    Array.from({ length: concurrency }, () =>
      new Promise((resolve, reject) => {
        const sock = net.createConnection({ host, port }, () => {
          sock.setNoDelay(true);
          let step = -1; // -1 = warmup
          let got = 0;
          let t0 = 0;
          const sendNext = () => {
            got = 0;
            t0 = performance.now();
            sock.write(msg);
          };
          sock.on('data', (chunk) => {
            got += chunk.length;
            if (got >= payloadLen) {
              const dt = performance.now() - t0;
              if (step >= 0) {
                rttsMs.push(dt);
              }
              step += 1;
              if (step < iters) {
                sendNext();
              } else {
                sock.end();
              }
            }
          });
          sock.on('end', resolve);
          sock.on('error', reject);
          sendNext();
        });
      }),
    ),
  );

  rttsMs.sort((a, b) => a - b);
  return {
    p50Us: percentileUs(rttsMs, 0.5),
    p95Us: percentileUs(rttsMs, 0.95),
    p99Us: percentileUs(rttsMs, 0.99),
  };
}

function echoBulkOne(hostPort, totalBytes, chunkBuf) {
  const [host, portStr] = hostPort.split(':');
  const port = Number(portStr);
  return new Promise((resolve, reject) => {
    let sent = 0;
    let received = 0;
    const sock = net.createConnection({ host, port }, () => {
      sock.setNoDelay(true);
      const pump = () => {
        while (sent < totalBytes) {
          const take = Math.min(chunkBuf.length, totalBytes - sent);
          const slice = take === chunkBuf.length ? chunkBuf : chunkBuf.subarray(0, take);
          sent += take;
          if (!sock.write(slice)) {
            sock.once('drain', pump);
            return;
          }
        }
      };
      pump();
    });
    sock.on('data', (chunk) => {
      received += chunk.length;
      if (received >= totalBytes) {
        sock.end();
      }
    });
    sock.on('end', () => resolve(received));
    sock.on('error', reject);
  });
}

async function runBench() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mesh-napi-bench-'));
  const relay = await startLocalRelay('127.0.0.1:0');
  let stationDirect = null;
  let cockpitDirect = null;
  let stationRelay = null;
  let cockpitRelay = null;

  try {
    // 1. Offline N-API address & key derivation throughput
    const seedInfo = deriveAddressFromSeedDir({
      stateDir: path.join(tmpDir, 'id-mesh'),
      seedDir: path.join(tmpDir, 'id-seed'),
      name: 'dogzilla',
      relays: ['203.0.113.10:47610'],
    });
    const parseIters = 10_000;
    const tParse0 = performance.now();
    for (let i = 0; i < parseIters; i += 1) {
      parseAddress(seedInfo.uri);
    }
    const parseUs = ((performance.now() - tParse0) * 1000) / parseIters;

    const pkIters = 5_000;
    const tPk0 = performance.now();
    for (let i = 0; i < pkIters; i += 1) {
      deriveAddressFromPublicKey({
        publicKeyB64Url: seedInfo.publicKeyB64Url,
        name: 'dogzilla',
      });
    }
    const pkUs = ((performance.now() - tPk0) * 1000) / pkIters;

    // 2. Direct UDP Node-API tunnel (1 stream & 8 concurrent sockets)
    stationDirect = await MeshClient.start({
      stateDir: path.join(tmpDir, 'st-direct'),
      name: 'station-direct',
      listen: '127.0.0.1:0',
      autoUpgradeDirect: false,
    });
    await stationDirect.startEchoListener(2);
    const invDirect = await stationDirect.createInvite({
      ttlSecs: 120,
      singleUse: true,
      includeRelays: false,
    });
    const directUri = `mesh://${stationDirect.nodeId}?direct=${stationDirect.info.listenAddr}&${invDirect.uri.split('?')[1]}`;

    cockpitDirect = await MeshClient.start({
      stateDir: path.join(tmpDir, 'ck-direct'),
      name: 'cockpit-direct',
      listen: '127.0.0.1:0',
      autoUpgradeDirect: false,
    });
    const tunDirect = await cockpitDirect.openStationTunnel(directUri, {
      waitConnected: true,
      connectTimeoutMs: 10_000,
    });

    const directRtt = await measureSocketRtt(tunDirect.webListenAddr, 300, 64);
    const chunk32k = crypto.randomBytes(32 * 1024);
    const singleTotal = 8 * 1024 * 1024;
    const tSingle0 = performance.now();
    await echoBulkOne(tunDirect.webListenAddr, singleTotal, chunk32k);
    const singleSec = (performance.now() - tSingle0) / 1000.0;
    const directSingleMib = singleTotal / (1024 * 1024) / singleSec;

    const parStreams = 8;
    const directParRtt = await measureSocketRtt(tunDirect.webListenAddr, 60, 64, parStreams);
    const perStream = 2 * 1024 * 1024;
    const parTotal = parStreams * perStream;
    const tPar0 = performance.now();
    await Promise.all(
      Array.from({ length: parStreams }, () =>
        echoBulkOne(tunDirect.webListenAddr, perStream, chunk32k),
      ),
    );
    const parSec = (performance.now() - tPar0) / 1000.0;
    const directParMib = parTotal / (1024 * 1024) / parSec;

    // 3. Relayed UDP Node-API tunnel
    stationRelay = await MeshClient.start({
      stateDir: path.join(tmpDir, 'st-relay'),
      name: 'station-relay',
      listen: '127.0.0.1:0',
      relays: [relay.listenAddr],
      autoUpgradeDirect: false,
    });
    await stationRelay.startEchoListener(2);
    const invRelay = await stationRelay.createInvite({
      ttlSecs: 120,
      singleUse: true,
      includeRelays: true,
    });
    const qNoDirect = invRelay.uri
      .split('?')[1]
      .split('&')
      .filter((kv) => !kv.startsWith('direct='))
      .join('&');
    const relayUri = `mesh://${stationRelay.nodeId}@${relay.listenAddr}?${qNoDirect}`;

    cockpitRelay = await MeshClient.start({
      stateDir: path.join(tmpDir, 'ck-relay'),
      name: 'cockpit-relay',
      listen: '127.0.0.1:0',
      autoUpgradeDirect: false,
    });
    const tunRelay = await cockpitRelay.openStationTunnel(relayUri, {
      waitConnected: true,
      connectTimeoutMs: 10_000,
    });

    const relayRtt = await measureSocketRtt(tunRelay.webListenAddr, 300, 64);
    const relayTotal = 4 * 1024 * 1024;
    const tRel0 = performance.now();
    await echoBulkOne(tunRelay.webListenAddr, relayTotal, chunk32k);
    const relSec = (performance.now() - tRel0) / 1000.0;
    const relayMib = relayTotal / (1024 * 1024) / relSec;

    console.log('### 6. Node.js / Electron Native `mesh-napi` Tunnel Benchmarks (`Node ' + process.version + '`)\n');
    console.log('| Profile | Streams | 64 B Echo p50 | p95 | p99 | Echo Goodput (MiB/s) | Echo Goodput (Mbps) |');
    console.log('|---|---:|---:|---:|---:|---:|---:|');
    console.log(
      `| Node \`net.Socket\` -> \`mesh-napi\` Direct UDP | 1 | ${directRtt.p50Us.toFixed(1)} µs | ${directRtt.p95Us.toFixed(1)} µs | ${directRtt.p99Us.toFixed(1)} µs | ${directSingleMib.toFixed(1)} MiB/s | ${(directSingleMib * 1.048576 * 8).toFixed(1)} Mbps |`,
    );
    console.log(
      `| Node \`net.Socket\` -> \`mesh-napi\` Direct UDP (multiplexed) | 8 | ${directParRtt.p50Us.toFixed(1)} µs | ${directParRtt.p95Us.toFixed(1)} µs | ${directParRtt.p99Us.toFixed(1)} µs | ${directParMib.toFixed(1)} MiB/s | ${(directParMib * 1.048576 * 8).toFixed(1)} Mbps |`,
    );
    console.log(
      `| Node \`net.Socket\` -> \`mesh-napi\` via UDP Relay | 1 | ${relayRtt.p50Us.toFixed(1)} µs | ${relayRtt.p95Us.toFixed(1)} µs | ${relayRtt.p99Us.toFixed(1)} µs | ${relayMib.toFixed(1)} MiB/s | ${(relayMib * 1.048576 * 8).toFixed(1)} Mbps |`,
    );
    console.log(
      `\n- **Offline N-API Address Ops**: \`parseAddress\` = **${parseUs.toFixed(2)} µs/op** (${Math.round(1e6 / parseUs).toLocaleString()} ops/s), \`deriveAddressFromPublicKey\` (\`SHA-384\` over 1,952-byte ML-DSA-65 key) = **${pkUs.toFixed(2)} µs/op** (${Math.round(1e6 / pkUs).toLocaleString()} ops/s).`,
    );
  } finally {
    if (cockpitDirect) await cockpitDirect.close();
    if (stationDirect) await stationDirect.close();
    if (cockpitRelay) await cockpitRelay.close();
    if (stationRelay) await stationRelay.close();
    await relay.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

await runBench();
