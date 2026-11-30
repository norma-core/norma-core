# Contributing

Open pull requests against the `dev` branch, not `main`.

If you work from a fork, sync your `dev` with `norma-core/norma-core`'s `dev` before you start.

## Setup

What you need depends on what you change:

- **Station and its drivers (Rust):** Rust (CI builds with 1.99), a C compiler,
  Protocol Buffers' `protoc` on `PATH`, and NASM on x86_64 and macOS.
- **Web UI and desktop app:** Node 22 and npm.
- **Go:** Go 1.25, Python 3 for `make protobuf`, and `make deps` once to install
  staticcheck.
- **Python examples:** [uv](https://docs.astral.sh/uv/).

Station embeds the Web UI, so build the Web UI before the binary. From
`software/station/bin/station`, `make build` does both.

## Before opening a pull request

Run the checks for the areas you touched:

```bash
# Rust, from the repository root. Two crates need a libcamera build, which CI leaves out.
cargo test --workspace --exclude ov5647 --exclude libcamera-sys-static
# On macOS, also leave out the Linux-only hardware crates:
#   --exclude i2c-async --exclude ina226 --exclude arduino-nicla-sense-env --exclude hikmicro-thermal

# Go, from the repository root. `make protobuf` generates code that the root module imports.
make protobuf && make checks && make tests

# Web UI
cd software/station/clients/station-viewer && npm ci && npm run lint && npm run type-check && npm test && npm run build

# An example that has tests
cd software/station/examples/elrobot-ik-api && uv sync && uv run pytest
```

`make` at the repository root lists the Go and protobuf targets.
