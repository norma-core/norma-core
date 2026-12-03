package gremlin

import (
	"bytes"
	"encoding/binary"
	"math"
	"testing"
)

func TestSkipDataRejectsMalformedFields(t *testing.T) {
	cases := []struct {
		name string
		wire ProtoWireType
		data []byte
	}{
		{"missing varint", VarIntType, nil},
		{"truncated varint", VarIntType, []byte{0x80}},
		{"varint overflow", VarIntType, append(bytes.Repeat([]byte{0x80}, 9), 2)},
		{"unterminated varint", VarIntType, bytes.Repeat([]byte{0x80}, 10)},
		{"truncated fixed32", Fixed32Type, make([]byte, 3)},
		{"truncated fixed64", Fixed64Type, make([]byte, 7)},
		{"missing length", BytesType, nil},
		{"truncated length", BytesType, []byte{0x80}},
		{"length past buffer", BytesType, []byte{5, 'a'}},
		{"length exceeds int", BytesType, binary.AppendUvarint(nil, math.MaxUint64)},
		{"length and offset overflow", BytesType, binary.AppendUvarint(nil, uint64(math.MaxInt))},
		{"length varint overflow", BytesType, append(bytes.Repeat([]byte{0x80}, 9), 2)},
		{"missing group end", StartGroupType, nil},
		{"truncated group field", StartGroupType, []byte{0x0d, 0}},
		{"unexpected group end", EndGroupType, nil},
		{"invalid wire six", 6, nil},
		{"invalid wire seven", 7, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			// Use a nonzero offset, as generated message readers do.
			p := NewReader(append([]byte{0}, tc.data...))
			if end, err := p.SkipData(1, tc.wire); err == nil {
				t.Fatalf("SkipData accepted malformed field, end=%d", end)
			}
		})
	}
}

func TestSkipDataValidBoundaries(t *testing.T) {
	cases := []struct {
		wire ProtoWireType
		data []byte
	}{
		{VarIntType, []byte{0}},
		{VarIntType, []byte{0x80, 0}}, // Non-minimal varints remain supported.
		{VarIntType, binary.AppendUvarint(nil, math.MaxUint64)},
		{Fixed32Type, make([]byte, 4)},
		{Fixed64Type, make([]byte, 8)},
		{BytesType, []byte{0}},
		{BytesType, []byte{1, 'a'}},
		{StartGroupType, []byte{0x0c}},
		{StartGroupType, []byte{0x13, 0x1a, 1, 'a', 0x14, 0x0c}},
	}
	for _, tc := range cases {
		p := NewReader(append([]byte{0}, tc.data...))
		end, err := p.SkipData(1, tc.wire)
		if err != nil || end != len(p.buf) {
			t.Fatalf("wire=%d data=%x: end=%d err=%v", tc.wire, tc.data, end, err)
		}
	}
}

func TestReaderRejectsInvalidOffsets(t *testing.T) {
	p := NewReader([]byte{0, 0, 0, 0, 0, 0, 0, 0})
	for _, offset := range []int{-1, math.MinInt, len(p.buf) + 1, math.MaxInt} {
		for _, wire := range []ProtoWireType{VarIntType, Fixed32Type, Fixed64Type, BytesType, StartGroupType} {
			if _, err := p.SkipData(offset, wire); err == nil {
				t.Fatalf("accepted offset=%d wire=%d", offset, wire)
			}
		}
		if _, _, _, err := p.ReadTagAt(offset); err == nil {
			t.Fatalf("accepted tag offset=%d", offset)
		}
	}
	for _, pair := range [][2]int{{-1, 0}, {0, -1}, {math.MaxInt, 1}, {1, math.MaxInt}, {8, 0}} {
		if p.HasNext(pair[0], pair[1]) {
			t.Fatalf("HasNext(%d, %d) = true", pair[0], pair[1])
		}
	}
	if !p.HasNext(7, 0) || !p.HasNext(0, 7) {
		t.Fatal("last byte should be available")
	}
}

func TestReadTagNumberBounds(t *testing.T) {
	for _, number := range []uint64{0, 1 << 29, math.MaxUint64 >> 3} {
		p := NewReader(binary.AppendUvarint(nil, number<<3))
		if _, _, _, err := p.ReadTagAt(0); err == nil {
			t.Fatalf("accepted field number %d", number)
		}
	}
	p := NewReader(binary.AppendUvarint(nil, ((1<<29)-1)<<3))
	if tag, _, _, err := p.ReadTagAt(0); err != nil || tag != (1<<29)-1 {
		t.Fatalf("maximum field number: tag=%d err=%v", tag, err)
	}
}

func TestSkipDeepGroups(t *testing.T) {
	const depth = 100000
	data := append(bytes.Repeat([]byte{0x0b}, depth), bytes.Repeat([]byte{0x0c}, depth)...)
	p := NewReader(data)
	end, err := p.SkipData(1, StartGroupType)
	if err != nil || end != len(data) {
		t.Fatalf("end=%d err=%v", end, err)
	}
	if _, err := NewReader(data[:len(data)-1]).SkipData(1, StartGroupType); err == nil {
		t.Fatal("accepted unterminated groups")
	}
}

// Mirrors a generated reader's tag/skip scan. A successfully skipped value
// must be in bounds for the matching lazy primitive accessor.
func FuzzReaderScan(f *testing.F) {
	for _, data := range [][]byte{
		{0x0a, 5, 'a'}, {0x0a, 1, 'a'}, {0x08, 0},
		{0x0d, 0, 0, 0, 0}, {0x09, 0, 0, 0, 0, 0, 0, 0, 0},
		{0x0b, 0x13, 0x14, 0x0c}, {0},
	} {
		f.Add(data)
	}
	f.Fuzz(func(t *testing.T, data []byte) {
		p := NewReader(data)
		for offset := 0; p.HasNext(offset, 0); {
			_, wire, size, err := p.ReadTagAt(offset)
			if err != nil {
				return
			}
			offset += size
			end, err := p.SkipData(offset, wire)
			if err != nil {
				return
			}
			if end <= offset || end > len(data) {
				t.Fatalf("invalid skip: %d -> %d (len %d)", offset, end, len(data))
			}
			switch wire {
			case VarIntType:
				_, n := p.SizedReadVarInt(offset)
				if n != end-offset {
					t.Fatalf("varint reader and skipper disagree: %d != %d", n, end-offset)
				}
			case Fixed32Type:
				p.ReadFixed32(offset)
			case Fixed64Type:
				p.ReadFixed64(offset)
			case BytesType:
				p.ReadBytes(offset)
				_, n := p.SizedReadBytes(offset)
				if n != end-offset {
					t.Fatalf("bytes reader and skipper disagree: %d != %d", n, end-offset)
				}
			}
			offset = end
		}
	})
}
