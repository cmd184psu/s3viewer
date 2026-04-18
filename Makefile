# Makefile for s3viewer
# make test          - run TypeScript + Go tests
# make build         - compile TS, bundle, embed, build Go binary
# sudo make install  - install binary + systemd service

BINARY       := s3viewer
GOFLAGS      := -ldflags="-s -w"
FRONTEND     := frontend
DIST         := $(FRONTEND)/dist
SRC          := $(FRONTEND)/src
TSC          := tsc
NODE         := node
INSTALL_USER := $(shell cat USER 2>/dev/null | tr -d '[:space:]')

.PHONY: all build test clean install frontend-build frontend-test go-test check-tools

all: build

## ── check-tools ──────────────────────────────────────────────────────
check-tools:
	@command -v go   >/dev/null 2>&1 || { echo "ERROR: go not found";  exit 1; }
	@command -v node >/dev/null 2>&1 || { echo "ERROR: node not found"; exit 1; }
	@command -v tsc  >/dev/null 2>&1 || { echo "ERROR: tsc not found — run: npm install -g typescript"; exit 1; }
	@echo "✅  Tools OK (go, node, tsc)"

## ── frontend-build ───────────────────────────────────────────────────
frontend-build: check-tools
	@echo "→ Compiling TypeScript..."
	cd $(FRONTEND) && $(TSC) --project tsconfig.json
	@echo "→ Bundling dist/app.js..."
	$(NODE) $(FRONTEND)/bundle.js
	@echo "✅  Frontend built"

## ── frontend-test ────────────────────────────────────────────────────
frontend-test: check-tools
	@echo "→ Compiling TypeScript tests..."
	cd $(FRONTEND) && $(TSC) --project tsconfig.test.json
	@echo "→ Running frontend tests..."
	$(NODE) $(FRONTEND)/compiled-tests/tests.js

## ── go-test ──────────────────────────────────────────────────────────
go-test: frontend-build
	@echo "→ Running Go tests..."
	go test -v -count=1 ./...

## ── test ─────────────────────────────────────────────────────────────
test: frontend-test go-test
	@echo ""
	@echo "✅  All tests passed"

## ── build ────────────────────────────────────────────────────────────
build: frontend-build
	@echo "→ Building $(BINARY) binary..."
	go build $(GOFLAGS) -o $(BINARY) .
	@echo "✅  Binary: ./$(BINARY)"

## ── install ──────────────────────────────────────────────────────────
install: build
	@[ -n "$(INSTALL_USER)" ] || { echo "ERROR: USER file is empty or missing"; exit 1; }
	@echo "→ Installing as user: $(INSTALL_USER)"
	install -m 755 $(BINARY) /usr/local/bin/$(BINARY)
	@echo "→ Installing systemd service..."
	sed "s/__USER__/$(INSTALL_USER)/g" s3viewer.service \
		> /etc/systemd/system/s3viewer.service
	systemctl daemon-reload
	systemctl enable s3viewer
	@echo "✅  Installed. Start: systemctl start s3viewer"
	@echo "    Logs: journalctl -u s3viewer -f"

## ── clean ────────────────────────────────────────────────────────────
clean:
	rm -f $(BINARY)
	rm -rf $(FRONTEND)/compiled $(FRONTEND)/compiled-tests
	rm -f $(DIST)/app.js
	go clean ./...
	@echo "✅  Cleaned"
