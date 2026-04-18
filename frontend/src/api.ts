// api.ts - API communication layer (no imports/exports; shares global IIFE scope)

async function fetchConfig(): Promise<S3Config> {
  const res = await fetch('/config');
  if (!res.ok) throw new Error('Failed to load config');
  return res.json() as Promise<S3Config>;
}

async function saveConfig(cfg: S3Config): Promise<void> {
  const res = await fetch('/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cfg),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Unknown error' })) as { error?: string };
    throw new Error(err.error ?? 'Failed to save config');
  }
}

async function fetchMetadata(bucket: string, key: string): Promise<ObjectMetadata> {
  const params = new URLSearchParams({ bucket, key });
  const res = await fetch(`/metadata?${params}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Unknown error' })) as { error?: string };
    throw new Error(err.error ?? 'Failed to fetch metadata');
  }
  return res.json() as Promise<ObjectMetadata>;
}

async function deleteObject(bucket: string, key: string): Promise<void> {
  const params = new URLSearchParams({ bucket, key });
  const res = await fetch(`/delete?${params}`, { method: 'DELETE' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Unknown error' })) as { error?: string };
    throw new Error(err.error ?? 'Failed to delete object');
  }
}

async function uploadFile(
  bucket: string, prefix: string, file: File,
  onProgress?: (pct: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const params = new URLSearchParams({ bucket, prefix });
    const formData = new FormData();
    formData.append('file', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/upload?${params}`);
    if (onProgress) {
      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
      });
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { resolve(); return; }
      try { reject(new Error((JSON.parse(xhr.responseText) as { error?: string }).error ?? 'Upload failed')); }
      catch { reject(new Error('Upload failed')); }
    };
    xhr.onerror = () => reject(new Error('Network error during upload'));
    xhr.send(formData);
  });
}

function createSSEBuckets(
  onBuckets: (data: BucketInfo[]) => void,
  onError: (msg: string) => void
): EventSource {
  const es = new EventSource('/sse?action=buckets');
  es.onmessage = (e) => {
    try {
      const ev = JSON.parse(e.data as string) as { type: string; payload: unknown };
      if (ev.type === 'buckets') { onBuckets(ev.payload as BucketInfo[]); es.close(); }
      else if (ev.type === 'error') { onError(ev.payload as string); es.close(); }
    } catch { onError('Parse error'); es.close(); }
  };
  es.onerror = () => { onError('Connection error'); es.close(); };
  return es;
}

function createSSEList(
  bucket: string, prefix: string,
  onList: (data: ObjectInfo[]) => void,
  onError: (msg: string) => void
): EventSource {
  const params = new URLSearchParams({ action: 'list', bucket, prefix });
  const es = new EventSource(`/sse?${params}`);
  es.onmessage = (e) => {
    try {
      const ev = JSON.parse(e.data as string) as { type: string; payload: unknown };
      if (ev.type === 'list') { onList(ev.payload as ObjectInfo[]); es.close(); }
      else if (ev.type === 'error') { onError(ev.payload as string); es.close(); }
    } catch { onError('Parse error'); es.close(); }
  };
  es.onerror = () => { onError('Connection error'); es.close(); };
  return es;
}
