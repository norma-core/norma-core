package bench_test

import (
	"testing"

	"github.com/norma-core/norma-core/shared/gremlin_go/bench/gremlin_pb/protobuf_unittest"
)

func TestGeneratedReaderRejectsTruncatedString(t *testing.T) {
	// optional_string = 14: its length prefix claims five bytes, but only
	// one follows. Previously Unmarshal succeeded and GetOptionalString
	// panicked when slicing the immutable source buffer.
	reader := protobuf_unittest.NewTestAllTypesReader()
	if err := reader.Unmarshal([]byte{0x72, 5, 'a'}); err == nil {
		t.Fatal("Unmarshal accepted a truncated string")
	}

	valid := protobuf_unittest.NewTestAllTypesReader()
	if err := valid.Unmarshal([]byte{0x72, 1, 'a'}); err != nil {
		t.Fatal(err)
	}
	if got := valid.GetOptionalString(); got != "a" {
		t.Fatalf("GetOptionalString() = %q", got)
	}
}
