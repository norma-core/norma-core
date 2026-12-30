package station

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"sync"

	ncmesh "github.com/norma-core/ncmesh/src/shared/meshgo"
	normfs "github.com/norma-core/normfs/normfs_go"
)

const DefaultMeshRelay = "mesh.normacore.dev:443"

// ncmesh accepts endpoint hints in a URI. Station takes routing options only
// from the caller. ncmesh verifies the contact keys when opening the stream.
var bareLink = regexp.MustCompile("^ncmesh://[A-Za-z0-9_-]+$")

func isPrivateLink(uri string) bool {
	return len(uri) == len("ncmesh://")+4196 && bareLink.MatchString(uri)
}

// NewMeshClient pairs using a permanent invite or reconnects by public ID on
// an already paired endpoint. A nil endpoint gets a new identity for this
// connection and requires the invite.
func NewMeshClient(ctx context.Context, endpoint *ncmesh.Endpoint, address string, direct ...string) (normfs.MeshClient, error) {
	if !isPrivateLink(address) {
		if _, err := ncmesh.ParseAddress(address); err != nil {
			return nil, errors.New("expected a Station Mesh ID or permanent invite without routing hints")
		}
		if endpoint == nil {
			return nil, errors.New("a new Mesh identity needs a permanent invite from Station Viewer")
		}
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
	cfg := ncmesh.Config{StateDir: dir, EnableCommunityRelays: true}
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
