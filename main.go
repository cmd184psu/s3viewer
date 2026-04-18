package main

import (
	"context"
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

//go:embed frontend/dist
var frontendFS embed.FS

// Config holds S3 connection settings
type Config struct {
	AccessKey string `json:"access_key"`
	SecretKey string `json:"secret_key"`
	Region    string `json:"region"`
	Endpoint  string `json:"endpoint"`
}

// SSEEvent represents a server-sent event payload
type SSEEvent struct {
	Type    string      `json:"type"`
	Payload interface{} `json:"payload"`
}

// BucketInfo represents a bucket listing result
type BucketInfo struct {
	Name         string `json:"name"`
	CreationDate string `json:"creation_date"`
}

// ObjectInfo represents an S3 object
type ObjectInfo struct {
	Key          string `json:"key"`
	Size         int64  `json:"size"`
	LastModified string `json:"last_modified"`
	ETag         string `json:"etag"`
	StorageClass string `json:"storage_class"`
	IsPrefix     bool   `json:"is_prefix"`
}

// ObjectMetadata holds detailed metadata for a single object
type ObjectMetadata struct {
	Key          string            `json:"key"`
	Size         int64             `json:"size"`
	LastModified string            `json:"last_modified"`
	ETag         string            `json:"etag"`
	ContentType  string            `json:"content_type"`
	StorageClass string            `json:"storage_class"`
	UserMetadata map[string]string `json:"user_metadata"`
}

// Server holds the application state
type Server struct {
	configPath string
	config     *Config
}

// NewServer creates a new server instance
func NewServer(configPath string) *Server {
	s := &Server{configPath: configPath}
	s.config = s.loadConfig()
	return s
}

// loadConfig reads the config from disk, returns empty config if missing
func (s *Server) loadConfig() *Config {
	cfg := &Config{Region: "us-east-1"}
	data, err := os.ReadFile(s.configPath)
	if err != nil {
		return cfg
	}
	if err := json.Unmarshal(data, cfg); err != nil {
		log.Printf("Failed to parse config: %v", err)
		return cfg
	}
	return cfg
}

// saveConfig writes the config to disk
func (s *Server) saveConfig(cfg *Config) error {
	dir := filepath.Dir(s.configPath)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return fmt.Errorf("mkdir: %w", err)
	}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(s.configPath, data, 0600)
}

// newS3Client builds an S3 client from the current config
func (s *Server) newS3Client(ctx context.Context) (*s3.Client, error) {
	if s.config.AccessKey == "" || s.config.SecretKey == "" {
		return nil, fmt.Errorf("access key and secret key are required")
	}

	optFns := []func(*awsconfig.LoadOptions) error{
		awsconfig.WithCredentialsProvider(
			credentials.NewStaticCredentialsProvider(s.config.AccessKey, s.config.SecretKey, ""),
		),
		awsconfig.WithRegion(s.config.Region),
	}

	awsCfg, err := awsconfig.LoadDefaultConfig(ctx, optFns...)
	if err != nil {
		return nil, fmt.Errorf("aws config: %w", err)
	}

	clientOpts := []func(*s3.Options){}
	if s.config.Endpoint != "" {
		clientOpts = append(clientOpts, func(o *s3.Options) {
			o.BaseEndpoint = aws.String(s.config.Endpoint)
			o.UsePathStyle = true
		})
	}

	return s3.NewFromConfig(awsCfg, clientOpts...), nil
}

// handleConfig handles GET and POST for /config
func (s *Server) handleConfig(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	switch r.Method {
	case http.MethodGet:
		json.NewEncoder(w).Encode(s.config)
	case http.MethodPost:
		var cfg Config
		if err := json.NewDecoder(r.Body).Decode(&cfg); err != nil {
			http.Error(w, `{"error":"invalid JSON"}`, http.StatusBadRequest)
			return
		}
		s.config = &cfg
		if err := s.saveConfig(&cfg); err != nil {
			http.Error(w, fmt.Sprintf(`{"error":%q}`, err.Error()), http.StatusInternalServerError)
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	default:
		http.Error(w, `{"error":"method not allowed"}`, http.StatusMethodNotAllowed)
	}
}

// writeSSE writes a single SSE event to the response writer
func writeSSE(w http.ResponseWriter, event SSEEvent) {
	data, _ := json.Marshal(event)
	fmt.Fprintf(w, "data: %s\n\n", data)
	if f, ok := w.(http.Flusher); ok {
		f.Flush()
	}
}

// handleSSE handles /sse?bucket=...&prefix=...
func (s *Server) handleSSE(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming not supported", http.StatusInternalServerError)
		return
	}
	_ = flusher

	bucket := r.URL.Query().Get("bucket")
	prefix := r.URL.Query().Get("prefix")
	action := r.URL.Query().Get("action")
	if action == "" {
		action = "list"
	}

	ctx := r.Context()

	// List buckets
	if action == "buckets" {
		client, err := s.newS3Client(ctx)
		if err != nil {
			writeSSE(w, SSEEvent{Type: "error", Payload: err.Error()})
			return
		}
		result, err := client.ListBuckets(ctx, &s3.ListBucketsInput{})
		if err != nil {
			writeSSE(w, SSEEvent{Type: "error", Payload: err.Error()})
			return
		}
		buckets := make([]BucketInfo, 0, len(result.Buckets))
		for _, b := range result.Buckets {
			created := ""
			if b.CreationDate != nil {
				created = b.CreationDate.Format(time.RFC3339)
			}
			buckets = append(buckets, BucketInfo{
				Name:         aws.ToString(b.Name),
				CreationDate: created,
			})
		}
		writeSSE(w, SSEEvent{Type: "buckets", Payload: buckets})
		return
	}

	// List objects in bucket
	if action == "list" && bucket != "" {
		client, err := s.newS3Client(ctx)
		if err != nil {
			writeSSE(w, SSEEvent{Type: "error", Payload: err.Error()})
			return
		}

		paginator := s3.NewListObjectsV2Paginator(client, &s3.ListObjectsV2Input{
			Bucket:    aws.String(bucket),
			Prefix:    aws.String(prefix),
			Delimiter: aws.String("/"),
		})

		var objects []ObjectInfo
		for paginator.HasMorePages() {
			page, err := paginator.NextPage(ctx)
			if err != nil {
				writeSSE(w, SSEEvent{Type: "error", Payload: err.Error()})
				return
			}
			for _, cp := range page.CommonPrefixes {
				objects = append(objects, ObjectInfo{
					Key:      aws.ToString(cp.Prefix),
					IsPrefix: true,
				})
			}
			for _, obj := range page.Contents {
				sc := ""
				if obj.StorageClass != "" {
					sc = string(obj.StorageClass)
				}
				lm := ""
				if obj.LastModified != nil {
					lm = obj.LastModified.Format(time.RFC3339)
				}
				objects = append(objects, ObjectInfo{
					Key:          aws.ToString(obj.Key),
					Size:         aws.ToInt64(obj.Size),
					LastModified: lm,
					ETag:         strings.Trim(aws.ToString(obj.ETag), `"`),
					StorageClass: sc,
					IsPrefix:     false,
				})
			}
		}
		writeSSE(w, SSEEvent{Type: "list", Payload: objects})
		return
	}

	writeSSE(w, SSEEvent{Type: "error", Payload: "unknown action or missing bucket"})
}

// handleMetadata handles GET /metadata?bucket=...&key=...
func (s *Server) handleMetadata(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	bucket := r.URL.Query().Get("bucket")
	key := r.URL.Query().Get("key")
	if bucket == "" || key == "" {
		http.Error(w, `{"error":"bucket and key required"}`, http.StatusBadRequest)
		return
	}

	ctx := r.Context()
	client, err := s.newS3Client(ctx)
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"error":%q}`, err.Error()), http.StatusInternalServerError)
		return
	}

	result, err := client.HeadObject(ctx, &s3.HeadObjectInput{
		Bucket: aws.String(bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"error":%q}`, err.Error()), http.StatusInternalServerError)
		return
	}

	sc := ""
	if result.StorageClass != "" {
		sc = string(result.StorageClass)
	}
	lm := ""
	if result.LastModified != nil {
		lm = result.LastModified.Format(time.RFC3339)
	}

	userMeta := make(map[string]string)
	for k, v := range result.Metadata {
		userMeta[k] = v
	}

	meta := ObjectMetadata{
		Key:          key,
		Size:         aws.ToInt64(result.ContentLength),
		LastModified: lm,
		ETag:         strings.Trim(aws.ToString(result.ETag), `"`),
		ContentType:  aws.ToString(result.ContentType),
		StorageClass: sc,
		UserMetadata: userMeta,
	}
	json.NewEncoder(w).Encode(meta)
}

// handleDelete handles DELETE /delete?bucket=...&key=...
func (s *Server) handleDelete(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodDelete {
		http.Error(w, `{"error":"DELETE required"}`, http.StatusMethodNotAllowed)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	bucket := r.URL.Query().Get("bucket")
	key := r.URL.Query().Get("key")
	if bucket == "" || key == "" {
		http.Error(w, `{"error":"bucket and key required"}`, http.StatusBadRequest)
		return
	}

	ctx := r.Context()
	client, err := s.newS3Client(ctx)
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"error":%q}`, err.Error()), http.StatusInternalServerError)
		return
	}

	_, err = client.DeleteObject(ctx, &s3.DeleteObjectInput{
		Bucket: aws.String(bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"error":%q}`, err.Error()), http.StatusInternalServerError)
		return
	}
	json.NewEncoder(w).Encode(map[string]string{"status": "deleted"})
}

// handleUpload handles POST /upload?bucket=...&prefix=...
func (s *Server) handleUpload(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, `{"error":"POST required"}`, http.StatusMethodNotAllowed)
		return
	}
	w.Header().Set("Content-Type", "application/json")

	bucket := r.URL.Query().Get("bucket")
	prefix := r.URL.Query().Get("prefix")
	if bucket == "" {
		http.Error(w, `{"error":"bucket required"}`, http.StatusBadRequest)
		return
	}

	if err := r.ParseMultipartForm(512 << 20); err != nil {
		http.Error(w, fmt.Sprintf(`{"error":%q}`, err.Error()), http.StatusBadRequest)
		return
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"error":%q}`, err.Error()), http.StatusBadRequest)
		return
	}
	defer file.Close()

	key := prefix + header.Filename
	contentType := header.Header.Get("Content-Type")
	if contentType == "" {
		contentType = mime.TypeByExtension(filepath.Ext(header.Filename))
	}
	if contentType == "" {
		contentType = "application/octet-stream"
	}

	ctx := r.Context()
	client, err := s.newS3Client(ctx)
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"error":%q}`, err.Error()), http.StatusInternalServerError)
		return
	}

	_, err = client.PutObject(ctx, &s3.PutObjectInput{
		Bucket:      aws.String(bucket),
		Key:         aws.String(key),
		Body:        file,
		ContentType: aws.String(contentType),
	})
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"error":%q}`, err.Error()), http.StatusInternalServerError)
		return
	}

	json.NewEncoder(w).Encode(map[string]string{"status": "uploaded", "key": key})
}

// handleDownload handles GET /download?bucket=...&key=...
func (s *Server) handleDownload(w http.ResponseWriter, r *http.Request) {
	bucket := r.URL.Query().Get("bucket")
	key := r.URL.Query().Get("key")
	if bucket == "" || key == "" {
		http.Error(w, "bucket and key required", http.StatusBadRequest)
		return
	}

	ctx := r.Context()
	client, err := s.newS3Client(ctx)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	result, err := client.GetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer result.Body.Close()

	filename := filepath.Base(key)
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename=%q`, filename))
	if result.ContentType != nil {
		w.Header().Set("Content-Type", *result.ContentType)
	}
	io.Copy(w, result.Body)
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func defaultConfigPath() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return ".s3viewer.json"
	}
	return filepath.Join(home, ".s3viewer.json")
}

func main() {
	configPath := flag.String("c", defaultConfigPath(), "path to config file")
	addr := flag.String("addr", ":8181", "listen address")
	flag.Parse()

	srv := NewServer(*configPath)

	mux := http.NewServeMux()

	// API routes
	mux.HandleFunc("/config", srv.handleConfig)
	mux.HandleFunc("/sse", srv.handleSSE)
	mux.HandleFunc("/metadata", srv.handleMetadata)
	mux.HandleFunc("/delete", srv.handleDelete)
	mux.HandleFunc("/upload", srv.handleUpload)
	mux.HandleFunc("/download", srv.handleDownload)

	// Embedded frontend
	distFS, err := fs.Sub(frontendFS, "frontend/dist")
	if err != nil {
		log.Fatalf("frontend embed error: %v", err)
	}
	fileServer := http.FileServer(http.FS(distFS))
	mux.Handle("/", fileServer)

	handler := corsMiddleware(mux)
	log.Printf("s3viewer listening on %s, config: %s", *addr, *configPath)
	if err := http.ListenAndServe(*addr, handler); err != nil {
		log.Fatal(err)
	}
}
