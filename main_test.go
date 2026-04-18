package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

// --- Config Tests ---

func TestLoadConfig_DefaultsWhenMissing(t *testing.T) {
	tmp := t.TempDir()
	path := filepath.Join(tmp, "nonexistent.json")
	srv := NewServer(path)
	if srv.config.Region != "us-east-1" {
		t.Errorf("expected default region us-east-1, got %s", srv.config.Region)
	}
}

func TestLoadConfig_ReadsExistingFile(t *testing.T) {
	tmp := t.TempDir()
	path := filepath.Join(tmp, "config.json")
	cfg := Config{AccessKey: "AK", SecretKey: "SK", Region: "eu-west-1", Endpoint: "http://minio:9000"}
	data, _ := json.Marshal(cfg)
	os.WriteFile(path, data, 0600)

	srv := NewServer(path)
	if srv.config.AccessKey != "AK" {
		t.Errorf("expected AK, got %s", srv.config.AccessKey)
	}
	if srv.config.Region != "eu-west-1" {
		t.Errorf("expected eu-west-1, got %s", srv.config.Region)
	}
}

func TestSaveConfig_WritesFile(t *testing.T) {
	tmp := t.TempDir()
	path := filepath.Join(tmp, "config.json")
	srv := NewServer(path)

	cfg := Config{AccessKey: "TESTKEY", SecretKey: "TESTSECRET", Region: "us-west-2"}
	if err := srv.saveConfig(&cfg); err != nil {
		t.Fatalf("saveConfig failed: %v", err)
	}

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("could not read saved config: %v", err)
	}

	var loaded Config
	if err := json.Unmarshal(data, &loaded); err != nil {
		t.Fatalf("could not parse saved config: %v", err)
	}

	if loaded.AccessKey != "TESTKEY" {
		t.Errorf("expected TESTKEY, got %s", loaded.AccessKey)
	}
	if loaded.Region != "us-west-2" {
		t.Errorf("expected us-west-2, got %s", loaded.Region)
	}
}

func TestSaveConfig_CreatesDirectory(t *testing.T) {
	tmp := t.TempDir()
	path := filepath.Join(tmp, "subdir", "nested", "config.json")
	srv := NewServer(path)

	cfg := Config{Region: "ap-southeast-1"}
	if err := srv.saveConfig(&cfg); err != nil {
		t.Fatalf("saveConfig with nested dir failed: %v", err)
	}

	if _, err := os.Stat(path); os.IsNotExist(err) {
		t.Error("config file was not created")
	}
}

// --- HTTP Handler Tests ---

func TestHandleConfig_GET(t *testing.T) {
	tmp := t.TempDir()
	path := filepath.Join(tmp, "config.json")
	cfg := Config{AccessKey: "AK123", Region: "us-east-1"}
	data, _ := json.Marshal(cfg)
	os.WriteFile(path, data, 0600)

	srv := NewServer(path)
	req := httptest.NewRequest(http.MethodGet, "/config", nil)
	w := httptest.NewRecorder()
	srv.handleConfig(w, req)

	resp := w.Result()
	if resp.StatusCode != http.StatusOK {
		t.Errorf("expected 200, got %d", resp.StatusCode)
	}

	var result Config
	json.NewDecoder(resp.Body).Decode(&result)
	if result.AccessKey != "AK123" {
		t.Errorf("expected AK123, got %s", result.AccessKey)
	}
}

func TestHandleConfig_POST(t *testing.T) {
	tmp := t.TempDir()
	path := filepath.Join(tmp, "config.json")
	srv := NewServer(path)

	newCfg := Config{AccessKey: "NEW_AK", SecretKey: "NEW_SK", Region: "eu-central-1"}
	body, _ := json.Marshal(newCfg)

	req := httptest.NewRequest(http.MethodPost, "/config", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	srv.handleConfig(w, req)

	resp := w.Result()
	if resp.StatusCode != http.StatusOK {
		t.Errorf("expected 200, got %d", resp.StatusCode)
	}

	// Verify it was saved
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("config not saved: %v", err)
	}
	var saved Config
	json.Unmarshal(data, &saved)
	if saved.AccessKey != "NEW_AK" {
		t.Errorf("expected NEW_AK, got %s", saved.AccessKey)
	}
}

func TestHandleConfig_POST_InvalidJSON(t *testing.T) {
	tmp := t.TempDir()
	srv := NewServer(filepath.Join(tmp, "config.json"))

	req := httptest.NewRequest(http.MethodPost, "/config", bytes.NewReader([]byte("not-json")))
	w := httptest.NewRecorder()
	srv.handleConfig(w, req)

	if w.Result().StatusCode != http.StatusBadRequest {
		t.Errorf("expected 400 for invalid JSON, got %d", w.Result().StatusCode)
	}
}

func TestHandleConfig_MethodNotAllowed(t *testing.T) {
	tmp := t.TempDir()
	srv := NewServer(filepath.Join(tmp, "config.json"))

	req := httptest.NewRequest(http.MethodPut, "/config", nil)
	w := httptest.NewRecorder()
	srv.handleConfig(w, req)

	if w.Result().StatusCode != http.StatusMethodNotAllowed {
		t.Errorf("expected 405, got %d", w.Result().StatusCode)
	}
}

// --- SSE Tests ---

func TestHandleSSE_MissingCredentials(t *testing.T) {
	tmp := t.TempDir()
	srv := NewServer(filepath.Join(tmp, "config.json"))
	// config has no AK/SK

	req := httptest.NewRequest(http.MethodGet, "/sse?action=buckets", nil)
	w := httptest.NewRecorder()
	srv.handleSSE(w, req)

	body := w.Body.String()
	if !bytes.Contains([]byte(body), []byte("error")) {
		t.Errorf("expected error event for missing credentials, got: %s", body)
	}
}

func TestHandleSSE_UnknownAction(t *testing.T) {
	tmp := t.TempDir()
	srv := NewServer(filepath.Join(tmp, "config.json"))
	srv.config = &Config{AccessKey: "AK", SecretKey: "SK", Region: "us-east-1"}

	req := httptest.NewRequest(http.MethodGet, "/sse?action=bogus", nil)
	w := httptest.NewRecorder()
	srv.handleSSE(w, req)

	body := w.Body.String()
	if !bytes.Contains([]byte(body), []byte("error")) {
		t.Errorf("expected error for bogus action, got: %s", body)
	}
}

func TestHandleSSE_ContentType(t *testing.T) {
	tmp := t.TempDir()
	srv := NewServer(filepath.Join(tmp, "config.json"))

	req := httptest.NewRequest(http.MethodGet, "/sse?action=buckets", nil)
	w := httptest.NewRecorder()
	srv.handleSSE(w, req)

	ct := w.Result().Header.Get("Content-Type")
	if ct != "text/event-stream" {
		t.Errorf("expected text/event-stream, got %s", ct)
	}
}

// --- Delete Tests ---

func TestHandleDelete_MethodNotAllowed(t *testing.T) {
	tmp := t.TempDir()
	srv := NewServer(filepath.Join(tmp, "config.json"))

	req := httptest.NewRequest(http.MethodGet, "/delete?bucket=b&key=k", nil)
	w := httptest.NewRecorder()
	srv.handleDelete(w, req)

	if w.Result().StatusCode != http.StatusMethodNotAllowed {
		t.Errorf("expected 405, got %d", w.Result().StatusCode)
	}
}

func TestHandleDelete_MissingParams(t *testing.T) {
	tmp := t.TempDir()
	srv := NewServer(filepath.Join(tmp, "config.json"))

	req := httptest.NewRequest(http.MethodDelete, "/delete", nil)
	w := httptest.NewRecorder()
	srv.handleDelete(w, req)

	if w.Result().StatusCode != http.StatusBadRequest {
		t.Errorf("expected 400, got %d", w.Result().StatusCode)
	}
}

// --- Metadata Tests ---

func TestHandleMetadata_MissingParams(t *testing.T) {
	tmp := t.TempDir()
	srv := NewServer(filepath.Join(tmp, "config.json"))

	req := httptest.NewRequest(http.MethodGet, "/metadata", nil)
	w := httptest.NewRecorder()
	srv.handleMetadata(w, req)

	if w.Result().StatusCode != http.StatusBadRequest {
		t.Errorf("expected 400, got %d", w.Result().StatusCode)
	}
}

// --- Upload Tests ---

func TestHandleUpload_MethodNotAllowed(t *testing.T) {
	tmp := t.TempDir()
	srv := NewServer(filepath.Join(tmp, "config.json"))

	req := httptest.NewRequest(http.MethodGet, "/upload?bucket=b", nil)
	w := httptest.NewRecorder()
	srv.handleUpload(w, req)

	if w.Result().StatusCode != http.StatusMethodNotAllowed {
		t.Errorf("expected 405, got %d", w.Result().StatusCode)
	}
}

func TestHandleUpload_MissingBucket(t *testing.T) {
	tmp := t.TempDir()
	srv := NewServer(filepath.Join(tmp, "config.json"))

	req := httptest.NewRequest(http.MethodPost, "/upload", nil)
	w := httptest.NewRecorder()
	srv.handleUpload(w, req)

	if w.Result().StatusCode != http.StatusBadRequest {
		t.Errorf("expected 400, got %d", w.Result().StatusCode)
	}
}

// --- CORS Middleware Tests ---

func TestCORSMiddleware_Options(t *testing.T) {
	inner := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	handler := corsMiddleware(inner)

	req := httptest.NewRequest(http.MethodOptions, "/config", nil)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)

	if w.Result().StatusCode != http.StatusNoContent {
		t.Errorf("expected 204 for OPTIONS, got %d", w.Result().StatusCode)
	}
	if w.Header().Get("Access-Control-Allow-Origin") != "*" {
		t.Error("missing CORS origin header")
	}
}

func TestCORSMiddleware_PassThrough(t *testing.T) {
	inner := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTeapot)
	})
	handler := corsMiddleware(inner)

	req := httptest.NewRequest(http.MethodGet, "/config", nil)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)

	if w.Result().StatusCode != http.StatusTeapot {
		t.Errorf("expected 418 passthrough, got %d", w.Result().StatusCode)
	}
}

// --- DefaultConfigPath Test ---

func TestDefaultConfigPath(t *testing.T) {
	path := defaultConfigPath()
	if path == "" {
		t.Error("defaultConfigPath should not be empty")
	}
	if !bytes.Contains([]byte(path), []byte(".s3viewer.json")) {
		t.Errorf("expected .s3viewer.json in path, got %s", path)
	}
}
