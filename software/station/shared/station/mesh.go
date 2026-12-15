package station

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"sync"

	ncmesh "github.com/norma-core/ncmesh/src/shared/meshgo"
	normfs "github.com/norma-core/normfs/normfs_go"
)

const DefaultMeshRelay = "mesh.normacore.dev:443"

// NewMeshClient connects to a bare Station address. Supply an endpoint to
// reuse an allowlisted identity or choose a relay policy. A nil endpoint
// creates a private identity for the lifetime of this connection.
func NewMeshClient(ctx context.Context, endpoint *ncmesh.Endpoint, address string, direct ...string) (normfs.MeshClient, error) {
	if _, err := ncmesh.ParseAddress(address); err != nil {
		return nil, err
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if endpoint != nil {
		return normfs.NewMeshClient(ctx, endpoint, address, slog.Default(), direct...)
	}
	cache, err := os.UserCacheDir()
	if err != nil {
		return nil, err
	}
	root := filepath.Join(cache, "norma-core", "station")
	if err = os.MkdirAll(root, 0700); err != nil {
		return nil, err
	}
	dir, err := os.MkdirTemp(root, "mesh-")
	if err != nil {
		return nil, err
	}
	cfg := ncmesh.Config{StateDir: dir}
	if len(direct) == 0 {
		cfg.Relays = []string{DefaultMeshRelay}
		cfg.TCPRelays = []string{DefaultMeshRelay}
	}
	peer, err := ncmesh.Open(cfg)
	if err != nil {
		return nil, errors.Join(err, os.RemoveAll(dir))
	}
	client, err := normfs.NewMeshClient(ctx, peer, address, slog.Default(), direct...)
	if err != nil {
		return nil, errors.Join(err, peer.Close(), os.RemoveAll(dir))
	}
	return &ownedMeshClient{MeshClient: client, close: sync.OnceValue(func() error {
		return errors.Join(client.Close(), peer.Close(), os.RemoveAll(dir))
	})}, nil
}

type ownedMeshClient struct {
	normfs.MeshClient
	close func() error
}

func (c *ownedMeshClient) Close() error { return c.close() }
