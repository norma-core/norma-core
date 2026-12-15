package station

import (
	"bufio"
	"context"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	ncmesh "github.com/norma-core/ncmesh/src/shared/meshgo"
)

func TestMeshAddressRejectsHints(t *testing.T) {
	for _, suffix := range []string{"?relay=localhost:1234", "/api", "#secret"} {
		if _, err := NewStationClient("ncmesh://" + strings.Repeat("B", 64) + suffix); err == nil {
			t.Fatalf("accepted suffix %q", suffix)
		}
	}
}

func launchStation(t *testing.T, mesh bool) (tcp, web, address, udp, relay string) {
	t.Helper()
	bin := os.Getenv("STATION_GO_BINARY")
	if bin == "" {
		t.Skip("set STATION_GO_BINARY to a built Station binary")
	}
	bin, err := filepath.Abs(bin)
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "station.yaml"), []byte("drivers: { system-info: false }\ninference: []\nmesh: { listen: \"127.0.0.1:0\" }\n"), 0600); err != nil {
		t.Fatal(err)
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	tcp = listener.Addr().String()
	listener.Close()
	args := []string{"--config", "station.yaml", "--normfs-base-folder", "data", "--normfs-persistence-mode", "memory-only", "--tcp", tcp, "--web", "127.0.0.1:0"}
	if mesh {
		args = append(args, "--mesh-self-relay", "127.0.0.1:0")
	} else {
		args = append(args, "--no-mesh")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 40*time.Second)
	t.Cleanup(cancel)
	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "RUST_LOG=info")
	logs, err := cmd.StderrPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { cancel(); cmd.Wait() })
	patterns := map[*regexp.Regexp]*string{
		regexp.MustCompile(`Open mesh UDP relay listening on (\S+)`):  &relay,
		regexp.MustCompile(`NormFS mesh node \S+ listening on (\S+)`): &udp,
		regexp.MustCompile(`Station Mesh address (ncmesh://\S+)`):     &address,
		regexp.MustCompile(`WebSocket server listening on (\S+)`):     &web,
	}
	scanner := bufio.NewScanner(logs)
	for scanner.Scan() {
		for re, target := range patterns {
			if m := re.FindStringSubmatch(scanner.Text()); m != nil {
				*target = m[1]
			}
		}
		if web != "" && (!mesh || (address != "" && udp != "" && relay != "")) {
			go io.Copy(io.Discard, logs)
			return
		}
	}
	t.Fatalf("Station stopped before startup: %v", scanner.Err())
	return
}

func checkViewerAddress(t *testing.T, web, address string) {
	t.Helper()
	response, err := (&http.Client{Timeout: 3 * time.Second}).Get("http://" + web + "/api/mesh-address")
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	status := http.StatusOK
	if address == "" {
		status = http.StatusNoContent
	}
	body, err := io.ReadAll(response.Body)
	if err != nil || response.StatusCode != status || string(body) != address || response.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("Viewer returned %s %q: %v", response.Status, body, err)
	}
}

func TestViewerHidesDisabledMesh(t *testing.T) {
	_, web, _, _, _ := launchStation(t, false)
	checkViewerAddress(t, web, "")
}

func TestMeshAndTCPShareStationQueues(t *testing.T) {
	tcp, web, address, udp, relay := launchStation(t, true)
	checkViewerAddress(t, web, address)
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	reader, err := NewStationClient(tcp)
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	endpoint, err := ncmesh.Open(ncmesh.Config{StateDir: t.TempDir(), Listen: "127.0.0.1:0", Relays: []string{relay}, RelayOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	defer endpoint.Close()
	// Close and redial the borrowed endpoint to catch accidental ownership transfer.
	for _, mode := range []string{"direct", "relay", "reuse"} {
		var peer *ncmesh.Endpoint
		var hints []string
		if mode == "direct" {
			hints = []string{udp}
		} else {
			peer = endpoint
		}
		writer, err := NewMeshClient(ctx, peer, address, hints...)
		if err != nil {
			t.Fatal(mode, err)
		}
		if writer.MeshPeerID().Address() != address {
			t.Fatal("unexpected Mesh ID")
		}
		id, err := writer.Enqueue("test", []byte(mode))
		if err != nil {
			t.Fatal(err)
		}
		if err := writer.Close(); err != nil {
			t.Fatal(err)
		}
		result := reader.ReadFromOffset("test", id, 1, 1, 1)
		var payload string
		for entry := range result.Data {
			payload += string(entry.Data)
		}
		if result.Err != nil || payload != mode {
			t.Fatalf("%s read %q: %v", mode, payload, result.Err)
		}
	}
}
