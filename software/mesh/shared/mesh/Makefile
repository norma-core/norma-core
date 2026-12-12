# mesh: secure peer-to-peer link (R1 session profile).
#
#   make lib     static and shared libraries
#   make awslc   build AWS-LC, needed by lib and test
#   make test    executable tests against known answers
#   make prove   Frama-C/WP proofs of every contract plus runtime-error guards
#   make smoke   the same, plus checks that no contract is proved vacuously
#   make symbolic  Tamarin proofs of the protocol models in proofs/
#
# Nothing here writes to /tmp: every tool gets a TMPDIR under build/.

BUILD := build
# SRC is proved. BACKEND is the trusted glue to libcrypto and is not.
SRC := src/bytes.c src/tuple.c src/wire.c src/flight.c src/keys.c src/handshake.c src/state.c src/session.c src/admission.c src/link.c src/hub.c src/relay.c src/enroll.c src/stream.c
BACKEND := src/backend_awslc.c
HDR := include/mesh/mesh.h include/mesh/crypto.h src/internal.h

# The backend needs AWS-LC, the libcrypto Station ships. `make awslc` builds it
# from the source that cargo already downloaded for aws-lc-sys; or point
# CRYPTO_CFLAGS and CRYPTO_LIBS at another build.
AWSLC_SRC ?= $(lastword $(sort $(wildcard $(or $(CARGO_HOME),$(HOME)/.cargo)/registry/src/*/aws-lc-sys-*/aws-lc)))
AWSLC := $(BUILD)/awslc
CRYPTO_CFLAGS ?= -I$(AWSLC_SRC)/include
CRYPTO_LIBS ?= $(AWSLC)/crypto/libcrypto.a -lpthread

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

.PHONY: all lib awslc test test-asan demo prove smoke symbolic clean

all: lib

$(BUILD)/tmp:
	mkdir -p $@

awslc: $(AWSLC)/crypto/libcrypto.a

$(AWSLC)/crypto/libcrypto.a: | $(BUILD)/tmp
	@test -n "$(AWSLC_SRC)" || { echo "AWS-LC source not found; set AWSLC_SRC"; exit 1; }
	cmake -GNinja -S $(AWSLC_SRC) -B $(AWSLC) -DBUILD_TESTING=OFF \
		-DBUILD_TOOL=OFF -DBUILD_LIBSSL=OFF -DCMAKE_BUILD_TYPE=Release \
		-DDISABLE_GO=ON -DDISABLE_PERL=ON -DCMAKE_POSITION_INDEPENDENT_CODE=ON
	ninja -C $(AWSLC) crypto

lib: $(BUILD)/libmesh.a $(BUILD)/libmesh.so

$(BUILD)/libmesh.so: $(SRC) $(BACKEND) $(HDR) $(AWSLC)/crypto/libcrypto.a | $(BUILD)/tmp
	$(CC) $(CFLAGS) $(CRYPTO_CFLAGS) -shared -o $@ $(SRC) $(BACKEND) $(CRYPTO_LIBS)

$(BUILD)/libmesh.a: $(SRC) $(BACKEND) $(HDR) $(AWSLC)/crypto/libcrypto.a | $(BUILD)/tmp
	mkdir -p $(BUILD)/obj
	for f in $(SRC) $(BACKEND); do \
		$(CC) $(CFLAGS) $(CRYPTO_CFLAGS) -c $$f -o $(BUILD)/obj/$$(basename $$f .c).o || exit 1; \
	done
	ar rcs $@ $(BUILD)/obj/*.o

# Undefined behaviour traps instead of continuing.
test: $(SRC) $(BACKEND) $(HDR) tests/test_mesh.c $(if $(findstring $(AWSLC)/crypto/libcrypto.a,$(CRYPTO_LIBS)),$(AWSLC)/crypto/libcrypto.a) | $(BUILD)/tmp
	$(CC) $(CFLAGS) $(CRYPTO_CFLAGS) -O1 -g -fsanitize=undefined \
		-fsanitize-undefined-trap-on-error -o $(BUILD)/test_mesh \
		tests/test_mesh.c $(SRC) $(BACKEND) $(CRYPTO_LIBS)
	$(BUILD)/test_mesh

# AddressSanitizer + UndefinedBehaviorSanitizer suite (used in CI).
test-asan: $(SRC) $(BACKEND) $(HDR) tests/test_mesh.c $(if $(findstring $(AWSLC)/crypto/libcrypto.a,$(CRYPTO_LIBS)),$(AWSLC)/crypto/libcrypto.a) | $(BUILD)/tmp
	$(CC) $(CFLAGS) $(CRYPTO_CFLAGS) -O1 -g -fno-omit-frame-pointer \
		-fsanitize=address,undefined -fno-sanitize-recover=all \
		-o $(BUILD)/test_mesh_asan \
		tests/test_mesh.c $(SRC) $(BACKEND) $(CRYPTO_LIBS)
	ASAN_OPTIONS=detect_leaks=1 $(BUILD)/test_mesh_asan

# First: three processes on loopback connect all three pairs on one socket
# each, migrate one peer's UDP port mid-session, and exchange messages.
# Second: two processes with no initial peer address discover each other and
# bootstrap through an untrusted UDP relay, then upgrade to direct UDP.
DEMO_PORT_A ?= 47611
DEMO_PORT_B ?= 47612
DEMO_PORT_C ?= 47613
DEMO_PORT_RELAY ?= 47614
DEMO_PORT_D ?= 47615
DEMO_PORT_E ?= 47616

$(BUILD)/mesh-demo: $(SRC) $(BACKEND) $(HDR) tools/mesh-demo.c $(AWSLC)/crypto/libcrypto.a | $(BUILD)/tmp
	$(CC) $(CFLAGS) $(CRYPTO_CFLAGS) -o $@ tools/mesh-demo.c $(SRC) $(BACKEND) $(CRYPTO_LIBS)

demo: $(BUILD)/mesh-demo
	rm -rf $(BUILD)/demo && mkdir -p $(BUILD)/demo
	cd $(BUILD)/demo && ../mesh-demo keygen one && ../mesh-demo keygen two && ../mesh-demo keygen three
	cd $(BUILD)/demo && { ../mesh-demo run --roam one $(DEMO_PORT_A) two.pub@127.0.0.1:$(DEMO_PORT_B) three.pub@127.0.0.1:$(DEMO_PORT_C) & p1=$$!; \
		../mesh-demo run --wait-roam two $(DEMO_PORT_B) one.pub@127.0.0.1:$(DEMO_PORT_A) three.pub@127.0.0.1:$(DEMO_PORT_C) & p2=$$!; \
		../mesh-demo run --wait-roam three $(DEMO_PORT_C) one.pub@127.0.0.1:$(DEMO_PORT_A) two.pub@127.0.0.1:$(DEMO_PORT_B); s3=$$?; \
		wait $$p1; s1=$$?; wait $$p2; s2=$$?; [ $$s1 -eq 0 ] && [ $$s2 -eq 0 ] && [ $$s3 -eq 0 ]; }
	cd $(BUILD)/demo && ../mesh-demo keygen alpha && ../mesh-demo keygen beta
	cd $(BUILD)/demo && { ../mesh-demo relay $(DEMO_PORT_RELAY) 15 & pr=$$!; \
		../mesh-demo run --relay 127.0.0.1:$(DEMO_PORT_RELAY) alpha $(DEMO_PORT_D) beta.pub & pa=$$!; \
		../mesh-demo run --relay 127.0.0.1:$(DEMO_PORT_RELAY) beta $(DEMO_PORT_E) alpha.pub; sb=$$?; \
		wait $$pa; sa=$$?; kill $$pr 2>/dev/null || true; wait $$pr 2>/dev/null || true; \
		[ $$sa -eq 0 ] && [ $$sb -eq 0 ]; }

prove: | $(BUILD)/tmp
	frama-c -cpp-extra-args="-Iinclude" $(SRC) \
		-warn-unsigned-overflow -warn-unsigned-downcast \
		-wp $(WP_EXTRA) $(if $(WP_FCT),-wp-fct $(WP_FCT)) -wp-rte -wp-prover $(WP_PROVERS) -wp-timeout $(WP_TIMEOUT) \
		-wp-par $(WP_PAR) -wp-out $(BUILD)/wp -wp-session $(BUILD)/wp-session \
		-wp-cache update -wp-cache-dir $(BUILD)/wp-cache \
		-wp-status -then -report -report-no-proven \
		| tee $(BUILD)/prove.log
	@grep -q "^\[wp\] Proved goals:" $(BUILD)/prove.log
	@! grep -qE "^ +To be validated:|^ +(Unknown|Timeout|Failed|Invalid|Alarms?):" \
		$(BUILD)/prove.log || { echo "PROOF INCOMPLETE"; exit 1; }

smoke:
	$(MAKE) prove WP_EXTRA=-wp-smoke-tests

# Needs tamarin-prover 1.12 and maude 3.5 on PATH. A lemma that is falsified
# or left unfinished fails the build.
TAMARIN ?= tamarin-prover
TAMARIN_RTS ?= -N8 -M16G
TAMARIN_DERIV_TIMEOUT ?= 30

symbolic: | $(BUILD)/tmp
	@: > $(BUILD)/symbolic.log
	for m in handshake path relay lifecycle enroll stream; do \
		$(TAMARIN) --derivcheck-timeout=$(TAMARIN_DERIV_TIMEOUT) --prove proofs/$$m.spthy \
			--output=$(BUILD)/$$m.proof.spthy +RTS $(TAMARIN_RTS) -RTS \
			> $(BUILD)/$$m.symbolic.log 2>&1 || { cat $(BUILD)/$$m.symbolic.log; exit 1; }; \
		cat $(BUILD)/$$m.symbolic.log >> $(BUILD)/symbolic.log; \
		sed -n '/summary of summaries/,$$p' $(BUILD)/$$m.symbolic.log; \
		grep -q "verified" $(BUILD)/$$m.symbolic.log || exit 1; \
		! grep -qE "falsified|analysis incomplete|wellformedness check failed" \
			$(BUILD)/$$m.symbolic.log || { echo "SYMBOLIC PROOF INCOMPLETE"; exit 1; }; \
	done

clean:
	rm -rf $(BUILD)
