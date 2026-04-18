// types.ts - Shared type definitions (global scope within IIFE bundle)

interface S3Config {
  access_key: string;
  secret_key: string;
  region: string;
  endpoint: string;
}

interface BucketInfo {
  name: string;
  creation_date: string;
}

interface ObjectInfo {
  key: string;
  size: number;
  last_modified: string;
  etag: string;
  storage_class: string;
  is_prefix: boolean;
}

interface ObjectMetadata {
  key: string;
  size: number;
  last_modified: string;
  etag: string;
  content_type: string;
  storage_class: string;
  user_metadata: Record<string, string>;
}

interface SSEEvent {
  type: 'buckets' | 'list' | 'error' | 'progress';
  payload: BucketInfo[] | ObjectInfo[] | string;
}

interface AppState {
  config: S3Config;
  buckets: BucketInfo[];
  currentBucket: string | null;
  currentPrefix: string;
  objects: ObjectInfo[];
  selectedObject: ObjectInfo | null;
  metadata: ObjectMetadata | null;
  error: string | null;
  loading: boolean;
  sidebarOpen: boolean;
}
