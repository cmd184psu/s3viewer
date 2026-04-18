// tests.ts - Frontend unit tests
// Runs under Node via commonjs. Inlines the pure functions under test
// so we don't need module exports in the main sources.

// ── inline copies of pure functions from ui.ts ──────────────────────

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

// ── test harness ────────────────────────────────────────────────────

interface TR { name: string; passed: boolean; error?: string }
const results: TR[] = [];

function test(name: string, fn: () => void): void {
  try { fn(); results.push({ name, passed: true }); }
  catch (e: unknown) { results.push({ name, passed: false, error: e instanceof Error ? e.message : String(e) }); }
}
function eq<T>(a: T, b: T): void {
  if (a !== b) throw new Error(`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}
function has(s: string, sub: string): void {
  if (!s.includes(sub)) throw new Error(`expected to contain "${sub}"`);
}
function hasNot(s: string, sub: string): void {
  if (s.includes(sub)) throw new Error(`expected NOT to contain "${sub}"`);
}

// ── tests ────────────────────────────────────────────────────────────

test('formatBytes 0',      () => eq(formatBytes(0),         '0 B'));
test('formatBytes 512',    () => eq(formatBytes(512),        '512.0 B'));
test('formatBytes 1 KB',   () => eq(formatBytes(1024),       '1.0 KB'));
test('formatBytes 1 MB',   () => eq(formatBytes(1048576),    '1.0 MB'));
test('formatBytes 1 GB',   () => eq(formatBytes(1073741824), '1.0 GB'));
test('formatBytes 1.5 MB', () => eq(formatBytes(1572864),    '1.5 MB'));

test('formatDate empty',        () => eq(formatDate(''), '\u2014'));
test('formatDate valid ISO',    () => { const r = formatDate('2024-01-15T10:30:00Z'); eq(r !== '\u2014', true); });
test('formatDate invalid',      () => eq(typeof formatDate('bad'), 'string'));

test('icon folder',     () => eq(getFileIcon('x/', true),      '\uD83D\uDCC1'));
test('icon png',        () => eq(getFileIcon('a.png',  false), '\uD83D\uDDBC\uFE0F'));
test('icon pdf',        () => eq(getFileIcon('a.pdf',  false), '\uD83D\uDCC4'));
test('icon zip',        () => eq(getFileIcon('a.zip',  false), '\uD83D\uDDDC\uFE0F'));
test('icon mp4',        () => eq(getFileIcon('a.mp4',  false), '\uD83C\uDFAC'));
test('icon mp3',        () => eq(getFileIcon('a.mp3',  false), '\uD83C\uDFB5'));
test('icon json',       () => eq(getFileIcon('a.json', false), '\uD83D\uDCCB'));
test('icon go',         () => eq(getFileIcon('a.go',   false), '\u2699\uFE0F'));
test('icon unknown',    () => eq(getFileIcon('a.xyz',  false), '\uD83D\uDCE6'));
test('icon no ext',     () => eq(getFileIcon('Makefile',false),'\uD83D\uDCE6'));

test('bc no bucket',    () => has(renderBreadcrumb(null,''), 'root'));
test('bc bucket name',  () => has(renderBreadcrumb('my-bucket',''), 'my-bucket'));
test('bc prefix segs',  () => { const h = renderBreadcrumb('b','a/c/'); has(h,'a'); has(h,'c'); });
test('bc no sep empty', () => hasNot(renderBreadcrumb('b',''), '\u203A'));
test('bc xss bucket',   () => hasNot(renderBreadcrumb('<script>x</script>',''), '<script>'));
test('bc xss prefix',   () => hasNot(renderBreadcrumb('b','<img onerror=x>/'), '<img onerror'));

// ── report ───────────────────────────────────────────────────────────

let passed = 0; let failed = 0;
console.log('\n=== Frontend Tests ===\n');
for (const r of results) {
  if (r.passed) { console.log(`  \u2705  ${r.name}`); passed++; }
  else          { console.log(`  \u274c  ${r.name}\n     ${r.error ?? ''}`); failed++; }
}
console.log(`\n  ${passed} passed, ${failed} failed\n`);
if (failed > 0) throw new Error(`${failed} test(s) failed`);
