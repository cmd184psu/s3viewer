// ui.ts - UI rendering helpers (no imports/exports; shares global IIFE scope)

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

function formatDate(iso: string): string {
  if (!iso) return '\u2014';
  try { return new Date(iso).toLocaleString(); }
  catch { return iso; }
}

function getFileIcon(key: string, isPrefix: boolean): string {
  if (isPrefix) return '\uD83D\uDCC1';
  const ext = (key.split('.').pop() ?? '').toLowerCase();
  const m: Record<string, string> = {
    png:'\uD83D\uDDBC\uFE0F', jpg:'\uD83D\uDDBC\uFE0F', jpeg:'\uD83D\uDDBC\uFE0F',
    gif:'\uD83D\uDDBC\uFE0F', svg:'\uD83D\uDDBC\uFE0F', webp:'\uD83D\uDDBC\uFE0F',
    pdf:'\uD83D\uDCC4', txt:'\uD83D\uDCDD', md:'\uD83D\uDCDD',
    json:'\uD83D\uDCCB', xml:'\uD83D\uDCCB', yaml:'\uD83D\uDCCB', yml:'\uD83D\uDCCB',
    zip:'\uD83D\uDDDC\uFE0F', gz:'\uD83D\uDDDC\uFE0F', tar:'\uD83D\uDDDC\uFE0F',
    mp4:'\uD83C\uDFAC', avi:'\uD83C\uDFAC', mov:'\uD83C\uDFAC', mkv:'\uD83C\uDFAC',
    mp3:'\uD83C\uDFB5', wav:'\uD83C\uDFB5', flac:'\uD83C\uDFB5',
    js:'\u2699\uFE0F', ts:'\u2699\uFE0F', go:'\u2699\uFE0F', py:'\u2699\uFE0F', sh:'\u2699\uFE0F',
    csv:'\uD83D\uDCCA', xlsx:'\uD83D\uDCCA', xls:'\uD83D\uDCCA',
    html:'\uD83C\uDF10', css:'\uD83C\uDFA8',
  };
  return m[ext] ?? '\uD83D\uDCE6';
}

function escapeHtml(s: string): string {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
          .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function escapeAttr(s: string): string {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
          .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function renderBucketList(state: AppState): string {
  if (state.buckets.length === 0)
    return '<div class="empty-state">No buckets found</div>';
  return state.buckets.map((b: BucketInfo) => `
    <div class="bucket-item ${state.currentBucket === b.name ? 'active' : ''}"
         data-bucket="${escapeAttr(b.name)}" title="${escapeAttr(b.name)}">
      <span class="bucket-icon">\uD83E\uDEA3</span>
      <span class="bucket-name">${escapeHtml(b.name)}</span>
    </div>`).join('');
}

function renderBreadcrumb(bucket: string | null, prefix: string): string {
  if (!bucket) return '<span class="crumb root">/ root</span>';
  const parts: string[] = [];
  parts.push(`<span class="crumb bucket" data-prefix="" data-bucket="${escapeAttr(bucket)}">\uD83E\uDEA3 ${escapeHtml(bucket)}</span>`);
  if (prefix) {
    const segments = prefix.split('/').filter(Boolean);
    let acc = '';
    segments.forEach((seg: string, i: number) => {
      acc += seg + '/';
      const last = i === segments.length - 1;
      parts.push(`<span class="crumb-sep">\u203A</span><span class="crumb ${last ? 'current' : ''}" data-prefix="${escapeAttr(acc)}" data-bucket="${escapeAttr(bucket)}">${escapeHtml(seg)}</span>`);
    });
  }
  return parts.join('');
}

function renderObjectList(state: AppState): string {
  const { objects, currentPrefix } = state;
  if (objects.length === 0)
    return '<div class="empty-state">This location is empty</div>';
  const sorted = [
    ...objects.filter((o: ObjectInfo) => o.is_prefix),
    ...objects.filter((o: ObjectInfo) => !o.is_prefix),
  ];
  return sorted.map((obj: ObjectInfo) => {
    const displayKey = obj.key.replace(currentPrefix, '').replace(/\/$/, '');
    const icon = getFileIcon(obj.key, obj.is_prefix);
    const sel = state.selectedObject?.key === obj.key;
    return `
      <div class="object-row ${sel ? 'selected' : ''} ${obj.is_prefix ? 'is-folder' : ''}"
           data-key="${escapeAttr(obj.key)}" data-is-prefix="${obj.is_prefix}">
        <span class="obj-icon">${icon}</span>
        <span class="obj-name" title="${escapeAttr(obj.key)}">${escapeHtml(displayKey || obj.key)}</span>
        <span class="obj-size">${obj.is_prefix ? '\u2014' : formatBytes(obj.size)}</span>
        <span class="obj-date">${obj.is_prefix ? '\u2014' : formatDate(obj.last_modified)}</span>
        <span class="obj-actions">${!obj.is_prefix ? `
          <button class="btn-icon download-btn" data-key="${escapeAttr(obj.key)}" title="Download">\u2B07\uFE0F</button>
          <button class="btn-icon delete-btn"   data-key="${escapeAttr(obj.key)}" title="Delete">\uD83D\uDDD1\uFE0F</button>
        ` : ''}</span>
      </div>`;
  }).join('');
}

function renderMetadataPanel(meta: ObjectMetadata | null, obj: ObjectInfo | null): string {
  if (!meta && !obj)
    return '<div class="meta-placeholder">Click an object to view details</div>';
  if (!meta)
    return '<div class="meta-loading"><div class="spinner"></div> Loading metadata\u2026</div>';
  const filename = meta.key.split('/').pop() ?? meta.key;
  const userRows = Object.entries(meta.user_metadata ?? {})
    .map(([k, v]: [string, string]) =>
      `<tr><td class="meta-key">${escapeHtml(k)}</td><td class="meta-val">${escapeHtml(v)}</td></tr>`)
    .join('');
  return `
    <div class="meta-header">
      <span class="meta-icon">${getFileIcon(meta.key, false)}</span>
      <span class="meta-filename" title="${escapeAttr(meta.key)}">${escapeHtml(filename)}</span>
    </div>
    <table class="meta-table">
      <tr><td class="meta-key">Size</td><td class="meta-val">${formatBytes(meta.size)}</td></tr>
      <tr><td class="meta-key">Modified</td><td class="meta-val">${formatDate(meta.last_modified)}</td></tr>
      <tr><td class="meta-key">Content Type</td><td class="meta-val">${escapeHtml(meta.content_type ?? '\u2014')}</td></tr>
      <tr><td class="meta-key">ETag</td><td class="meta-val meta-mono">${escapeHtml(meta.etag ?? '\u2014')}</td></tr>
      <tr><td class="meta-key">Storage Class</td><td class="meta-val">${escapeHtml(meta.storage_class ?? 'STANDARD')}</td></tr>
      <tr><td class="meta-key">Full Path</td><td class="meta-val meta-mono small">${escapeHtml(meta.key)}</td></tr>
      ${userRows}
    </table>
    <div class="meta-actions">
      <button class="btn-primary" id="download-meta-btn" data-key="${escapeAttr(meta.key)}">\u2B07\uFE0F Download</button>
      <button class="btn-danger"  id="delete-meta-btn"   data-key="${escapeAttr(meta.key)}">\uD83D\uDDD1\uFE0F Delete</button>
    </div>`;
}

function showToast(msg: string, type: 'success' | 'error' | 'info' = 'info'): void {
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.textContent = msg;
  document.getElementById('toast-container')?.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}
