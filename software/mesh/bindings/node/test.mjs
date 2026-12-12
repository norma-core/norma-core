import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  MeshClient,
  deriveAddressFromPublicKey,
  deriveAddressFromSeedDir,
  parseAddress,
  startLocalRelay,
} from './index.mjs';

function sendAndReceiveExact(hostPort, payload) {
  const [host, portStr] = hostPort.split(':');
  const port = Number(portStr);
  return new Promise((resolve, reject) => {
    const chunks = [];
    let received = 0;
    const sock = net.createConnection({ host, port }, () => {
      sock.setNoDelay(true);
      sock.write(payload);
    });
    sock.on('data', (chunk) => {
      chunks.push(chunk);
      received += chunk.length;
      if (received >= payload.length) {
        sock.end();
      }
    });
    sock.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    sock.on('error', reject);
  });
}

test('deterministic address derivation from seed & public key, and invite hygiene', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mesh-napi-seed-'));
  try {
    const derived1 = deriveAddressFromSeedDir({
      stateDir: path.join(tmpDir, 'mesh'),
      seedDir: tmpDir,
      name: 'dogzilla',
      relays: ['127.0.0.1:47610'],
      tcpRelays: ['127.0.0.1:4443'],
    });
    assert.equal(derived1.nodeId.length, 64);
    assert.equal(derived1.label, `dogzilla#${derived1.shortPrefix}`);
    assert.equal(derived1.hasInvite, false);
    assert.ok(derived1.overlayIpv6.startsWith('fd00:'));

    const derivedFromPk = deriveAddressFromPublicKey({
      publicKeyB64Url: derived1.publicKeyB64Url,
      name: 'dogzilla',
      relays: ['127.0.0.1:47610'],
      tcpRelays: ['127.0.0.1:4443'],
    });
    assert.equal(derivedFromPk.nodeId, derived1.nodeId);
    assert.equal(derivedFromPk.uri, derived1.uri);

    const parsed = parseAddress(derived1.uri);
    assert.equal(parsed.nodeId, derived1.nodeId);
    assert.deepEqual(parsed.relays, ['127.0.0.1:47610']);
    assert.deepEqual(parsed.tcpRelays, ['127.0.0.1:4443']);

    // Malformed query with secret invite must redact query parameters in thrown error!
    const secretToken = 'SUPER_SECRET_PAIRING_TOKEN_VALUE_1234567890';
    assert.throws(
      () => parseAddress(`mesh://${derived1.nodeId}?invite=${secretToken}&relay=not_an_ip`),
      (err) => {
        assert.ok(!String(err.message).includes(secretToken), `leaked token in ${err.message}`);
        assert.ok(String(err.message).includes('?<redacted>'));
        return true;
      },
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('end-to-end relayed MeshClient tunnel streams 1 MiB over PORT_WEB and PORT_NORMFS', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mesh-napi-e2e-'));
  const relay = await startLocalRelay('127.0.0.1:0');
  let station = null;
  let cockpit = null;
  try {
    station = await MeshClient.start({
      stateDir: path.join(tmpDir, 'station-mesh'),
      seedDir: path.join(tmpDir, 'station-seed'),
      name: 'rover-beta',
      listen: '127.0.0.1:0',
      relays: [relay.listenAddr],
      autoUpgradeDirect: false,
    });
    await station.startEchoListener(1); // PORT_NORMFS
    await station.startEchoListener(2); // PORT_WEB

    const invite = await station.createInvite({
      ttlSecs: 120,
      singleUse: true,
      includeRelays: true,
    });
    assert.equal(invite.hasInvite, true);
    assert.ok(!invite.cleanUri.includes('invite='));

    // Strip LAN direct hint from query so traffic strictly traverses the UDP relay.
    const queryNoDirect = invite.uri
      .split('?')[1]
      .split('&')
      .filter((kv) => !kv.startsWith('direct='))
      .join('&');
    const relayOnlyUri = `mesh://${station.nodeId}@${relay.listenAddr}?${queryNoDirect}`;

    cockpit = await MeshClient.start({
      stateDir: path.join(tmpDir, 'cockpit-mesh'),
      name: 'cockpit-ui',
      listen: '127.0.0.1:0',
      autoUpgradeDirect: false,
    });

    const tunnel = await cockpit.openStationTunnel(relayOnlyUri, {
      openNormfs: true,
      waitConnected: true,
      connectTimeoutMs: 10_000,
    });
    assert.equal(tunnel.nodeId, station.nodeId);
    assert.equal(tunnel.label, `rover-beta#${station.info.shortPrefix}`);
    assert.ok(!tunnel.cleanUri.includes('invite='));
    assert.ok(tunnel.wsUrl.startsWith('ws://127.0.0.1:'));
    assert.ok(tunnel.wsUrl.endsWith('/api'));
    assert.ok(tunnel.normfsListenAddr !== null);

    // Idempotent second call reuses the same loopback listener.
    const tunnelAgain = await cockpit.openStationTunnel(tunnel.cleanUri, { openNormfs: true });
    assert.equal(tunnelAgain.webListenAddr, tunnel.webListenAddr);
    assert.equal(tunnelAgain.tunnelId, tunnel.tunnelId);

    const statuses = await cockpit.peerStatuses();
    assert.equal(statuses.length, 1);
    assert.equal(statuses[0].connected, true);
    assert.ok(statuses[0].transport.startsWith('relay-udp:'), `got ${statuses[0].transport}`);

    // Stream 1 MiB over PORT_WEB loopback proxy and 256 KiB over PORT_NORMFS concurrently!
    const payloadWeb = crypto.randomBytes(1024 * 1024);
    const payloadNormfs = crypto.randomBytes(256 * 1024);
    const [echoWeb, echoNormfs] = await Promise.all([
      sendAndReceiveExact(tunnel.webListenAddr, payloadWeb),
      sendAndReceiveExact(tunnel.normfsListenAddr, payloadNormfs),
    ]);

    assert.equal(echoWeb.length, payloadWeb.length);
    assert.ok(echoWeb.equals(payloadWeb));
    assert.equal(echoNormfs.length, payloadNormfs.length);
    assert.ok(echoNormfs.equals(payloadNormfs));

    const closed = await cockpit.closeTunnel(station.nodeId);
    assert.equal(closed.closed, true);
  } finally {
    if (cockpit) await cockpit.close();
    if (station) await station.close();
    await relay.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
