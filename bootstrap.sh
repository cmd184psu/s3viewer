#!/usr/bin/env bash
# bootstrap.sh - First-time setup for s3viewer
# Run once after cloning: bash bootstrap.sh
set -e

echo "=== s3viewer bootstrap ==="

# Check Go
if ! command -v go &>/dev/null; then
  echo "ERROR: Go not found. Install from https://go.dev/dl/ (v1.21+)"
  exit 1
fi
echo "✅  Go $(go version | awk '{print $3}')"

# Check Node
if ! command -v node &>/dev/null; then
  echo "ERROR: Node not found. Install from https://nodejs.org/ (v18+)"
  exit 1
fi
echo "✅  Node $(node --version)"

# Install TypeScript if needed
if ! command -v tsc &>/dev/null; then
  echo "→ Installing TypeScript globally..."
  npm install -g typescript
fi
echo "✅  tsc $(tsc --version)"

# Download Go modules
echo "→ Downloading Go modules..."
go mod download
echo "✅  Go modules ready"

echo ""
echo "Setup complete. Now run:"
echo "  make test    # run all tests"
echo "  make build   # build the binary"
echo "  ./s3viewer   # start on :8080"
