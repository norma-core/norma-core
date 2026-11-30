.DEFAULT_GOAL := help
BUILD_NUMBER=$(shell date +%Y-%m-%d_%H%M%S)
BRANCH := $(shell git rev-parse --abbrev-ref HEAD)
PWD=$(shell pwd)
CP=$(shell command -v /usr/local/Cellar/coreutils/*/bin/gcp || command -v /bin/cp )
export

.PHONY: help deps prebuild protobuf generates tests checks clean

help:
	@echo "Go and protobuf tooling. Targets:"
	@echo "  make deps       install staticcheck at the pinned version"
	@echo "  make protobuf   generate the Go and Python protobuf bindings under target/"
	@echo "                  (run it before checks or tests: the Go code imports the result)"
	@echo "  make checks     go vet and staticcheck, in the root module"
	@echo "  make tests      go test, in the root module"
	@echo "  make prebuild   deps, protobuf, generates and checks, then tests with a coverage report"
	@echo "  make clean      delete ignored build output under target/, keeping tracked files"

deps:
	go install honnef.co/go/tools/cmd/staticcheck@2025.1.1

prebuild: deps protobuf generates checks
	@echo "> other deps"
	go test ./... -v -coverprofile=target/coverage-report.out

protobuf:
	go run ./shared/gremlin_go/gremlinc/main.go -src ./protobufs -out ./target/generated-sources/protobuf -module norma_core/target/generated-sources/protobuf
	@echo "Generating Python Protobuf files..."
	@for dir in $(wildcard protobufs/*); do \
		if [ -d "$$dir" ]; then \
			folder_name=$$(basename $$dir); \
			python3 shared/gremlin_py/gremlin.py \
				--proto-root $$dir \
				--target-root target/gen_python/protobuf/$$folder_name \
				--project-root . \
				--gremlin-import-path "shared.gremlin_py.gremlin"; \
		fi \
	done

generates:
	go generate ./...

tests:
	go test -failfast ./...

checks:
	go vet ./...
	staticcheck ./...

# Only ignored files are removed: target/gen_python holds tracked Python
# bindings, so `rm -rf target` would delete them.
clean:
	git clean -fdX -- target