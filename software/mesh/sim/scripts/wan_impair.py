#!/usr/bin/env python3
"""User-space L4 WAN latency/jitter/packet-loss emulator fallback.

Used automatically inside relay containers ONLY when rootless user namespaces
cannot autoload the host kernel's `sch_netem` (`tc qdisc ... netem`) module.
"""

import argparse
import asyncio
import random
import sys
from typing import Dict, Tuple


def compute_delay_s(delay_ms: float, jitter_ms: float) -> float:
    if delay_ms <= 0.0 and jitter_ms <= 0.0:
        return 0.0
    d = delay_ms + (random.uniform(-jitter_ms, jitter_ms) if jitter_ms > 0.0 else 0.0)
    return max(0.0, d / 1000.0)


class BackUdpProtocol(asyncio.DatagramProtocol):
    def __init__(
        self,
        front_transport: asyncio.DatagramTransport,
        client_addr: Tuple[str, int],
        delay_ms: float,
        jitter_ms: float,
        loss_pct: float,
    ) -> None:
        self.front_transport = front_transport
        self.client_addr = client_addr
        self.delay_ms = delay_ms
        self.jitter_ms = jitter_ms
        self.loss_pct = loss_pct

    def datagram_received(self, data: bytes, addr: Tuple[str, int]) -> None:
        if self.loss_pct > 0.0 and (random.random() * 100.0) < self.loss_pct:
            return
        wait_s = compute_delay_s(self.delay_ms, self.jitter_ms)
        payload = bytes(data)
        if wait_s <= 0.0:
            self.front_transport.sendto(payload, self.client_addr)
        else:
            loop = asyncio.get_running_loop()
            loop.call_later(wait_s, self.front_transport.sendto, payload, self.client_addr)


class FrontUdpProtocol(asyncio.DatagramProtocol):
    def __init__(
        self,
        target_addr: Tuple[str, int],
        delay_ms: float,
        jitter_ms: float,
        loss_pct: float,
    ) -> None:
        self.target_addr = target_addr
        self.delay_ms = delay_ms
        self.jitter_ms = jitter_ms
        self.loss_pct = loss_pct
        self.transport: asyncio.DatagramTransport | None = None
        self.clients: Dict[Tuple[str, int], asyncio.DatagramTransport] = {}
        self.pending: Dict[Tuple[str, int], list[bytes]] = {}

    def connection_made(self, transport: asyncio.BaseTransport) -> None:
        self.transport = transport  # type: ignore[assignment]

    async def _ensure_backend(self, client_addr: Tuple[str, int]) -> None:
        assert self.transport is not None
        loop = asyncio.get_running_loop()
        back_transport, _ = await loop.create_datagram_endpoint(
            lambda: BackUdpProtocol(
                self.transport,  # type: ignore[arg-type]
                client_addr,
                self.delay_ms,
                self.jitter_ms,
                self.loss_pct,
            ),
            local_addr=("127.0.0.1", 0),
        )
        self.clients[client_addr] = back_transport
        queued = self.pending.pop(client_addr, [])
        for pkt in queued:
            self._schedule_to_backend(back_transport, pkt)

    def _schedule_to_backend(
        self, back_transport: asyncio.DatagramTransport, payload: bytes
    ) -> None:
        if self.loss_pct > 0.0 and (random.random() * 100.0) < self.loss_pct:
            return
        wait_s = compute_delay_s(self.delay_ms, self.jitter_ms)
        if wait_s <= 0.0:
            back_transport.sendto(payload, self.target_addr)
        else:
            loop = asyncio.get_running_loop()
            loop.call_later(wait_s, back_transport.sendto, payload, self.target_addr)

    def datagram_received(self, data: bytes, addr: Tuple[str, int]) -> None:
        payload = bytes(data)
        back = self.clients.get(addr)
        if back is not None:
            self._schedule_to_backend(back, payload)
            return
        if addr in self.pending:
            self.pending[addr].append(payload)
            return
        self.pending[addr] = [payload]
        asyncio.create_task(self._ensure_backend(addr))


async def pump_tcp(
    reader: asyncio.StreamReader,
    writer: asyncio.StreamWriter,
    delay_ms: float,
    jitter_ms: float,
) -> None:
    try:
        while True:
            chunk = await reader.read(16384)
            if not chunk:
                break
            wait_s = compute_delay_s(delay_ms, jitter_ms)
            if wait_s > 0.0:
                await asyncio.sleep(wait_s)
            writer.write(chunk)
            await writer.drain()
    except Exception:
        pass
    finally:
        try:
            writer.close()
        except Exception:
            pass


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--udp-listen", required=True)
    ap.add_argument("--udp-target", required=True)
    ap.add_argument("--tcp-listen", default="")
    ap.add_argument("--tcp-target", default="")
    ap.add_argument("--delay-ms", type=float, default=0.0)
    ap.add_argument("--jitter-ms", type=float, default=0.0)
    ap.add_argument("--loss-pct", type=float, default=0.0)
    args = ap.parse_args()

    uh, up = args.udp_listen.rsplit(":", 1)
    th, tp = args.udp_target.rsplit(":", 1)
    loop = asyncio.get_running_loop()
    await loop.create_datagram_endpoint(
        lambda: FrontUdpProtocol(
            (th, int(tp)), args.delay_ms, args.jitter_ms, args.loss_pct
        ),
        local_addr=(uh, int(up)),
    )

    if args.tcp_listen and args.tcp_target:
        lch, lcp = args.tcp_listen.rsplit(":", 1)
        tch, tcp = args.tcp_target.rsplit(":", 1)

        async def handle_client(
            c_reader: asyncio.StreamReader, c_writer: asyncio.StreamWriter
        ) -> None:
            try:
                b_reader, b_writer = await asyncio.open_connection(tch, int(tcp))
            except Exception:
                c_writer.close()
                return
            await asyncio.gather(
                pump_tcp(c_reader, b_writer, args.delay_ms, args.jitter_ms),
                pump_tcp(b_reader, c_writer, args.delay_ms, args.jitter_ms),
            )

        await asyncio.start_server(handle_client, lch, int(lcp))

    print(
        f"[wan_impair] active udp={args.udp_listen}->{args.udp_target} "
        f"delay={args.delay_ms}ms jitter={args.jitter_ms}ms loss={args.loss_pct}%",
        flush=True,
    )
    await asyncio.Event().wait()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        sys.exit(0)
