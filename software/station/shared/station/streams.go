package station

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"
	"time"

	normfs "github.com/norma-core/normfs/normfs_go"

	commandspb "norma_core/target/generated-sources/protobuf/station/commands"
)

type StationClient interface {
	normfs.Client
}

// StreamEntry is re-exported from stream package
type StreamEntry = normfs.StreamEntry

type Connection interface {
	StationClient
	io.Closer
}

func NewStationClient(server string) (Connection, error) {
	if strings.HasPrefix(server, "ncmesh://") {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		return NewMeshClient(ctx, nil, server)
	}
	if strings.Contains(server, "://") {
		return nil, fmt.Errorf("expected a TCP host or ncmesh:// address")
	}
	streamsfsAddr := server
	if !strings.Contains(server, ":") {
		streamsfsAddr = fmt.Sprintf("%s:%d", server, 8888)
	}
	streamsfsLogger := slog.New(slog.NewTextHandler(os.Stderr, nil))

	client, err := normfs.NewClient(streamsfsAddr, streamsfsLogger)
	if err != nil {
		return nil, err
	}
	conn, ok := client.(Connection)
	if !ok {
		return nil, fmt.Errorf("NormFS client cannot be closed")
	}
	return conn, nil
}

func SendCommands(client normfs.Client, commands []*commandspb.DriverCommand) error {
	var bytes = make([][]byte, 0, len(commands))
	for _, cmd := range commands {
		bytes = append(bytes, cmd.Marshal())
	}
	_, err := client.EnqueuePack("commands", bytes)
	return err
}
