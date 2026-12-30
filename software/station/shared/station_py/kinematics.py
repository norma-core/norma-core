"""Inverse and forward kinematics through Station's queues.

Station answers `STC_KINEMATICS_COMMAND` commands with one entry in `kinematics/results`
and keeps its catalogue of models as add and remove events in `kinematics/models`.
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Dict, Optional, Sequence

from .client import Client, QueueRead, StreamEntry, send_commands
from .errors import ErrEntryNotFound, ErrQueueNotFound

try:
    from target.gen_python.protobuf.station import commands, drivers, kinematics
except ImportError:
    commands = drivers = kinematics = None

RESULTS_QUEUE = "kinematics/results"
MODELS_QUEUE = "kinematics/models"


class KinematicsTimeout(Exception):
    """No result arrived for a command in time."""


def _require_protobufs():
    if kinematics is None:
        raise ImportError("kinematics module not available - generate protobufs first")


async def read_models(client: Client, idle: float = 1.0) -> Dict[str, "kinematics.ModelReader"]:
    """
    Read the current catalogue of models, keyed by model ID.

    Args:
        client: StationClient instance
        idle: Maximum seconds to wait between entries while replaying through the current tail
    """
    _require_protobufs()

    async def take(read: QueueRead) -> Optional[StreamEntry]:
        entry = await asyncio.wait_for(read.data.get(), idle)
        if entry is None and read.err:
            raise read.err
        return entry

    def read_at(start: int, count: int) -> QueueRead:
        offset = start.to_bytes(max(1, (start.bit_length() + 7) // 8), "little")
        return client.read_from_offset(MODELS_QUEUE, offset, limit=count, step=1, buf_size=64)

    # Bound the replay to the current tail so each call finishes its read.
    models = {}
    try:
        tail_read = client.read_from_tail(MODELS_QUEUE, b"\x00", limit=1, step=1, buf_size=2)
        tail = await take(tail_read)
        if tail is None:
            return models
        last = int.from_bytes(tail.ID.ID, "little")

        async def replay(start: int):
            if start == last:
                return tail_read, tail
            stream = read_at(start, last - start + 1)
            return stream, await take(stream)

        try:
            stream, entry = await replay(0)
        except (ErrEntryNotFound, ErrQueueNotFound):
            # A volatile run can start above zero. Cloud-only without a
            # bucket reports a missing queue for the lost prefix, even
            # though this call already read the current catalogue's tail.
            low, high = 1, last
            while low < high:
                mid = (low + high) // 2
                try:
                    await take(read_at(mid, 1))
                    high = mid
                except (ErrEntryNotFound, ErrQueueNotFound):
                    low = mid + 1
            stream, entry = await replay(low)
    except asyncio.TimeoutError:
        return models

    while entry is not None:
        event = kinematics.ModelEventReader(entry.Data)
        model = event.get_model()
        if event.get_type() == kinematics.ModelEventType.MET_ADD:
            models[model.get_id()] = model
        else:
            models.pop(model.get_id(), None)
        try:
            entry = await take(stream)
        except asyncio.TimeoutError:
            break
    return models


class Kinematics:
    """Sends kinematics commands and matches each result to its command."""

    def __init__(self, client: Client):
        _require_protobufs()
        self.client = client
        self._waiting: Dict[bytes, asyncio.Future] = {}
        self._entries: asyncio.Queue = asyncio.Queue()
        self._reader: Optional[asyncio.Task] = None

    async def start(self, timeout: float = 10.0) -> None:
        """Follow the results queue and wait until results arrive from it."""
        self.client.follow(RESULTS_QUEUE, self._entries)
        self._reader = asyncio.create_task(self._read())
        # A result written before the follow is established is not delivered, so a
        # command sent too early would never be answered. An unknown model is rejected
        # at once, which makes it a cheap probe.
        deadline = asyncio.get_running_loop().time() + timeout
        while asyncio.get_running_loop().time() < deadline:
            try:
                await self.solve("", [0.0, 0.0, 0.0], timeout=0.25)
                return
            except KinematicsTimeout:
                continue
        raise KinematicsTimeout("no kinematics result arrived; is Station running IK?")

    def close(self) -> None:
        if self._reader is not None:
            self._reader.cancel()

    async def _read(self) -> None:
        while True:
            entry = await self._entries.get()
            result = kinematics.ResultReader(entry.Data)
            waiting = self._waiting.pop(bytes(result.get_command_id()), None)
            if waiting is not None and not waiting.done():
                waiting.set_result(result)

    async def solve(
        self,
        model_id: str,
        position_m: Sequence[float],
        *,
        quaternion_xyzw: Optional[Sequence[float]] = None,
        seed: Optional[Sequence[float]] = None,
        start: Optional[Sequence[float]] = None,
        avoid: Optional["kinematics.Avoid"] = None,
        tool_offset_m: Optional[Sequence[float]] = None,
        timeout: float = 10.0,
    ) -> "kinematics.ResultReader":
        """
        Solve for the model's tip link in its base frame.

        Args:
            model_id: A model ID from read_models()
            position_m: Target position, three metres
            quaternion_xyzw: Target orientation as a unit quaternion; None for position only
            seed: One value per joint in the model's order, radians or metres
            start: Current joint positions; the motion from here is then checked too
            avoid: kinematics.Avoid value; None for the model's default
            tool_offset_m: Target point in the tip link's frame instead of its origin
            timeout: Seconds to wait for the result

        Returns:
            The kinematics.ResultReader for this command. Check get_status():
            S_CONVERGED carries get_joints() and the pose they reach, get_position_m() and
            get_quaternion_xyzw(); S_REJECTED carries get_error().

        Raises:
            KinematicsTimeout: If no result arrived in time
        """
        return await self._ask(
            model_id,
            kinematics.Command(
                model_id=model_id,
                position_m=list(position_m),
                quaternion_xyzw=list(quaternion_xyzw or ()),
                seed=list(seed or ()),
                start=list(start or ()),
                avoid=kinematics.Avoid.A_DEFAULT if avoid is None else avoid,
                tool_offset_m=list(tool_offset_m or ()),
            ),
            timeout,
        )

    async def forward(
        self,
        model_id: str,
        joints: Sequence[float],
        *,
        tool_offset_m: Optional[Sequence[float]] = None,
        timeout: float = 10.0,
    ) -> "kinematics.ResultReader":
        """
        Get the pose of the model's tip link in its base frame at joint positions.

        Nothing is solved and no collision is checked. Each joint may lie up to 0.1
        (radians or metres) past its limit, as a servo reads there.

        Args:
            model_id: A model ID from read_models()
            joints: One value per joint in the model's order, radians or metres
            tool_offset_m: Point in the tip link's frame instead of its origin
            timeout: Seconds to wait for the result

        Returns:
            The kinematics.ResultReader for this command. Check get_status():
            S_POSE carries get_position_m(), three metres, and get_quaternion_xyzw(),
            a unit quaternion with w >= 0; S_REJECTED carries get_error().

        Raises:
            KinematicsTimeout: If no result arrived in time
        """
        return await self._ask(
            model_id,
            kinematics.Command(
                model_id=model_id,
                joints=list(joints),
                tool_offset_m=list(tool_offset_m or ()),
            ),
            timeout,
        )

    async def _ask(
        self, model_id: str, command: "kinematics.Command", timeout: float
    ) -> "kinematics.ResultReader":
        command_id = uuid.uuid4().bytes
        waiting = asyncio.get_running_loop().create_future()
        self._waiting[command_id] = waiting
        try:
            await send_commands(
                self.client,
                [
                    commands.DriverCommand(
                        command_id=command_id,
                        type=drivers.StationCommandType.STC_KINEMATICS_COMMAND,
                        body=command.encode(),
                    )
                ],
            )
            return await asyncio.wait_for(waiting, timeout)
        except asyncio.TimeoutError:
            raise KinematicsTimeout(f"no result for {model_id!r} within {timeout} s") from None
        finally:
            self._waiting.pop(command_id, None)


async def new_kinematics(client: Client) -> Kinematics:
    """Create a Kinematics helper that is ready to solve and to give poses."""
    helper = Kinematics(client)
    await helper.start()
    return helper
