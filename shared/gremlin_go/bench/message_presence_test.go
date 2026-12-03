package bench_test

import (
	"bytes"
	"testing"

	pb "github.com/norma-core/norma-core/shared/gremlin_go/bench/gremlin_pb/message_presence"
)

func TestEmptyMessagePresence(t *testing.T) {
	// Singular, imported, repeated and map values all retain presence with no payload.
	data := []byte{0x0a, 0, 0x12, 0, 0x1a, 0, 0x22, 5, 0x0a, 1, 'k', 0x12, 0}
	reader := pb.NewEnvelopeReader()
	if err := reader.Unmarshal(data); err != nil {
		t.Fatal(err)
	}
	if reader.GetLocal() == nil || reader.GetImported() == nil {
		t.Fatal("present empty singular message was lost")
	}
	if reader.GetLocal() != reader.GetLocal() {
		t.Fatal("message reader was not cached")
	}
	entries := reader.GetEntries()
	if len(entries) != 1 || entries[0] == nil {
		t.Fatal("present empty repeated entry was lost")
	}
	mapped := reader.GetMapped()
	if len(mapped) != 1 || mapped["k"] == nil {
		t.Fatal("present empty map value was lost")
	}
	value := reader.ToStruct()
	if value.Local == nil || value.Imported == nil || value.Entries[0] == nil || value.Mapped["k"] == nil {
		t.Fatal("ToStruct lost empty-message presence")
	}
	if got := value.Marshal(); !bytes.Equal(got, data) {
		t.Fatalf("empty-message round trip: got %x, want %x", got, data)
	}
	absent := pb.NewEnvelopeReader()
	if err := absent.Unmarshal(nil); err != nil {
		t.Fatal(err)
	}
	if absent.GetLocal() != nil || absent.GetImported() != nil || len(absent.GetEntries()) != 0 || len(absent.GetMapped()) != 0 {
		t.Fatal("absent message acquired presence")
	}
}
