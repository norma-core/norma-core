"""Live tests against a local Station. No public relay or hardware is needed."""

import asyncio
import importlib.util
import logging
import os
import re
import socket
import tempfile
import unittest
from pathlib import Path

from target.gen_python.protobuf.normfs.normfs_connections import EventReader, Kind, Service, Transport

from .client import Client, new_station_client
from .kinematics import MODELS_QUEUE, read_models

STATION = os.getenv("STATION_PY_BINARY")
HAS_MESH = importlib.util.find_spec("ncmesh") is not None
LOG = logging.getLogger(__name__)


class Addresses(unittest.IsolatedAsyncioTestCase):
    async def test_invalid_urls_do_not_start_connection_retries(self):
        with self.assertRaises(ValueError):
            Client("https://example.org", LOG)
        if HAS_MESH:
            with self.assertRaises(ValueError):
                Client("ncmesh://" + "B" * 64 + "?relay=example.org:443", LOG)
        else:
            with self.assertRaisesRegex(ImportError, "ncmesh"):
                Client("ncmesh://" + "B" * 64, LOG)


@unittest.skipUnless(STATION, "set STATION_PY_BINARY to the Station executable")
class Connections(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        (self.root / "station.yaml").write_text("drivers: { system-info: false }\ninference: []\n")

    async def start(self, *options):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.tcp = "127.0.0.1:" + str(sock.getsockname()[1])
        process = await asyncio.create_subprocess_exec(
            str(Path(STATION).resolve()), "--config", "station.yaml",
            "--normfs-base-folder", "data", "--normfs-persistence-mode", "memory-only",
            "--tcp", self.tcp, "--mesh-listen", "127.0.0.1:0", *options,
            cwd=self.root, env={**os.environ, "RUST_LOG": "info"},
            stderr=asyncio.subprocess.PIPE,
        )
        self.addAsyncCleanup(self.stop, process)
        while line := await asyncio.wait_for(process.stderr.readline(), 10):
            if match := re.search(rb"Open mesh UDP relay listening on (\S+)", line):
                self.relay = match[1].decode()
            if match := re.search(rb"NormFS mesh node \S+ listening on (\S+)", line):
                self.direct = match[1].decode()
            if match := re.search(rb"Station Mesh address (ncmesh://\S+)", line):
                self.address = match[1].decode()
                return process
        self.fail("Station stopped before publishing a Mesh address")

    async def stop(self, process):
        if process.returncode is None:
            process.terminate()
            try:
                await asyncio.wait_for(process.communicate(), 10)
            except TimeoutError:
                process.kill()
                await process.wait()
                raise

    async def round_trip(self, sender, reader):
        data = [os.urandom(32768), b"second"]
        ids = await sender.enqueue_pack("test/python", data)
        read = reader.read_from_offset("test/python", ids[0], 2, 1, 4)
        for expected in data:
            entry = await asyncio.wait_for(read.data.get(), 5)
            self.assertIsNotNone(entry, str(read.err))
            self.assertEqual(bytes(entry.Data), expected)
        self.assertIsNone(await asyncio.wait_for(read.data.get(), 5))
        self.assertIsNone(read.err)

    async def connection_tail(self, client, count):
        queue = "normfs/connections"
        read = client.read_from_tail(queue, b"\0", 1, 1, 2)
        entry = await asyncio.wait_for(read.data.get(), 5)
        self.assertIsNotNone(entry, str(read.err))
        event = EventReader(entry.Data)
        self.assertEqual(event.get_active_count(), count)
        start = bytes(event.get_startup_id())
        read = client.read_from_offset(queue, start, 1, 1, 2)
        first = await asyncio.wait_for(read.data.get(), 5)
        self.assertIsNotNone(first, str(read.err))
        self.assertEqual(bytes(first.ID.ID), start)
        self.assertEqual(EventReader(first.Data).get_kind(), Kind.CK_STARTED)
        return event

    async def test_memory_only_restart_republishes_the_model_catalogue(self):
        process = await self.start()
        async with await new_station_client(self.tcp, LOG) as tcp:
            original = set(await read_models(tcp, idle=5))
            self.assertTrue(original)
        await self.stop(process)

        await self.start()
        async with await new_station_client(self.tcp, LOG) as tcp:
            tail = tcp.read_from_tail(MODELS_QUEUE, b"\0", 1, 1, 2)
            entry = await asyncio.wait_for(tail.data.get(), 5)
            self.assertIsNotNone(entry, str(tail.err))
            self.assertGreaterEqual(int.from_bytes(entry.ID.ID, "little"), len(original))
            self.assertEqual(set(await read_models(tcp, idle=5)), original)
            from target.gen_python.protobuf.station.kinematics import Model, ModelEvent, ModelEventType

            # Replay changes in queue order after the missing prefix.
            removed = sorted(original)[0]
            await tcp.enqueue_pack(MODELS_QUEUE, [
                ModelEvent(type=ModelEventType.MET_ADD, model=Model(id="added")).encode(),
                ModelEvent(type=ModelEventType.MET_REMOVE, model=Model(id=removed)).encode(),
            ])
            expected = (original - {removed}) | {"added"}
            self.assertEqual(set(await read_models(tcp, idle=5)), expected)
        if HAS_MESH:
            async with await new_station_client(self.address, LOG, direct_addrs=[self.direct]) as direct:
                self.assertEqual(set(await read_models(direct, idle=5)), expected)

    async def test_tcp(self):
        await self.start()
        async with await new_station_client(self.tcp, LOG) as tcp:
            self.assertIsNone(tcp.local_mesh_id)
            self.assertIsNone(await tcp.mesh_status())
            self.assertEqual("ncmesh://" + tcp.mesh_peer_id, self.address)
            await self.round_trip(tcp, tcp)
            event = await self.connection_tail(tcp, 1)
            self.assertEqual(event.get_kind(), Kind.CK_CONNECTED)
            self.assertEqual(event.get_service(), Service.CS_NORMFS)
            self.assertEqual(event.get_path().get_transport(), Transport.CT_TCP)

    @unittest.skipUnless(HAS_MESH, "install the ncmesh Python package")
    async def test_direct_and_tcp_share_queues(self):
        await self.start()
        async with await new_station_client(self.tcp, LOG) as tcp:
            async with await new_station_client(self.address, LOG, direct_addrs=[self.direct]) as direct:
                self.assertEqual(direct.mesh_peer_id, tcp.mesh_peer_id)
                self.assertIsNotNone(direct.local_mesh_id)
                status = await direct.mesh_status()
                self.assertEqual(status.transport, "direct")
                self.assertEqual(status.mesh_id, direct.mesh_peer_id)
                await self.round_trip(direct, tcp)
                await self.round_trip(tcp, direct)
                # The TCP socket, Mesh session and its queue stream count separately.
                for client in (tcp, direct):
                    event = await self.connection_tail(client, 3)
                    self.assertEqual(event.get_path().get_transport(), Transport.CT_DIRECT_UDP)

    @unittest.skipUnless(HAS_MESH, "install the ncmesh Python package")
    async def test_relay_only_and_reusable_identity(self):
        from ncmesh import MeshClient

        state = self.root / "client"
        async with await MeshClient.start(state) as identity:
            allowed = identity.mesh_id
        await self.start("--mesh-allow-peer=" + allowed, "--mesh-self-relay", "127.0.0.1:0")
        async with await MeshClient.start(state, relays=[self.relay], relay_only=True) as mesh:
            for _ in range(2):
                async with await new_station_client(self.address, LOG, mesh=mesh) as client:
                    self.assertEqual(client.local_mesh_id, allowed)
                    self.assertEqual(client.mesh_peer_id, self.address.removeprefix("ncmesh://"))
                    status = await client.mesh_status()
                    self.assertEqual(status.transport, "relay-udp")
                    self.assertEqual(status.endpoint, self.relay)
                    event = await self.connection_tail(client, 2)
                    self.assertEqual(event.get_path().get_transport(), Transport.CT_RELAY_UDP)
                    await self.round_trip(client, client)
