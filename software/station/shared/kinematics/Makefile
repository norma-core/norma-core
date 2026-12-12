CC ?= cc
AR ?= ar
FRAMA_C ?= frama-c
PROOF_FLAGS ?=
BUILD ?= ../../../../target/ik-c
CPPFLAGS += -Iinclude
CFLAGS ?= -O2
CFLAGS += -std=c99 -Wall -Wextra -Wpedantic -Wvla -Werror -fno-fast-math -ffp-contract=off
SOURCES = src/nc_math.c src/nc_solver.c src/nc_box.c src/nc_collision.c src/nc_acceptance.c src/nc_motion.c src/nc_clear.c
HEADERS = $(wildcard include/*.h src/*.h)
OBJECTS = $(patsubst src/%.c,$(BUILD)/%.o,$(SOURCES))

.PHONY: all test sanitize proof proof-helpers proof-foundation resources format-check clean
all: $(BUILD)/libnc_ik.a $(BUILD)/libnc_ik.so

$(BUILD):
	mkdir -p $@

$(BUILD)/libnc_ik.so: $(SOURCES) $(HEADERS) | $(BUILD)
	$(CC) $(CPPFLAGS) $(CFLAGS) -fPIC -shared $(SOURCES) -lm -o $@

$(BUILD)/%.o: src/%.c $(HEADERS) | $(BUILD)
	$(CC) $(CPPFLAGS) $(CFLAGS) -fstack-usage -c $< -o $@

$(BUILD)/libnc_ik.a: $(OBJECTS)
	$(AR) rcs $@ $^

$(BUILD)/test_ik: $(SOURCES) tests/test_ik.c $(HEADERS) Makefile | $(BUILD)
	$(CC) $(CPPFLAGS) $(CFLAGS) -UNDEBUG $(SOURCES) tests/test_ik.c -lm -o $@

$(BUILD)/test_clear: $(SOURCES) tests/test_clear.c $(HEADERS) Makefile | $(BUILD)
	$(CC) $(CPPFLAGS) $(CFLAGS) -UNDEBUG $(SOURCES) tests/test_clear.c -lm -o $@

$(BUILD)/test_motion: $(SOURCES) tests/test_motion.c $(HEADERS) Makefile | $(BUILD)
	$(CC) $(CPPFLAGS) $(CFLAGS) -UNDEBUG $(SOURCES) tests/test_motion.c -lm -o $@

$(BUILD)/test_geometry_polar: $(SOURCES) tests/test_geometry_polar.c $(HEADERS) Makefile | $(BUILD)
	$(CC) $(CPPFLAGS) $(CFLAGS) -UNDEBUG $(SOURCES) tests/test_geometry_polar.c -lm -o $@

$(BUILD)/abi_lp64: tests/abi_lp64.c include/nc_ik.h $(BUILD)/libnc_ik.a Makefile
	$(CC) $(CPPFLAGS) $(CFLAGS) -std=c11 -UNDEBUG $< $(BUILD)/libnc_ik.a -lm -o $@

test: $(BUILD)/test_ik $(BUILD)/test_clear $(BUILD)/test_motion $(BUILD)/test_geometry_polar $(BUILD)/abi_lp64
	$(BUILD)/test_ik
	$(BUILD)/test_clear
	$(BUILD)/test_motion
	$(BUILD)/test_geometry_polar
	$(BUILD)/abi_lp64 > $(BUILD)/abi-layout.txt
	diff -u tests/abi_lp64.txt $(BUILD)/abi-layout.txt

sanitize: | $(BUILD)
	$(CC) $(CPPFLAGS) $(CFLAGS) -UNDEBUG -O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer $(SANITIZE_CFLAGS) $(SOURCES) tests/test_ik.c -lm -o $(BUILD)/test_ik_sanitize
	ASAN_OPTIONS=detect_leaks=0 $(BUILD)/test_ik_sanitize
	$(CC) $(CPPFLAGS) $(CFLAGS) -UNDEBUG -O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer $(SANITIZE_CFLAGS) $(SOURCES) tests/test_clear.c -lm -o $(BUILD)/test_clear_sanitize
	ASAN_OPTIONS=detect_leaks=0 $(BUILD)/test_clear_sanitize
	$(CC) $(CPPFLAGS) $(CFLAGS) -UNDEBUG -O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer $(SANITIZE_CFLAGS) $(SOURCES) tests/test_motion.c -lm -o $(BUILD)/test_motion_sanitize
	ASAN_OPTIONS=detect_leaks=0 $(BUILD)/test_motion_sanitize
	$(CC) $(CPPFLAGS) $(CFLAGS) -UNDEBUG -O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer $(SANITIZE_CFLAGS) $(SOURCES) tests/test_geometry_polar.c -lm -o $(BUILD)/test_geometry_polar_sanitize
	ASAN_OPTIONS=detect_leaks=0 $(BUILD)/test_geometry_polar_sanitize

proof: | $(BUILD)
	FRAMA_C=$(FRAMA_C) python3 proof/check.py --build $(BUILD) $(PROOF_FLAGS)

proof-helpers: | $(BUILD)
	FRAMA_C=$(FRAMA_C) python3 proof/check.py --scope helpers --build $(BUILD) $(PROOF_FLAGS)

proof-foundation: | $(BUILD)
	FRAMA_C=$(FRAMA_C) python3 proof/check.py --scope foundation --build $(BUILD) $(PROOF_FLAGS)

resources: $(BUILD)/libnc_ik.a
	python3 proof/resources.py --build $(BUILD)

format-check:
	clang-format --dry-run --Werror include/*.h src/*.h src/*.c tests/*.c proof/math/*.c

clean:
	$(RM) $(OBJECTS) $(OBJECTS:.o=.su) $(BUILD)/libnc_ik.a $(BUILD)/libnc_ik.so $(BUILD)/test_ik $(BUILD)/test_ik_sanitize $(BUILD)/test_clear $(BUILD)/test_clear_sanitize $(BUILD)/test_geometry_polar $(BUILD)/test_geometry_polar_sanitize $(BUILD)/abi_lp64 $(BUILD)/abi-layout.txt
