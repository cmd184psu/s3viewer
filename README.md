# BRAND X S3 Object Storage Viewer

A self-hosted S3 browser with Obsidian dark UI, SSE-based real-time updates, and a Go backend.

---

## Prerequisites

| Tool | Version |
|------|---------|
| Go   | ≥ 1.21  |
| Node | ≥ 18    |

---

## Quick Start

```bash
# 1. Get dependencies
go mod download
cd frontend && npm install --save-dev typescript && cd ..

# 2. Run all tests
make test

# 3. Build the binary
make build

# 4. Run
./s3viewer                         # listens on :8080
./s3viewer -addr :9090             # custom port
./s3viewer -c /path/to/config.json # custom config path

# 5. Open browser
open http://localhost:8080
```

---

## Configuration

Click **☰** → fill in credentials → **Save Configuration** → **Connect & Refresh**.

Settings are persisted to `~/.s3viewer.json` (or the path given by `-c`).

| Field    | Description                              |
|----------|------------------------------------------|
| Access Key | AWS / compatible access key            |
| Secret Key | AWS / compatible secret key            |
| Region   | e.g. `us-east-1`                         |
| Endpoint | Optional custom endpoint (MinIO, etc.)  |

---

## Install as systemd service

```bash
# Edit USER file to set the service account
echo "myuser" > USER

sudo make install

sudo systemctl start s3viewer
sudo journalctl -u s3viewer -f
```

The `Makefile` reads `USER`, replaces `__USER__` in `s3viewer.service`, copies the binary to `/usr/local/bin/`, and enables the unit.

---

## Testing

```bash
make test          # TypeScript unit tests + Go unit tests
make go-test       # Go only
make frontend-test # TypeScript only
```

### Test coverage

**Go (`main_test.go`):**
- Config load/save/defaults/mkdir
- `GET /config` and `POST /config` handlers
- Invalid JSON → 400
- Method not allowed → 405
- SSE missing credentials → error event
- SSE unknown action → error event
- SSE Content-Type header
- Delete/Upload/Metadata missing params
- CORS middleware (OPTIONS + pass-through)
- `defaultConfigPath()`

**TypeScript (`src/tests.ts`):**
- `formatBytes` – 0, bytes, KB, MB, GB, fractions
- `formatDate` – empty, valid ISO, invalid
- `getFileIcon` – folders, images, PDFs, archives, video, unknown
- `renderBreadcrumb` – no bucket, bucket-only, with prefix, XSS prevention

---

## Project Layout

```
s3viewer/
├── main.go             # Go backend (embed + S3 handlers)
├── main_test.go        # Go tests
├── go.mod / go.sum
├── Makefile
├── USER                # Install user name
├── s3viewer.service    # systemd template
├── README.md
└── frontend/
    ├── tsconfig.json
    ├── tsconfig.test.json
    ├── src/
    │   ├── types.ts    # Shared types
    │   ├── api.ts      # Fetch + SSE helpers
    │   ├── ui.ts       # DOM rendering utilities
    │   ├── app.ts      # Main app controller
    │   └── tests.ts    # Frontend unit tests
    └── dist/
        ├── index.html  # Single-page UI
        ├── style.css   # Obsidian dark theme
        └── app.js      # Built by `make build`
```

---

## Features

- **Hamburger menu** – slide-out panel for AK/SK/region/endpoint
- **Bucket list** – SSE-streamed, live refresh
- **Folder tree** – prefix-based hierarchy with breadcrumb navigation
- **Object browser** – size, modified date, icons by type
- **Upload** – drag & drop or file picker, with XHR progress bar
- **Delete** – per-object with confirmation dialog
- **Metadata** – HeadObject details: size, ETag, content type, storage class, user metadata
- **Download** – streamed through the Go backend
- **SSE** – server-sent events for all S3 operations (no WebSockets)
- **Config persistence** – `POST /config` → `~/.s3viewer.json`
- **Responsive** – adapts to tablet and mobile widths
- **Obsidian dark theme** – `#1e1e1e` base, purple accent, monospace metadata

---

## API Reference

| Method | Path | Description |
|--------|------|-------------|
| GET | `/config` | Read current config |
| POST | `/config` | Save config to `~/.s3viewer.json` |
| GET | `/sse?action=buckets` | SSE: list all buckets |
| GET | `/sse?action=list&bucket=B&prefix=P` | SSE: list objects at prefix |
| GET | `/metadata?bucket=B&key=K` | JSON: object HeadObject |
| DELETE | `/delete?bucket=B&key=K` | Delete single object |
| POST | `/upload?bucket=B&prefix=P` | Multipart upload |
| GET | `/download?bucket=B&key=K` | Stream object download |


## SECURITY WARNING

This program will put your access key and secret key in a local plain text file on the server.

In a controlled, lab environment, this probably doesn't matter. 

If you are not ok with this, PLEASE do not use this program.

