// app.ts - Main application controller (no imports; shares global IIFE scope)

const state: AppState = {
  config: { access_key: '', secret_key: '', region: 'us-east-1', endpoint: '' },
  buckets: [], currentBucket: null, currentPrefix: '',
  objects: [], selectedObject: null, metadata: null,
  error: null, loading: false, sidebarOpen: false,
};

const $el = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;

// ---- Render ----
function render(): void {
  $el('bucket-list').innerHTML     = renderBucketList(state);
  $el('breadcrumb').innerHTML      = renderBreadcrumb(state.currentBucket, state.currentPrefix);
  $el('object-list').innerHTML     = renderObjectList(state);
  $el('meta-panel').innerHTML      = renderMetadataPanel(state.metadata, state.selectedObject);
  $el('upload-area').style.display = state.currentBucket ? 'block' : 'none';

  if (state.error) {
    $el('error-banner').innerHTML     = `<div class="error-box">\u26A0\uFE0F ${state.error}</div>`;
    $el('error-banner').style.display = 'block';
  } else {
    $el('error-banner').style.display = 'none';
  }
  ($el('loading-bar') as HTMLElement).style.opacity = state.loading ? '1' : '0';

  bindObjectEvents();
  bindBucketEvents();
  bindBreadcrumbEvents();
  bindMetaEvents();
}

// ---- Buckets ----
function loadBuckets(): void {
  state.loading = true; state.error = null; state.buckets = []; render();
  createSSEBuckets(
    (buckets: BucketInfo[]) => {
      state.buckets = buckets;
      state.loading = false;
      if (buckets.length === 0)
        state.error = 'No buckets found. Check credentials and permissions.';
      render();
    },
    (err: string) => { state.error = err; state.loading = false; render(); }
  );
}

function selectBucket(name: string): void {
  state.currentBucket = name; state.currentPrefix = '';
  state.objects = []; state.selectedObject = null; state.metadata = null;
  loadObjects(); closeSidebar();
}

function loadObjects(): void {
  if (!state.currentBucket) return;
  state.loading = true; state.error = null; render();
  createSSEList(
    state.currentBucket, state.currentPrefix,
    (objects: ObjectInfo[]) => { state.objects = objects; state.loading = false; render(); },
    (err: string)           => { state.error = err; state.loading = false; render(); }
  );
}

// ---- Objects ----
async function handleObjectClick(key: string, isPrefix: boolean): Promise<void> {
  if (isPrefix) {
    state.currentPrefix = key; state.selectedObject = null; state.metadata = null;
    loadObjects(); return;
  }
  state.selectedObject = state.objects.find(o => o.key === key) ?? null;
  state.metadata = null; render();
  try {
    state.metadata = await fetchMetadata(state.currentBucket!, key);
    render();
  } catch (err: unknown) {
    showToast((err instanceof Error ? err.message : String(err)) || 'Failed to load metadata', 'error');
  }
}

async function handleDelete(key: string): Promise<void> {
  if (!state.currentBucket) return;
  if (!confirm(`Delete "${key}"?\n\nThis cannot be undone.`)) return;
  try {
    await deleteObject(state.currentBucket, key);
    showToast('Object deleted', 'success');
    if (state.selectedObject?.key === key) { state.selectedObject = null; state.metadata = null; }
    loadObjects();
  } catch (err: unknown) {
    showToast((err instanceof Error ? err.message : String(err)) || 'Delete failed', 'error');
  }
}

function handleDownload(key: string): void {
  if (!state.currentBucket) return;
  window.location.href = `/download?${new URLSearchParams({ bucket: state.currentBucket, key })}`;
}

// ---- Upload ----
async function handleUpload(): Promise<void> {
  if (!state.currentBucket) { showToast('Select a bucket first', 'error'); return; }
  const input   = $el('upload-input') as HTMLInputElement;
  const file    = input.files?.[0];
  if (!file) { showToast('Select a file to upload', 'error'); return; }

  const btn      = $el('upload-btn') as HTMLButtonElement;
  const progress = $el('upload-progress') as HTMLProgressElement;
  const status   = $el('upload-status');
  btn.disabled = true; progress.style.display = 'block'; status.textContent = 'Uploading\u2026';

  try {
    await uploadFile(state.currentBucket, state.currentPrefix, file, (pct: number) => {
      progress.value = pct; status.textContent = `${pct}%`;
    });
    showToast(`Uploaded ${file.name}`, 'success');
    input.value = ''; progress.style.display = 'none'; status.textContent = '';
    loadObjects();
  } catch (err: unknown) {
    showToast((err instanceof Error ? err.message : String(err)) || 'Upload failed', 'error');
    progress.style.display = 'none'; status.textContent = '';
  } finally {
    btn.disabled = false;
  }
}

// ---- Config ----
function fillConfigForm(): void {
  ($el('cfg-access-key') as HTMLInputElement).value = state.config.access_key;
  ($el('cfg-secret-key') as HTMLInputElement).value = state.config.secret_key;
  ($el('cfg-region')     as HTMLInputElement).value = state.config.region;
  ($el('cfg-endpoint')   as HTMLInputElement).value = state.config.endpoint;
}

async function handleSaveConfig(): Promise<void> {
  const cfg: S3Config = {
    access_key: ($el('cfg-access-key') as HTMLInputElement).value.trim(),
    secret_key:  ($el('cfg-secret-key') as HTMLInputElement).value.trim(),
    region:      ($el('cfg-region')     as HTMLInputElement).value.trim() || 'us-east-1',
    endpoint:    ($el('cfg-endpoint')   as HTMLInputElement).value.trim(),
  };
  try {
    await saveConfig(cfg); state.config = cfg;
    showToast('Configuration saved', 'success');
  } catch (err: unknown) {
    showToast((err instanceof Error ? err.message : String(err)) || 'Failed to save', 'error');
  }
}

// ---- Sidebar ----
function openSidebar(): void {
  $el('sidebar').classList.add('open');
  $el('sidebar-overlay').classList.add('visible');
  $el('hamburger-btn').classList.add('active');
}
function closeSidebar(): void {
  $el('sidebar').classList.remove('open');
  $el('sidebar-overlay').classList.remove('visible');
  $el('hamburger-btn').classList.remove('active');
}

// ---- Event binding (called after each render) ----
function bindBucketEvents(): void {
  document.querySelectorAll('.bucket-item').forEach(el => {
    el.addEventListener('click', () => selectBucket((el as HTMLElement).dataset.bucket!));
  });
}

function bindObjectEvents(): void {
  document.querySelectorAll('.object-row').forEach(el => {
    const h = el as HTMLElement;
    const key = h.dataset.key!;
    const isPrefix = h.dataset.isPrefix === 'true';
    h.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.classList.contains('delete-btn') || t.classList.contains('download-btn')) return;
      void handleObjectClick(key, isPrefix);
    });
    h.querySelector('.delete-btn')?.addEventListener('click',   (e) => { e.stopPropagation(); void handleDelete(key); });
    h.querySelector('.download-btn')?.addEventListener('click', (e) => { e.stopPropagation(); handleDownload(key); });
  });
}

function bindBreadcrumbEvents(): void {
  document.querySelectorAll('.crumb[data-prefix]').forEach(el => {
    el.addEventListener('click', () => {
      const h = el as HTMLElement;
      state.currentBucket = h.dataset.bucket!;
      state.currentPrefix = h.dataset.prefix!;
      state.selectedObject = null; state.metadata = null;
      loadObjects();
    });
  });
}

function bindMetaEvents(): void {
  document.getElementById('download-meta-btn')?.addEventListener('click', (e) => {
    handleDownload((e.target as HTMLElement).dataset.key!);
  });
  document.getElementById('delete-meta-btn')?.addEventListener('click', (e) => {
    void handleDelete((e.target as HTMLElement).dataset.key!);
  });
}

// ---- Drag & drop ----
function setupDragDrop(): void {
  const drop   = $el('upload-drop');
  const input  = $el('upload-input') as HTMLInputElement;
  const status = $el('upload-status');
  drop.addEventListener('dragover',  (e) => { e.preventDefault(); drop.classList.add('dragover'); });
  drop.addEventListener('dragleave', ()  => drop.classList.remove('dragover'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault(); drop.classList.remove('dragover');
    const file = (e as DragEvent).dataTransfer?.files[0];
    if (file) {
      const dt = new DataTransfer(); dt.items.add(file);
      input.files = dt.files;
      status.textContent = `Selected: ${file.name} (${formatBytes(file.size)})`;
    }
  });
}

// ---- Init ----
async function init(): Promise<void> {
  try { state.config = await fetchConfig(); fillConfigForm(); }
  catch { fillConfigForm(); }

  $el('hamburger-btn').addEventListener('click', () =>
    $el('sidebar').classList.contains('open') ? closeSidebar() : openSidebar()
  );
  $el('sidebar-overlay').addEventListener('click', closeSidebar);
  $el('cfg-save-btn').addEventListener('click',    () => void handleSaveConfig());
  $el('cfg-refresh-btn').addEventListener('click', () => { closeSidebar(); loadBuckets(); });
  $el('upload-btn').addEventListener('click',      () => void handleUpload());

  const uploadInput = $el('upload-input') as HTMLInputElement;
  uploadInput.addEventListener('change', () => {
    const f = uploadInput.files?.[0];
    if (f) $el('upload-status').textContent = `Selected: ${f.name} (${formatBytes(f.size)})`;
  });

  setupDragDrop();
  render();

  if (state.config.access_key && state.config.secret_key) {
    loadBuckets();
  } else {
    state.error = 'Configure your credentials using the \u2630 menu to get started.';
    render();
  }
}

document.addEventListener('DOMContentLoaded', () => void init());
