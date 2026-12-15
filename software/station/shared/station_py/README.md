# Station Python client

Run Python 3.10 or later from the repository root so the generated Gremlin
readers are importable. TCP works with the standard library. For Mesh,
install the pinned [ncmesh Python package](https://github.com/norma-core/ncmesh/tree/main/src/bindings/python)
in a virtual environment. Building it requires Git, Rust 1.99 or later, a
C11 compiler and CMake.

```sh
python3 -m pip install -r software/station/shared/station_py/requirements-mesh.txt
```

Use the same queue methods with a TCP address or the bare `ncmesh://`
address printed by Station. Set `STATION_ADDRESS` to that value before
running this example.

```python
import asyncio
import logging
import os

from software.station.shared.station_py import new_station_client


async def main():
    address = os.environ["STATION_ADDRESS"]
    async with await new_station_client(address, logging.getLogger("station")) as client:
        print(client.mesh_peer_id)
        if route := await client.mesh_status():
            print(route.transport)
        await client.enqueue("example/messages", b"hello")


asyncio.run(main())
```

The default TCP port is 8888. Mesh uses virtual port 1 for framed NormFS
and verifies the Mesh ID returned by Station at setup. A bare address uses
a temporary client identity and discovers Station via `mesh.normacore.dev:443`
over UDP or TCP. Both peers can upgrade to direct UDP. For direct-only
access without relay discovery, pass `direct_addrs=["192.0.2.1:47621"]`
to `new_station_client`.

Call `await client.mesh_status()` again to observe a route change. A Mesh
connection reports `direct`, `relay-udp` or `relay-tcp` in `transport` and
the next hop in `endpoint`. TCP and disconnected clients return `None`.

## Keep an identity or choose relays

For a restricted Station, start a persistent client first and use its
`mesh_id` as Station's `--mesh-allow-peer` value. Protect the client state
directory. Omitting Station's allow list gives every authenticated peer
read and write access to all queues.

```python
from ncmesh import MeshClient

async def connect(address, logger):
    relay = "mesh.normacore.dev:443"
    async with await MeshClient.start(
        "./python-client-state", relays=[relay], tcp_relays=[relay],
    ) as mesh:
        print(mesh.mesh_id)
        async with await new_station_client(address, logger, mesh=mesh) as station:
            await station.enqueue("example/messages", b"hello")
```

A supplied client can serve multiple Stations. Closing one Station connection
leaves the shared Mesh client running. Use the async context managers or
`await client.aclose()` to stop reconnects. A connection loss fails pending
requests. The client never resends commands from a previous connection.

## Live tests

Build Station and run the tests from the repository root. They use local
sockets, temporary state and a loopback relay. Without the optional package,
the TCP and missing-dependency tests still run.

```sh
cargo build --locked -p station
STATION_PY_BINARY=target/debug/station python3 -m unittest -v software.station.shared.station_py.test_connections
```
