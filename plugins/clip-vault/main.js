/// <reference path="../../sdk/deskglaze.d.ts" />
'use strict';

const t = (zh, en) => /^zh\b/i.test(desk.lang || 'zh') ? zh : en;
const ICON = 'E77F', PIN = 'E718', NOTE = 'E70B';
const MAX_BYTES = 650000, MAX_SNIPPETS = 60, MAX_CHARS = 6000, READ_CAP = 32000;
// Bound temporary output from repeated {clip} slots or deeply nested JSON.
const MAX_OUTPUT_UNITS = 1024 * 1024;
const TABS = [t('历史', 'History'), t('置顶', 'Pinned'), t('常用短语', 'Snippets')];
const PLAIN = t('剪贴板去格式纯文本', 'Strip Formatting (Plain Text)');
const TOOLS = {
  trim_lines: t('整理空白 / 合并单行', 'Trim & Compact'),
  case_toggle: t('大小写切换', 'Toggle Case'),
  format_json: t('JSON 格式化', 'Format JSON'),
  extract_links: t('提取链接 / 邮箱', 'Extract URLs / Emails'),
};
const ALL_TAGS = t('全部', 'All');
const DEFAULT_APPS = 'KeePass.exe, KeePassXC.exe, 1Password.exe, Bitwarden.exe';
const CLEAR = t('清空未置顶历史', 'Clear Unpinned History');
const FULL = t('空间已满，请先删除一些记录或短语', 'Storage full. Remove some clips or snippets.');
const BUSY = t('剪贴板繁忙，请稍后重试', 'Clipboard busy. Try again later.');
const disposers = [];
const activeWatchdogs = new Set();
let unloaded = false, panelOpen = false;
let tab = 0, filter = '', manage = false, deleting = false;
let scrollOffset = 0;
let editing = null, tagFilter = '', foregroundExe = '';
let notice = '', noticeTimer = null, islandTimer = null, clearTimer = null, clearUntil = 0;
let actions = Object.create(null);
let searchActions = Object.create(null);
let vault = { paused: false, history: [], snippets: [] };

let wall = Date.now(), elapsed = 0;
function nowMs() {
  if (typeof performance === 'object' && performance && typeof performance.now === 'function') return performance.now();
  const current = Date.now();
  elapsed += Math.max(0, current - wall);
  wall = current;
  return elapsed;
}

// Keep the original text for copying. Only labels pass through preview().
function limit(value, n) {
  if (typeof value !== 'string') return '';
  // The first n code points occupy at most 2n UTF-16 units.
  return value.length <= n ? value : Array.from(value.slice(0, 2 * n)).slice(0, n).join('');
}

function preview(value, n = 44) {
  const clean = value.replace(/\r\n|[\r\n\u2028\u2029]/g, ' ↵ ')
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
    .trim();
  if (!clean) return t('（不可见字符）', '(Invisible text)');
  const start = limit(clean, n);
  return start.length === clean.length ? clean : limit(start, n - 1) + '…';
}

function possibleSecret(text) {
  return /-----BEGIN [^\r\n]{0,96}PRIVATE KEY-----/i.test(text)
    || /(?:^|[^A-Za-z0-9_])(?:gh[pous]_|github_pat_|sk-(?:proj-|ant-)?|AIza|AKIA|ASIA|xox[bpar]-|glpat-|npm_)/.test(text)
    || /(?:^|[^A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/.test(text)
    || /\b(?:authorization["']?\s*:|bearer\s+\S{8,})/i.test(text);
}

function csv(value) {
  return value.toLowerCase().split(/[,，]/).map(s => s.trim()).filter(Boolean);
}

function ignoredApp() {
  return desk.settings.ignore_secret !== '0' && foregroundExe &&
    csv(desk.settings.ignore_apps ?? DEFAULT_APPS).includes(foregroundExe);
}

function onWindow({ exe }) {
  if (unloaded) return;
  foregroundExe = typeof exe === 'string' ? exe.split(/[\\/]/).pop().trim().toLowerCase() : '';
  // An earlier change may still be debouncing or waiting for a native read.
  if (ignoredApp()) cancelCapture();
}

function ignoredText(raw) {
  if (desk.settings.ignore_secret === '0') return false;
  if (possibleSecret(raw)) return true;
  const keywords = csv(desk.settings.ignore_keywords || '');
  if (!keywords.length) return false;
  const lower = raw.toLowerCase();
  return keywords.some(word => lower.includes(word));
}

// Host clipboard.readText truncates at 32,000 Unicode scalar values.
function atReadCap(text) {
  if (text.length < READ_CAP) return false;
  let n = 0;
  for (const _ of text) if (++n >= READ_CAP) return true;
  return false;
}

// QuickJS may lack TextEncoder. Count the serialized JSON, including escapes,
// commas and the storage key. JSON.stringify escapes lone surrogates.
function jsonBytes(value) {
  const json = JSON.stringify(value);
  let bytes = 0;
  for (let i = 0; i < json.length; i++) {
    const c = json.charCodeAt(i);
    if (c < 0x80) bytes++;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { bytes += 4; i++; }
    else bytes += 3;
  }
  return bytes;
}

function maxHistory() {
  const count = Number(desk.settings.max_history);
  return count === 50 || count === 80 ? count : 30;
}

function visibleLimit() {
  const count = Number(desk.settings.visible_history || 5);
  return Number.isFinite(count) ? Math.max(3, Math.min(20, Math.trunc(count))) : 5;
}

// Only evict from a candidate snapshot. A rejected insertion or failed write
// must not silently remove old clips or any protected item.
function save(changes, inserted) {
  const next = { ...vault, ...changes };
  const history = next.history = next.history.slice();
  // A pause or snippet import must not enforce a different count on restart.
  const max = changes.history ? maxHistory() : history.length;
  let bytes = jsonBytes({ vault: next });
  for (let i = history.length - 1; i >= 0 && (history.length > max || bytes > MAX_BYTES); i--) {
    if (history[i].pinned) continue;
    if (history[i] === inserted) return flash(FULL);
    bytes -= jsonBytes(history[i]) + (history.length > 1 ? 1 : 0);
    history.splice(i, 1);
  }
  // Lowering the count limit never deletes pins, even when pins alone exceed it.
  if (bytes > MAX_BYTES) return flash(FULL);
  try {
    desk.storage.set('vault', next);
  } catch {
    return flash(t('本地保存失败', 'Could not save locally'));
  }
  if (changes.history || history.length !== vault.history.length) disarmClear();
  vault = next;
  return true;
}

function restore() {
  // Loading a vault never prunes or rewrites stored history.
  const data = desk.storage.get('vault', null);
  if (!data || typeof data !== 'object') return;
  const history = [], snippets = [];
  if (Array.isArray(data.history)) {
    for (const item of data.history) {
      const text = limit(item && item.text, MAX_CHARS);
      if (text.trim()) history.push({ text, pinned: item.pinned === true, at: Number.isFinite(item.at) ? item.at : 0 });
      if (history.length === 80) break;
    }
  }
  if (Array.isArray(data.snippets)) {
    for (const item of data.snippets) {
      const text = limit(item && item.text, MAX_CHARS);
      if (text.trim()) snippets.push({ text, title: limit(item.title, 80) || limit(text, 18) });
      if (snippets.length === MAX_SNIPPETS) break;
    }
  }
  vault = { paused: data.paused === true, history, snippets };
}

function capture(raw) {
  if (!raw.trim()) return;
  if (ignoredText(raw)) {
    return flash(t('已跳过疑似敏感文本', 'Skipped possible secret'));
  }
  const text = limit(raw, MAX_CHARS);
  if (!text.trim()) return;
  const history = vault.history.slice();
  const index = desk.settings.dedupe === '0' ? -1 : history.findIndex(item => item.text === text);
  const old = index < 0 ? null : history.splice(index, 1)[0];
  const entry = { text, pinned: !!old && old.pinned, at: Date.now() };
  history.unshift(entry);
  if (save({ history }, entry)) draw();
}

function formatSnippetDraft(item) {
  return item.title.replace(/[\\|]/g, '\\$&') + ' | ' + item.text;
}

function splitSnippetInput(raw) {
  let title = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length && (raw[i + 1] === '|' || raw[i + 1] === '\\')) {
      title += raw[++i];
      continue;
    }
    if (ch === '|') {
      return { hasTitle: true, title: title.trim(), text: raw.slice(i + 1).replace(/^ /, '') };
    }
    title += ch;
  }
  return { hasTitle: false, title: '', text: raw };
}

function saveSnippet(raw, parseTitle, target = null) {
  if (target && !vault.snippets.includes(target)) return;
  if (!target && vault.snippets.length >= MAX_SNIPPETS) return flash(t('短语已达 60 条上限', 'Limit of 60 snippets reached'));
  const parsed = parseTitle ? splitSnippetInput(raw) : { hasTitle: false, title: '', text: raw };
  if (target && !parsed.hasTitle) return flash(t('请按「标题 | 内容」格式编辑', 'Use Title | text to edit'));
  const title = parsed.hasTitle ? limit(parsed.title, 80) : '';
  const text = limit(parsed.text, MAX_CHARS);
  if (!text.trim()) return flash(t('请输入短语内容', 'Enter some snippet text'));
  const item = { title: title || limit(text.trim(), 18), text };
  const snippets = target ? vault.snippets.map(i => i === target ? item : i) : [item, ...vault.snippets];
  if (save({ snippets })) {
    editing = null;
    if (!target || tagFilter) scrollOffset = 0;
    tagFilter = '';
    flash(target ? t('已更新短语', 'Snippet updated') : t('已保存短语', 'Snippet saved'));
  }
}

function importSnippets(raw) {
  const invalid = t('短语备份格式无效，未导入', 'Invalid snippet backup. Nothing imported.');
  let data;
  try { data = JSON.parse(raw); } catch { return flash(invalid); }
  if (!data || data.version !== 1 || !Array.isArray(data.snippets)) return flash(invalid);
  const snippets = vault.snippets.slice();
  const seen = new Set(snippets.map(i => i.text));
  // Do not evict any history for a bulk import. Validate even rows past the limit
  // before committing the candidate once, so a malformed tail cannot partly load.
  let room = MAX_BYTES - jsonBytes({ vault });
  let full = false;
  for (const entry of data.snippets) {
    if (!entry || typeof entry.text !== 'string' || typeof entry.title !== 'string') return flash(invalid);
    const text = limit(entry.text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, ''), MAX_CHARS);
    if (!text.trim()) return flash(invalid);
    const title = limit(entry.title.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim(), 80) || limit(text, 18);
    if (seen.has(text)) continue;
    const item = { title, text };
    const bytes = jsonBytes(item) + (snippets.length ? 1 : 0);
    if (snippets.length >= MAX_SNIPPETS || bytes > room) {
      full = true;
      continue;
    }
    seen.add(text);
    snippets.push(item);
    room -= bytes;
  }
  const count = snippets.length - vault.snippets.length;
  if (count && !save({ snippets })) return;
  if (tagFilter) scrollOffset = 0;
  tagFilter = '';
  flash(t('已导入 ' + count + ' 条短语', 'Imported ' + count + ' snippets') +
    (full ? t('，部分超出容量', ' (capacity reached)') : ''));
}

function expand(template, clip) {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join(':');
  const values = { date, time, datetime: date + ' ' + time.slice(0, 5), clip };
  let total = template.length;
  template.replace(/\{(date|time|datetime|clip)\}/g, (match, key) => {
    total += values[key].length - match.length;
    return match;
  });
  if (total > MAX_OUTPUT_UNITS) return flash(t('展开后的短语过长', 'Expanded snippet is too long'));
  // A single pass keeps placeholders and replacement characters in the clip literal.
  return template.replace(/\{(date|time|datetime|clip)\}/g, (_, key) => values[key]);
}

function copyItem(item) {
  if (!item.title) return enqueue('copy', item.text);
  if (item.text.includes('{clip}')) return enqueue('expand', item.text);
  const text = expand(item.text, '');
  if (text !== undefined) enqueue('copy', text);
}

function formatJson(raw) {
  // Validate with the engine, then only change whitespace. Re-serializing the
  // parsed value could round large IDs or silently drop duplicate object keys.
  try { JSON.parse(raw); } catch { return flash(t('JSON 格式无效，剪贴板未更改', 'Invalid JSON. Clipboard unchanged.')); }
  const tokens = raw.match(/"(?:[^"\\]|\\.)*"|[{}\[\],:]|[^\s{}\[\],:"]+/g);
  let indent = '', out = '', previous = '';
  for (const token of tokens) {
    const closing = token === '}' || token === ']';
    const opening = previous === '{' || previous === '[';
    // Empty containers stay on one line, including inside other containers.
    if (opening !== closing) indent = closing ? indent.slice(2) : indent + '  ';
    if (previous === ',' || opening !== closing) out += '\n' + indent;
    out += token === ':' ? ': ' : token;
    previous = token;
    if (out.length > MAX_OUTPUT_UNITS) return flash(t('格式化结果过长，剪贴板未更改', 'Formatted JSON too long. Clipboard unchanged.'));
  }
  return out;
}

function trimUrl(url) {
  let end = url.length;
  let paren = 0, bracket = 0, brace = 0;
  for (let i = 0; i < end; i++) {
    const ch = url[i];
    if (ch === '(') paren--;
    else if (ch === ')') paren++;
    else if (ch === '[') bracket--;
    else if (ch === ']') bracket++;
    else if (ch === '{') brace--;
    else if (ch === '}') brace++;
  }
  while (end > 0) {
    const last = url[end - 1];
    if (last === '.' || last === ',' || last === ';' || last === ':' || last === '!' || last === '?') {
      end--;
      continue;
    }
    if (last === ')' && paren > 0) { paren--; end--; continue; }
    if (last === ']' && bracket > 0) { bracket--; end--; continue; }
    if (last === '}' && brace > 0) { brace--; end--; continue; }
    break;
  }
  return end === url.length ? url : url.slice(0, end);
}

function extractLinks(raw) {
  const found = new Set();
  const pattern = /(?:https?:\/\/|www\.)[^\s<>"'，。；！？、（）【】“”‘’]+|(?:^|[^\w.%+-])([\w.%+-]+@(?:[\w-]+\.)+[a-z]{2,}\b)/gi;
  let match;
  while ((match = pattern.exec(raw))) {
    const value = match[1] || trimUrl(match[0]);
    if (value) found.add(value);
  }
  if (!found.size) return flash(t('未找到链接或邮箱', 'No URLs or emails found'));
  return Array.from(found).join('\n');
}

function transform(job, raw) {
  switch (job.kind) {
    case 'copy_plain': return raw.replace(/\r\n/g, '\n');
    case 'trim_lines': return raw.split(/\r\n?|\n/).map(line => line.trim()).join('\n').trim().replace(/\n{3,}/g, '\n\n');
    case 'case_toggle': {
      const upper = (raw.match(/[a-z]/g) || []).length > (raw.match(/[A-Z]/g) || []).length;
      return raw.replace(/[a-zA-Z]/g, ch => upper ? ch.toUpperCase() : ch.toLowerCase());
    }
    case 'format_json': return formatJson(raw);
    case 'extract_links': return extractLinks(raw);
    case 'expand': return expand(job.text, raw);
  }
}

// A timeout ends the UI operation, not the native call. Only native settlement
// releases the read/write slot. Coalesce capture separately from user actions.
let reading = null, writing = null, dirtyClipboard = false, debounceTimer = null;
let pendingCaptureDiscard = null;
let lastSelfWriteText = '', lastSelfWriteAt = 0, lastSelfWriteId = 0, selfWriteSeq = 0;
let echoTimer = null, pendingEcho = '', pendingEchoId = 0;
const pending = [];

function watch(job, start, finish) {
  const timer = setTimeout(() => {
    activeWatchdogs.delete(timer);
    if (unloaded) return;
    job.expired = true;
    job.echo = '';
    job.echoId = 0;
    pending.length = 0;
    flash(t('剪贴板操作超时', 'Clipboard operation timed out'));
    pump();
  }, 5000);
  activeWatchdogs.add(timer);
  function settled(value) {
    if (unloaded) return;
    if (activeWatchdogs.delete(timer)) clearTimeout(timer);
    finish(value);
    pump();
  }
  let result;
  try { result = start(); } catch { result = null; }
  Promise.resolve(result).then(settled, () => settled(null));
}

function enqueue(kind, text, message) {
  if (unloaded) return;
  if (pending.length >= 8 || (writing && writing.expired) || (kind !== 'copy' && reading && reading.expired)) {
    return flash(BUSY);
  }
  pending.push({ kind, text, message });
  pump();
}

function pump() {
  if (unloaded) return;
  // Manual actions run in order. Copying saved text can bypass a stuck auto-read.
  if (!writing && pending.length) {
    if (pending[0].kind === 'copy' && (!reading || reading.kind === 'capture' || reading.expired)) {
      write(pending.shift());
    } else if (!reading) {
      read(pending.shift());
    }
  }
  if (dirtyClipboard && debounceTimer === null && !vault.paused && !reading && (!writing || writing.expired)) {
    dirtyClipboard = false;
    const job = { kind: 'capture', echo: pendingEcho, echoId: pendingEchoId };
    pendingEcho = '';
    pendingEchoId = 0;
    if (pendingCaptureDiscard) {
      job.discard = pendingCaptureDiscard;
      pendingCaptureDiscard = null;
    }
    read(job);
  }
}

function changed() {
  if (unloaded) return;
  // Paused/ignored changes still invalidate manual reads before any overwrite.
  if (reading && reading.kind !== 'capture') reading.stale = true;
  if (vault.paused) return;
  if (ignoredApp()) return cancelCapture();
  // Snapshot on notification. Another native read may hold the capture slot
  // past the echo timeout, or a later write may replace the global marker.
  if (lastSelfWriteId && nowMs() - lastSelfWriteAt <= 1500) {
    pendingEcho = lastSelfWriteText;
    pendingEchoId = lastSelfWriteId;
  } else {
    pendingEcho = '';
    pendingEchoId = 0;
  }
  pendingCaptureDiscard = null;
  dirtyClipboard = true;
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    pump();
  }, 120);
}

function read(job) {
  reading = job;
  watch(job, () => desk.clipboard.readText(), raw => {
    reading = null;
    if (job.expired || job.cancelled) return;
    if (job.stale) return flash(t('剪贴板内容已变化，请重试', 'Clipboard changed. Try again.'));
    if (typeof raw !== 'string') return flash(t('无法读取剪贴板', 'Could not read clipboard'));
    if (job.kind === 'capture') {
      const observed = limit(raw, READ_CAP);
      if (vault.paused || ignoredApp() || observed === job.echo || observed === pendingEcho ||
          (observed === lastSelfWriteText && nowMs() - lastSelfWriteAt <= 1500)) return;
      if (job.discard && job.discard.has(limit(raw, MAX_CHARS))) return;
      capture(raw);
    } else if (!raw && job.kind !== 'expand') {
      flash(t('剪贴板中没有文本', 'No clipboard text'));
    } else if (job.kind === 'save_clip_snippet') {
      saveSnippet(raw, false);
    } else if (atReadCap(raw)) {
      flash(t('文本达到读取上限，操作已取消', 'Text reached read limit. Clipboard unchanged.'));
    } else if (job.kind === 'import_snippets') {
      importSnippets(raw);
    } else {
      const text = transform(job, raw);
      if (text === '') return flash(t('结果为空，剪贴板未更改', 'Empty result. Clipboard unchanged.'));
      if (text !== undefined) write({ kind: job.kind, text });
    }
  });
}

function markSelfWrite(text, id) {
  clearTimeout(echoTimer);
  // Backups can be larger than a native read. Match the observable prefix too.
  lastSelfWriteText = limit(text, READ_CAP);
  lastSelfWriteAt = nowMs();
  lastSelfWriteId = id;
  if (!text) {
    lastSelfWriteId = 0;
    echoTimer = null;
    return;
  }
  echoTimer = setTimeout(() => {
    if (lastSelfWriteId === id) {
      lastSelfWriteText = '';
      lastSelfWriteId = 0;
    }
    echoTimer = null;
  }, 1500);
}

function invalidateSelfWrite(id) {
  if (lastSelfWriteId === id) {
    clearTimeout(echoTimer);
    echoTimer = null;
    lastSelfWriteText = '';
    lastSelfWriteAt = 0;
    lastSelfWriteId = 0;
  }
  if (pendingEchoId === id) {
    pendingEcho = '';
    pendingEchoId = 0;
  }
  if (reading && reading.kind === 'capture' && reading.echoId === id) {
    reading.echo = '';
    reading.echoId = 0;
  }
}

function write(job) {
  const writeId = ++selfWriteSeq;
  writing = job;
  markSelfWrite(job.text, writeId);
  watch(job, () => desk.clipboard.writeText(job.text), ok => {
    writing = null;
    if (ok === true) markSelfWrite(job.text, writeId);
    else invalidateSelfWrite(writeId);
    if (job.expired) return;
    if (ok !== true) return flash(t('复制失败', 'Copy failed'));
    const message = job.message || (job.kind === 'copy_plain'
      ? t('已转为纯文本', 'Converted to plain text') : t('已复制', 'Copied'));
    flash(message);
    if (desk.settings.island_tip === '1') {
      clearTimeout(islandTimer);
      desk.island({ text: message, icon: ICON, level: 'active' });
      islandTimer = setTimeout(clearIsland, 2000);
    }
  });
}

function cancelCapture() {
  clearTimeout(debounceTimer);
  debounceTimer = null;
  dirtyClipboard = false;
  pendingEcho = '';
  pendingEchoId = 0;
  pendingCaptureDiscard = null;
  if (reading && reading.kind === 'capture') reading.cancelled = true;
}

function togglePause() {
  const paused = !vault.paused;
  cancelCapture();
  // If storage fails, still honor a pause for the rest of this session.
  if (paused) vault = { ...vault, paused };
  save({ paused });
  draw();
}

function clearIsland() {
  if (islandTimer === null) return;
  clearTimeout(islandTimer);
  islandTimer = null;
  desk.island(null);
}

function flash(message) {
  if (unloaded) return;
  clearTimeout(noticeTimer);
  notice = message;
  noticeTimer = setTimeout(() => {
    noticeTimer = null;
    notice = '';
    draw();
  }, 2000);
  draw();
}

function disarmClear() {
  clearTimeout(clearTimer);
  clearTimer = null;
  clearUntil = 0;
}

function clearHistory() {
  const history = vault.history.filter(item => item.pinned);
  if (history.length === vault.history.length) return flash(t('没有未置顶历史', 'No unpinned clips'));
  if (clearTimer !== null && nowMs() < clearUntil) {
    disarmClear();
    // A pending pre-clear read must not reinsert a clip the user just removed.
    cancelCapture();
    if (save({ history })) flash(t('已清空未置顶历史', 'Unpinned history cleared'));
    return;
  }
  disarmClear();
  clearUntil = nowMs() + 5000;
  clearTimer = setTimeout(() => {
    disarmClear();
    draw();
  }, 5000);
  draw();
}

function fuzzyEnabled() {
  return desk.settings.fuzzy_search !== '0';
}

const separator = /[^\p{L}\p{N}]/u;
const wordStart = (source, i) => {
  if (i === 0) return true;
  const prev = source[i - 1];
  if (prev >= 'a' && prev <= 'z') return source[i] >= 'A' && source[i] <= 'Z';
  return separator.test(prev);
};

function exactScore(source, lower, key) {
  const i = lower.indexOf(key);
  return i < 0 ? 0 : i === 0 ? 320 : wordStart(source, i) ? 310 : 300;
}

// After repeated wide misses, track the latest start of each query prefix.
// Update longest prefixes first so a character can only be used once.
function compactStart(lower, from, chars, maxSpan) {
  const steps = new Map(), n = chars.length;
  for (let j = n - 1; j >= 0; j--) {
    if (!steps.has(chars[j])) steps.set(chars[j], []);
    steps.get(chars[j]).push(j);
  }
  const distinctNeighbors = chars.every((ch, j) => !j || ch !== chars[j - 1]);
  const starts = new Int32Array(n + 1).fill(-1);
  for (let i = from; i < lower.length; i++) {
    if (distinctNeighbors && lower[i] !== chars[n - 1] && lower[i] === lower[i + 1]) continue;
    const indexes = steps.get(lower[i]);
    if (!indexes) continue;
    starts[0] = i;
    const first = indexes[indexes.length - 1], last = indexes[0];
    if (first === last) {
      starts[first + 1] = starts[first];
    } else if (last - first + 1 === indexes.length) {
      starts.copyWithin(first + 1, first, last + 1);
    } else {
      for (let k = 0; k < indexes.length; k++) {
        const j = indexes[k];
        starts[j + 1] = starts[j];
      }
    }
    if (starts[n] >= 0 && i - starts[n] < maxSpan) return starts[n];
  }
  return lower.length;
}

function subsequenceScore(source, lower, chars) {
  const n = chars.length, maxSpan = Math.max(n * 4, 24);
  if (n < 2 || lower.length < n || !lower.includes(chars[0]) || !lower.includes(chars[n - 1])) return 0;
  // Use native string offsets unless a surrogate pair makes them differ from code points.
  if (/[\ud800-\udbff]/.test(lower)) {
    lower = Array.from(lower);
    source = Array.from(source);
  }
  let best = 0, from = 0, hits = 0, misses = 0;
  while (from < lower.length) {
    if (misses === 3) {
      from = compactStart(lower, from, chars, maxSpan);
      misses = 0;
    }
    // Find the earliest end, then walk back to the latest possible start.
    // Advancing past that start also finds overlapping, tighter alignments.
    const first = lower.indexOf(chars[0], from);
    if (first < 0) break;
    let end = first + 1;
    for (let j = 1; j < n; j++) {
      const i = lower.indexOf(chars[j], end);
      if (i < 0) return best;
      end = i + 1;
    }
    // No earlier start can fit even this first end within the span limit.
    if (end - first > maxSpan) {
      from = end - maxSpan;
      misses++;
      continue;
    }
    let start = end, adjacent = 0, boundaries = 0;
    for (let j = n - 1; j >= 0; j--) {
      const i = lower.lastIndexOf(chars[j], start - 1);
      if (j < n - 1 && i + 1 === start) adjacent++;
      if (wordStart(source, i)) boundaries++;
      start = i;
    }
    from = start + 1;
    const span = end - start;
    const score = 100 + 40 * n / span + 20 * adjacent / (n - 1) + 20 * boundaries / n;
    best = Math.max(best, score);
    // Bound ranking work on highly repetitive clips.
    if (++hits === 8) break;
  }
  return best;
}

function prepareQuery(rawQuery) {
  const key = limit(rawQuery.trim().toLowerCase(), 64).trimEnd();
  const fuzzy = fuzzyEnabled();
  const terms = fuzzy ? key.split(/\s+/, 8) : [];
  return { key, fuzzy, terms, chars: terms.length === 1 ? Array.from(key) : [] };
}

function matchScore(item, rawQuery) {
  const { key, fuzzy, terms, chars } = typeof rawQuery === 'string' ? prepareQuery(rawQuery) : rawQuery;
  if (!key) return 1;
  // Saved titles and bodies are already limited to 80 and 6,000 code points.
  const title = (item.title || '').toLowerCase(), text = item.text.toLowerCase();
  if (!fuzzy) return title.includes(key) || text.includes(key) ? 1 : 0;
  const exactTitle = title && exactScore(item.title, title, key);
  const exactText = exactScore(item.text, text, key);
  if (exactTitle || exactText) return Math.max(exactTitle ? exactTitle + 5 : 0, exactText);

  if (terms.length > 1) {
    if (terms.every(term => title.includes(term))) return 205;
    return terms.every(term => title.includes(term) || text.includes(term)) ? 200 : 0;
  }
  const titleScore = title && subsequenceScore(item.title, title, chars);
  return Math.max(titleScore ? titleScore + 5 : 0, subsequenceScore(item.text, text, chars));
}

function rankedItems(items, key) {
  if (!key) return items;
  const query = prepareQuery(key);
  return items.map((item, order) => ({ item, order, score: matchScore(item, query) }))
    .filter(hit => hit.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(hit => hit.item);
}

const tagCache = new WeakMap();
function tagsFor(item) {
  if (!tagCache.has(item)) {
    const tags = new Set();
    const pattern = /(?:^|[^\p{L}\p{N}_])(#[\p{L}\p{N}_-]+)/gu;
    const source = item.title + '\n' + item.text;
    let m;
    while ((m = pattern.exec(source))) tags.add(m[1].toLowerCase());
    tagCache.set(item, tags);
  }
  return tagCache.get(item);
}

function quickTags() {
  const options = new Set([ALL_TAGS]);
  for (const item of vault.snippets) {
    for (const tag of tagsFor(item)) {
      options.add(tag);
      if (options.size === 7) return Array.from(options);
    }
  }
  return Array.from(options);
}

function icon(item) {
  return item.title ? NOTE : item.pinned ? PIN : ICON;
}

function search({ q }) {
  if (unloaded || typeof q !== 'string') return [];
  searchActions = Object.create(null);
  const mode = desk.settings.search_mode || 'prefix';
  let key;
  if (mode === 'direct') {
    key = q.trim();
    if (key.length < 3 && Array.from(key).length < 2) return [];
  } else if (mode === 'prefix') {
    const prefix = /^(?:cb|clip|剪贴板)\s+/i.exec(q);
    if (!prefix) return [];
    key = q.slice(prefix[0].length).trim();
  } else return [];

  const tag = /^(#[\p{L}\p{N}_-]+)(?:\s+|$)/u.exec(key);
  let candidates;
  if (tag) {
    const name = tag[1].toLowerCase();
    key = key.slice(tag[0].length);
    candidates = vault.snippets.filter(item => tagsFor(item).has(name));
  } else {
    candidates = vault.snippets.concat(vault.history.filter(i => i.pinned), vault.history.filter(i => !i.pinned));
  }
  return rankedItems(candidates, key).slice(0, 6).map(item => {
    const sub = TABS[item.title ? 2 : item.pinned ? 1 : 0];
    const label = item.title && !item.text.startsWith(item.title) ? item.title + ' · ' + item.text : item.text;
    // Search itself must never read the clipboard. Expand only on selection.
    const action = item.title && /\{(?:date|time|datetime|clip)\}/.test(item.text)
      ? { act: token(item, 'copy', searchActions) } : { copy: item.text };
    return { text: preview(label), sub, icon: icon(item), ...action };
  });
}

// Tokens contain no user text or array indices. A redraw can keep a token for
// the same immutable item and operation, but removes stale and hidden actions.
const tokens = new WeakMap();
let serial = 0;
function token(item, operation, registry = actions) {
  if (!tokens.has(item)) tokens.set(item, Object.create(null));
  const ids = tokens.get(item);
  if (!ids[operation]) ids[operation] = 'v' + (++serial).toString(36);
  const id = ids[operation];
  registry[id] = { item, operation };
  return id;
}

function itemAction({ item, operation }) {
  if (operation === 'copy') return copyItem(item);
  if (operation === 'edit') {
    editing = item;
    disarmClear();
    return draw();
  }
  if (operation === 'draft') return enqueue('copy', formatSnippetDraft(item));
  if (item.title) {
    if (save({ snippets: vault.snippets.filter(i => i !== item) })) {
      editing = null;
      flash(t('已删除短语', 'Snippet deleted'));
    }
  } else if (operation === 'pin') {
    const history = vault.history.map(i => i === item ? { ...i, pinned: !i.pinned } : i);
    if (save({ history })) flash(item.pinned ? t('已取消置顶', 'Unpinned') : t('已置顶', 'Pinned'));
  } else if (save({ history: vault.history.filter(i => i !== item) })) {
    if (reading && reading.kind === 'capture') {
      (reading.discard || (reading.discard = new Set())).add(item.text);
    }
    if (dirtyClipboard || debounceTimer !== null) {
      (pendingCaptureDiscard || (pendingCaptureDiscard = new Set())).add(item.text);
    }
    flash(t('已删除记录', 'Clip deleted'));
  }
}

function drawMenu(pins, recent, confirmation) {
  const menu = [
    { text: vault.paused ? t('恢复记录', 'Resume Capture') : t('暂停记录', 'Pause Capture'),
      icon: vault.paused ? 'E768' : 'E769', act: 'toggle_pause' },
    { text: PLAIN, icon: ICON, act: 'copy_plain' },
  ];
  if (confirmation) menu.push({ text: confirmation, act: 'clear_history' });
  for (const group of [vault.snippets.concat(pins), recent]) {
    if (group.length) menu.push({ sep: true });
    for (const item of group.slice(0, 5)) {
      menu.push({ text: preview(item.title || item.text, 32), icon: icon(item), act: token(item, 'copy') });
    }
  }
  menu.push({ sep: true }, { text: t('插件设置', 'Plugin Settings'), icon: 'E713', open: ':settings' });
  desk.menu(menu);
}

function modes() {
  return [t('点击复制', 'Tap to copy'), tab === 2 ? t('管理短语', 'Manage snippets') : t('置顶与管理', 'Pin & manage')];
}

function snippetControls(rows) {
  if (editing) {
    // The native input only supports a hint. Offer the literal draft on demand.
    rows.push(
      { tag: 'row', text: preview(editing.title, 26), sub: preview(editing.text), right: t('复制原稿', 'Copy draft'),
        act: token(editing, 'draft') },
      { tag: 'input', text: t('标题 | 内容，按回车更新', 'Title | text, Enter to update'), act: 'update_snippet' },
      { tag: 'button', text: t('取消编辑', 'Cancel edit'), act: 'cancel_edit' },
      { tag: 'button', text: t('删除这条短语', 'Delete this snippet'), act: token(editing, 'delete') },
    );
    return;
  }
  rows.push({ tag: 'input', text: t('标题 | 内容，或直接输入短语后回车', 'Title | text or just text, then Enter'), act: 'add_snippet' });
  if (manage) {
    rows.push({ tag: 'button', text: t('导出短语 JSON', 'Export snippets JSON'), act: 'export_snippets' },
      { tag: 'button', text: t('从剪贴板导入短语', 'Import snippets from clipboard'), act: 'import_snippets' });
  } else {
    rows.push({ tag: 'button', text: t('将当前剪贴板存为短语', 'Save clipboard as snippet'), act: 'save_clip_snippet' });
  }
  const options = quickTags();
  if (tagFilter && !options.includes(tagFilter)) {
    tagFilter = '';
    scrollOffset = 0;
  }
  if (options.length > 1) rows.push({ tag: 'select', options, value: tagFilter || ALL_TAGS, act: 'tag_filter' });
}

function drawPanel(pins, confirmation, count) {
  // Keep saved clip/snippet rows out of desk.panel while closed so island hover
  // never exposes saved content on screen.
  if (!panelOpen) {
    const safe = [
      { tag: 'row', text: t('去格式纯文本', 'Convert to plain text'), icon: ICON, act: 'copy_plain' },
      { tag: 'row', text: vault.paused ? t('恢复记录', 'Resume Capture') : t('暂停记录', 'Pause Capture'),
        icon: vault.paused ? 'E768' : 'E769', act: 'toggle_pause' },
    ];
    if (confirmation) safe.push({ tag: 'button', text: confirmation, act: 'clear_history', check: true });
    safe.push({ tag: 'text', text: notice || count, dim: !notice });
    desk.panel(safe);
    return;
  }
  const snippets = tab === 2;
  const list = snippets ? vault.snippets : tab === 1 ? pins : vault.history;
  const rows = [
    { tag: 'switch', text: t('暂停记录', 'Pause capture'), check: vault.paused, act: 'toggle_pause',
      sub: vault.paused ? t('已暂停，仍可手动复制和保存', 'Paused. Manual actions still work.') : '' },
    { tag: 'select', options: TABS, value: TABS[tab], act: 'tab' },
  ];
  if (notice) rows.push({ tag: 'text', text: notice, bold: true });
  if (snippets) {
    snippetControls(rows);
  } else {
    rows.push({ tag: 'input', text: t('输入关键词后回车筛选', 'Type a filter and press Enter'), act: 'filter' });
    if (filter) rows.push({ tag: 'row', text: preview(filter, 28), right: t('清除筛选', 'Clear filter'), act: 'clear_filter' });
  }
  const options = modes();
  if (!manage) {
    rows.push({ tag: 'row', text: t('去格式纯文本', 'Convert to plain text'), icon: ICON, act: 'copy_plain' });
    for (const pair of [['trim_lines', 'case_toggle'], ['format_json', 'extract_links']]) {
      rows.push({ tag: 'columns', items: pair.map(act => [{ tag: 'button', text: TOOLS[act], act }]) });
    }
  }
  rows.push({ tag: 'select', options, value: options[manage ? 1 : 0], act: 'mode' });
  if (manage && !snippets) {
    rows.push({ tag: 'switch', text: t('点击删除单条', 'Tap to delete individual clips'), check: deleting, act: 'delete_mode' });
  }
  if (confirmation || (manage && !snippets)) {
    rows.push({ tag: 'button', text: confirmation || CLEAR, act: 'clear_history', check: !!confirmation });
  }

  const items = snippets ? list.filter(item => !tagFilter || tagsFor(item).has(tagFilter)) : rankedItems(list, filter);
  const visible = visibleLimit();
  const maxOffset = Math.max(0, items.length - visible);
  scrollOffset = Math.max(0, Math.min(maxOffset, scrollOffset));
  const shownItems = items.slice(scrollOffset, scrollOffset + visible);
  const range = maxOffset ? `${scrollOffset + 1}–${scrollOffset + shownItems.length} / ${items.length}` : String(items.length);
  rows.push({ tag: 'title', text: TABS[tab], right: range });
  if (!items.length) {
    const empty = !snippets && filter ? t('没有匹配的记录', 'No matching clips')
      : [t('复制文本后会出现在这里', 'Copy some text to get started.'),
         t('在历史中选择「置顶与管理」以置顶', 'Pin a clip in History using Pin & manage.'),
         t('在上方输入短语或从剪贴板保存', 'Type a snippet above or save the clipboard.')][tab];
    rows.push({ tag: 'text', text: empty, dim: true });
  }
  for (const item of shownItems) {
    const op = !manage ? 'copy' : snippets ? 'edit' : deleting ? 'delete' : 'pin';
    const right = op === 'delete' ? t('删除', 'Delete')
      : op === 'edit' ? t('编辑', 'Edit')
      : op === 'pin' ? (item.pinned ? t('取消置顶', 'Unpin') : t('置顶', 'Pin')) : '';
    rows.push({ tag: 'row', text: preview(item.title || item.text, 36), icon: icon(item),
      sub: snippets ? preview(item.text) : '', right, act: token(item, op) });
  }
  if (maxOffset) {
    rows.push(
      { tag: 'slider', text: t('滚动查看', 'Scroll'), min: 0, max: maxOffset, step: 1, value: scrollOffset,
        right: range, act: 'scroll_list' },
      { tag: 'columns', items: [
        [{ tag: 'button', text: t('上一页', 'Prev'), act: 'page_prev' }],
        [{ tag: 'button', text: t('下一页', 'Next'), act: 'page_next' }],
      ] },
    );
  }
  desk.panel(rows);
}

function draw() {
  if (unloaded) return;
  actions = Object.create(null);
  const { history, snippets, paused } = vault;
  const pins = history.filter(i => i.pinned), recent = history.filter(i => !i.pinned);
  const n = recent.length;
  const confirmation = clearTimer === null ? ''
    : t('确认清空未置顶历史 (' + n + ')?', 'Clear ' + n + ' unpinned clips?');
  const count = t(history.length + ' 条历史 · ' + snippets.length + ' 短语',
    history.length + (history.length === 1 ? ' clip · ' : ' clips · ') +
    snippets.length + (snippets.length === 1 ? ' snippet' : ' snippets'));
  const icon = paused ? 'E769' : ICON;
  const text = paused ? t('暂停', 'Paused') : String(history.length);
  desk.bar(desk.settings.bar === '0' ? null : { icon, text: desk.settings.bar === '2' ? text : '' });
  desk.control({ icon, check: !paused, act: 'toggle_pause', text: paused ? t('已暂停', 'Paused') : count,
    sub: confirmation || notice });
  drawMenu(pins, recent, confirmation);
  drawPanel(pins, confirmation, count);
}

function act({ act, text = '' }) {
  if (unloaded || typeof act !== 'string' || typeof text !== 'string') return;
  if (actions[act]) return itemAction(actions[act]);
  const result = searchActions[act];
  if (result && vault.snippets.includes(result.item)) return itemAction(result);
  if (Object.prototype.hasOwnProperty.call(TOOLS, act)) return enqueue(act);
  switch (act) {
    case 'toggle_pause': return togglePause();
    case 'copy_plain': return enqueue('copy_plain');
    case 'clear_history': return clearHistory();
    case 'save_clip_snippet': return enqueue('save_clip_snippet');
    case 'add_snippet': return saveSnippet(text, true);
    case 'update_snippet': return editing && saveSnippet(text, true, editing);
    case 'cancel_edit': editing = null; break;
    case 'export_snippets': {
      if (!panelOpen || tab !== 2 || !manage || editing) return;
      const json = JSON.stringify({ version: 1, snippets: vault.snippets });
      if (atReadCap(json)) {
        return flash(t('备份达到 32000 字符读取上限，无法导入，已取消导出', 'Backup reaches the 32,000-character import limit. Export canceled.'));
      }
      return enqueue('copy', json, t('短语 JSON 已复制', 'Snippets JSON copied'));
    }
    case 'import_snippets':
      if (panelOpen && tab === 2 && manage && !editing) return enqueue(act);
      return;
    case 'tag_filter':
      if (tab !== 2 || !quickTags().includes(text)) return;
      tagFilter = text === ALL_TAGS ? '' : text;
      scrollOffset = 0;
      break;
    case 'tab':
      if (!TABS.includes(text)) return;
      tab = TABS.indexOf(text);
      scrollOffset = 0;
      deleting = manage = false;
      editing = null;
      filter = tagFilter = '';
      break;
    case 'mode':
      if (!modes().includes(text)) return;
      manage = text === modes()[1];
      editing = null;
      deleting = false;
      break;
    case 'delete_mode': deleting = manage && text === '1'; break;
    case 'filter':
    case 'clear_filter':
      filter = act === 'filter' ? text.trim() : '';
      scrollOffset = 0;
      break;
    case 'scroll_list':
    case 'page_prev':
    case 'page_next':
      if (!panelOpen) return;
      if (act === 'scroll_list') scrollOffset = Math.max(0, parseInt(text, 10) || 0);
      else scrollOffset += act === 'page_prev' ? -visibleLimit() : visibleLimit();
      break;
    default: return;
  }
  disarmClear();
  draw();
}

function unload() {
  if (unloaded) return;
  unloaded = true;
  panelOpen = false;
  scrollOffset = 0;
  cancelCapture();
  clearTimeout(noticeTimer);
  clearTimeout(echoTimer);
  disarmClear();
  clearIsland();
  for (const timer of activeWatchdogs) clearTimeout(timer);
  activeWatchdogs.clear();
  pending.length = 0;
  lastSelfWriteText = filter = tagFilter = foregroundExe = '';
  lastSelfWriteAt = lastSelfWriteId = 0;
  editing = null;
  actions = searchActions = Object.create(null);
  for (const off of disposers) {
    try { off(); } catch {}
  }
  disposers.length = 0;
}

let configuredLimit = maxHistory();
restore();
for (const [id, title] of [
  ['toggle_pause', t('暂停/恢复记录', 'Pause / Resume Capture')],
  ['copy_plain', PLAIN],
  ['clear_history', CLEAR],
  ['format_json', TOOLS.format_json],
  ['trim_lines', TOOLS.trim_lines],
]) {
  disposers.push(desk.commands.register(id, { title }, () => act({ act: id })));
}

disposers.push(
  desk.on('clipboard.changed', changed),
  desk.on('window', onWindow),
  desk.on('act', act),
  desk.on('search', search),
  desk.on('show', () => {
    if (unloaded) return;
    panelOpen = true;
    draw();
  }),
  desk.on('hide', () => {
    if (unloaded) return;
    panelOpen = false;
    scrollOffset = 0;
    disarmClear();
    filter = tagFilter = '';
    editing = null;
    manage = deleting = false;
    draw();
  }),
  desk.on('set', () => {
    if (unloaded) return;
    searchActions = Object.create(null);
    if (ignoredApp()) cancelCapture();
    if (desk.settings.island_tip !== '1') clearIsland();
    // A display or search preference must never prune a restored vault.
    const limit = maxHistory();
    if (limit !== configuredLimit && vault.history.length > limit) save({ history: vault.history });
    configuredLimit = limit;
    draw();
  }),
  desk.on('theme', draw),
  desk.on('unload', unload),
);
draw();
