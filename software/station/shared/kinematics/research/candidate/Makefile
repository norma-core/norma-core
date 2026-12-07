CC ?= cc
AR ?= ar
BUILD ?= ../../../../../../target/ik-c/research-candidate
CPPFLAGS += -Iinclude
CFLAGS ?= -O2
CFLAGS += -std=c99 -Wall -Wextra -Wpedantic -Wvla -Werror -fno-fast-math -ffp-contract=off
SOURCES = src/nc_math.c src/nc_solver.c src/nc_box.c src/nc_collision.c src/nc_acceptance.c
HEADERS = $(wildcard include/*.h src/*.h)
OBJECTS = $(patsubst src/%.c,$(BUILD)/%.o,$(SOURCES))

.PHONY: all test sanitize
all: $(BUILD)/libnc_ik.a $(BUILD)/libnc_ik.so

$(BUILD):
	mkdir -p $@

$(BUILD)/%.o: src/%.c $(HEADERS) Makefile | $(BUILD)
	$(CC) $(CPPFLAGS) $(CFLAGS) -fstack-usage -c $< -o $@

$(BUILD)/libnc_ik.a: $(OBJECTS)
	$(AR) rcs $@ $^

$(BUILD)/libnc_ik.so: $(SOURCES) $(HEADERS) Makefile | $(BUILD)
	$(CC) $(CPPFLAGS) $(CFLAGS) -fPIC -shared $(SOURCES) -lm -o $@

$(BUILD)/test_%: ../../tests/test_%.c $(SOURCES) $(HEADERS) Makefile | $(BUILD)
	$(CC) $(CPPFLAGS) $(CFLAGS) -UNDEBUG $(SOURCES) $< -lm -o $@

$(BUILD)/abi_lp64: ../../tests/abi_lp64.c $(HEADERS) $(BUILD)/libnc_ik.a Makefile
	$(CC) $(CPPFLAGS) $(CFLAGS) -std=c11 -UNDEBUG $< $(BUILD)/libnc_ik.a -lm -o $@

test: $(BUILD)/test_ik $(BUILD)/test_geometry_polar $(BUILD)/abi_lp64
	$(BUILD)/test_ik
	$(BUILD)/test_geometry_polar
	$(BUILD)/abi_lp64 > $(BUILD)/abi-layout.txt
	diff -u ../../tests/abi_lp64.txt $(BUILD)/abi-layout.txt

sanitize: | $(BUILD)
	$(CC) $(CPPFLAGS) $(CFLAGS) -UNDEBUG -O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer $(SANITIZE_CFLAGS) $(SOURCES) ../../tests/test_ik.c -lm -o $(BUILD)/test_ik_sanitize
	ASAN_OPTIONS=detect_leaks=0 $(BUILD)/test_ik_sanitize
	$(CC) $(CPPFLAGS) $(CFLAGS) -UNDEBUG -O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer $(SANITIZE_CFLAGS) $(SOURCES) ../../tests/test_geometry_polar.c -lm -o $(BUILD)/test_geometry_polar_sanitize
	ASAN_OPTIONS=detect_leaks=0 $(BUILD)/test_geometry_polar_sanitize
