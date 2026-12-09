# mesh: crypto-free core of the R1 session profile.
#
#   make lib     static and shared libraries
#   make prove   Frama-C/WP proofs of every contract plus runtime-error guards
#   make smoke   the same, plus checks that no contract is proved vacuously
#   make symbolic  Tamarin proofs of the protocol models in proofs/
#
# Nothing here writes to /tmp: every tool gets a TMPDIR under build/.

BUILD := build
SRC := src/bytes.c src/tuple.c src/wire.c src/flight.c src/state.c
HDR := include/mesh/mesh.h

export TMPDIR := $(abspath $(BUILD))/tmp

CC ?= cc
CFLAGS := -std=c11 -O2 -fPIC -Iinclude -Wall -Wextra -Wpedantic -Wconversion \
	-Wshadow -Wstrict-prototypes -Werror

WP_PROVERS ?= alt-ergo,z3,cvc5
WP_TIMEOUT ?= 60
WP_PAR ?= 6
# Restrict a run to some functions while iterating: make prove WP_FCT=f,g
WP_FCT ?=
WP_EXTRA ?=

.PHONY: all lib prove smoke symbolic clean

all: lib

$(BUILD)/tmp:
	mkdir -p $@

lib: $(BUILD)/libmesh.a $(BUILD)/libmesh.so

$(BUILD)/libmesh.so: $(SRC) $(HDR) | $(BUILD)/tmp
	$(CC) $(CFLAGS) -shared -o $@ $(SRC)

$(BUILD)/libmesh.a: $(SRC) $(HDR) | $(BUILD)/tmp
	mkdir -p $(BUILD)/obj
	for f in $(SRC); do \
		$(CC) $(CFLAGS) -c $$f -o $(BUILD)/obj/$$(basename $$f .c).o || exit 1; \
	done
	ar rcs $@ $(BUILD)/obj/*.o

prove: | $(BUILD)/tmp
	frama-c -cpp-extra-args="-Iinclude" $(SRC) \
		-warn-unsigned-overflow -warn-unsigned-downcast \
		-wp $(WP_EXTRA) $(if $(WP_FCT),-wp-fct $(WP_FCT)) -wp-rte -wp-prover $(WP_PROVERS) -wp-timeout $(WP_TIMEOUT) \
		-wp-par $(WP_PAR) -wp-out $(BUILD)/wp -wp-session $(BUILD)/wp-session \
		-wp-cache update -wp-cache-dir $(BUILD)/wp-cache \
		-wp-status -then -report -report-no-proven \
		| tee $(BUILD)/prove.log
	@! grep -qE "^ +To be validated:|^ +(Unknown|Timeout|Failed|Invalid|Alarms?):" \
		$(BUILD)/prove.log || { echo "PROOF INCOMPLETE"; exit 1; }

smoke:
	$(MAKE) prove WP_EXTRA=-wp-smoke-tests

# Needs tamarin-prover 1.12 and maude 3.5 on PATH. A lemma that is falsified
# or left unfinished fails the build.
TAMARIN ?= tamarin-prover
TAMARIN_RTS ?= -N8 -M16G

symbolic: | $(BUILD)/tmp
	$(TAMARIN) --prove proofs/handshake.spthy \
		--output=$(BUILD)/handshake.proof.spthy +RTS $(TAMARIN_RTS) -RTS \
		> $(BUILD)/symbolic.log 2>&1 || { cat $(BUILD)/symbolic.log; exit 1; }
	@sed -n '/summary of summaries/,$$p' $(BUILD)/symbolic.log
	@grep -q "verified" $(BUILD)/symbolic.log
	@! grep -qE "falsified|analysis incomplete|wellformedness check failed" \
		$(BUILD)/symbolic.log || { echo "SYMBOLIC PROOF INCOMPLETE"; exit 1; }

clean:
	rm -rf $(BUILD)
