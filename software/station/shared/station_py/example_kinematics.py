"""
Example: Kinematics through Station

Lists the built-in models, solves for a position of the lamp's head, then asks for
the pose at the joints it got.
Station needs no extra flag for this; start it with --tcp.
"""

import asyncio
import logging
import sys
from pathlib import Path

# Add paths for imports
sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent.parent.parent))

from station_py import new_kinematics, new_station_client, read_models

from target.gen_python.protobuf.station import kinematics

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(message)s")
logger = logging.getLogger(__name__)


async def main():
    client = await new_station_client("localhost", logger)

    models = await read_models(client)
    for model_id, model in models.items():
        joints = ", ".join(joint.get_name() for joint in model.get_joints())
        logger.info(f"{model_id}: {model.get_base_link()} -> {model.get_tip_link()} ({joints})")

    ik = await new_kinematics(client)
    result = await ik.solve("nc-lamp", [0.29909, 0.0, 0.23013])
    if result.get_status() == kinematics.Status.S_CONVERGED:
        logger.info(f"joints: {[round(value, 4) for value in result.get_joints()]}")
        pose = await ik.forward("nc-lamp", result.get_joints())
        if pose.get_status() == kinematics.Status.S_POSE:
            logger.info(f"position: {[round(value, 5) for value in pose.get_position_m()]}")
            logger.info(f"quaternion: {[round(value, 5) for value in pose.get_quaternion_xyzw()]}")
    else:
        logger.info(f"{result.get_status().name} {result.get_error()}")
    ik.close()


if __name__ == "__main__":
    asyncio.run(main())
