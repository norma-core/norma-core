# Station Go Client Library

Go client library for connecting to and interacting with Station servers.

> **Note:** This is the **Go** client library. The Python client lives in [`station_py`](../station_py/).

## Overview

The `station` package provides a convenient client interface for connecting to Station servers, reading from queues, and sending commands to robots.

## Installation

```go
import "norma_core/software/station/shared/station"
```

## Quick Start

### Creating a Client

Use `NewStationClient` to connect to a Station server:

```go
client, err := station.NewStationClient("192.168.1.100")
if err != nil {
    return fmt.Errorf("failed to create station client: %w", err)
}
defer client.Close()
```

Pass a TCP host with an optional port (default 8888) or the permanent
`ncmesh://` invite from **Connections → Invite** in Station Viewer.
Treat the invite as private. `NewStationClient` creates a fresh Mesh identity
for each call, so each call needs the invite. It discovers Station through
`mesh.normacore.dev:443` over UDP or TCP and can switch to direct UDP.
The configured relay can suggest verified public volunteer relays. A volunteer
can see the connecting IP and traffic timing. When you supply an endpoint,
you control discovery with `EnableCommunityRelays`.

For a Station with a peer allow list, pass a persistent
`*ncmesh.Endpoint` from `github.com/norma-core/ncmesh/src/shared/meshgo` to
`station.NewMeshClient(ctx, endpoint, address)`. Configure relays on the
endpoint and allow its Mesh ID on Station. Closing the queue client leaves
that endpoint open. Supply the permanent invite once, then use
`client.MeshPeerID().Address()` to reconnect with the same endpoint state.
For a direct-only connection with a temporary identity, use
`station.NewMeshClient(ctx, nil, invite, "192.168.1.100:47621")`.

Set `STATION_GO_BINARY` to a built Station executable to run the local TCP,
direct Mesh, relay and Viewer integration tests with
`go test ./software/station/shared/station`.

## Usage Examples

### Example: Reading from a Queue

See [dataset-generator](../../bin/dataset-generator/dataset-generator.go) for a complete example:

```go
// Connect to station
client, err := station.NewStationClient(robotAddress)
if err != nil {
    return fmt.Errorf("failed to create station client: %w", err)
}

// Read queue entries
frames, errChan := internal.StreamFrames(client, queueName, bounds)

for frame := range frames {
    // Process each frame
    processFrame(frame)
}

// Check for errors
if err := <-errChan; err != nil {
    return fmt.Errorf("failed to read range: %w", err)
}
```

### Example: Sending Commands

```go
import commandspb "norma_core/target/generated-sources/protobuf/station/commands"

// Create commands
commands := []*commandspb.DriverCommand{
    // ... your commands
}

// Send to robot
err := station.SendCommands(client, commands)
if err != nil {
    return fmt.Errorf("failed to send commands: %w", err)
}
```

## Complete Example

See the [dataset-generator](../../bin/dataset-generator) tool for a full working example that:
- Connects to a station
- Reads from the inference queue
- Processes frames and generates datasets
