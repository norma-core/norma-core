package station

import (
	"bufio"
	"context"
	"encoding/binary"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	ncmesh "github.com/norma-core/ncmesh/src/shared/meshgo"
	pb "github.com/norma-core/normfs/normfs_go/pb/normfs"
	"golang.org/x/net/websocket"
)

func TestMeshAddressRejectsHints(t *testing.T) {
	for _, n := range []int{64, 4196} {
		for _, suffix := range []string{"?relay=localhost:1234", "/api", "#secret", "@localhost:1234"} {
			if _, err := NewStationClient("ncmesh://" + strings.Repeat("B", n) + suffix); err == nil {
				t.Fatalf("accepted suffix %q", suffix)
			}
		}
	}
	if _, err := NewStationClient("ncmesh://" + strings.Repeat("B", 64)); err == nil || !strings.Contains(err.Error(), "invite") {
		t.Fatal("a temporary identity cannot reconnect by ID")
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
		regexp.MustCompile(`Station Mesh ID (ncmesh://\S+)`):          &address,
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

func stationInvite(t *testing.T, web string) string {
	t.Helper()
	ws, err := websocket.Dial("ws://"+web+"/api", "", "http://"+web)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.Close()
	if err := ws.SetDeadline(time.Now().Add(5 * time.Second)); err != nil {
		t.Fatal(err)
	}
	request := &pb.ClientRequest{Setup: &pb.SetupRequest{Version: 1, MeshShare: pb.MeshShare_MSH_INVITE}}
	if err := websocket.Message.Send(ws, request.Marshal()); err != nil {
		t.Fatal(err)
	}
	var body []byte
	if err := websocket.Message.Receive(ws, &body); err != nil {
		t.Fatal(err)
	}
	var response pb.ServerResponseReader
	if err := response.Unmarshal(body); err != nil {
		t.Fatal(err)
	}
	if response.GetSetup() == nil || !isPrivateLink(response.GetSetup().GetMeshInvite()) {
		t.Fatal("expected a private Station invite")
	}
	return response.GetSetup().GetMeshInvite()
}

func checkSetup(t *testing.T, tcp, address string) {
	t.Helper()
	conn, err := net.DialTimeout("tcp", tcp, 3*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if err := conn.SetDeadline(time.Now().Add(3 * time.Second)); err != nil {
		t.Fatal(err)
	}
	request := (&pb.ClientRequest{Setup: &pb.SetupRequest{Version: 1}}).Marshal()
	frame := binary.LittleEndian.AppendUint64(nil, uint64(len(request)))
	if _, err := conn.Write(append(frame, request...)); err != nil {
		t.Fatal(err)
	}
	var length uint64
	if err := binary.Read(conn, binary.LittleEndian, &length); err != nil {
		t.Fatal(err)
	}
	if length > 4096 {
		t.Fatalf("unexpected setup frame length %d", length)
	}
	body := make([]byte, length)
	if _, err := io.ReadFull(conn, body); err != nil {
		t.Fatal(err)
	}
	var response pb.ServerResponseReader
	if err := response.Unmarshal(body); err != nil {
		t.Fatal(err)
	}
	setup := response.GetSetup()
	if setup == nil || setup.GetVersion() != 1 || len(setup.GetMeshPeerId()) != len(ncmesh.ID{}) {
		t.Fatal("expected a version 1 setup with a Mesh ID")
	}
	want := pb.MeshStatus_MS_ENABLED
	if address == "" {
		want = pb.MeshStatus_MS_DISABLED
	} else if ncmesh.ID(setup.GetMeshPeerId()).Address() != address {
		t.Fatal("setup Mesh ID disagrees with Station's advertised address")
	}
	if setup.GetMeshInvite() != "" {
		t.Fatal("unexpected invite on routine setup")
	}
	if setup.GetMeshStatus() != want {
		t.Fatalf("setup reported %s, want %s", setup.GetMeshStatus(), want)
	}
}

func TestSetupReportsDisabledMesh(t *testing.T) {
	tcp, _, _, _, _ := launchStation(t, false)
	checkSetup(t, tcp, "")
}

func TestMeshAndTCPShareStationQueues(t *testing.T) {
	tcp, web, address, udp, relay := launchStation(t, true)
	invite := stationInvite(t, web)
	checkSetup(t, tcp, address)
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
		target := invite
		if mode == "reuse" {
			target = address
		}
		writer, err := NewMeshClient(ctx, peer, target, hints...)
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
