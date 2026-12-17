#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"

if [[ "$(uname -s)" == "Linux" ]]; then
    cd "${REPO_ROOT}"
    cargo build --release -p mesh-node -p mesh-relay
    MESH_NETLAB=1 cargo test --release -p mesh-netlab "$@"
else
    IMAGE_TAG="mesh-netlab:latest"
    docker build -t "${IMAGE_TAG}" "${SCRIPT_DIR}"
    docker run --rm --privileged \
        -v "${REPO_ROOT}:/work" \
        -v mesh-netlab-cargo:/usr/local/cargo/registry \
        -e CARGO_TARGET_DIR=/work/target/netlab-linux \
        -e MESH_NETLAB=1 \
        -e "MESH_NETLAB_GRID=${MESH_NETLAB_GRID:-}" \
        -e "RUST_LOG=${RUST_LOG:-}" \
        -e "RUST_BACKTRACE=${RUST_BACKTRACE:-}" \
        "${IMAGE_TAG}" \
        bash -c 'cargo build --release -p mesh-node -p mesh-relay && cargo test --release -p mesh-netlab "$@"' -- "$@"
fi
