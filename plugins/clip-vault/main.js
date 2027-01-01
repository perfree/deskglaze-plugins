/// <reference path="../../sdk/deskglaze.d.ts" />
'use strict';

const t = (zh, en) => /^zh\b/i.test(desk.lang || 'zh') ? zh : en;
const ICON = 'E77F', PIN = 'E718', NOTE = 'E70B';
const MAX_BYTES = 650000, MAX_SNIPPETS = 60, MAX_CHARS = 6000, READ_CAP = 32000;
const TABS = [t('历史', 'History'), t('置顶', 'Pinned'), t('常用短语', 'Snippets')];
const PLAIN = t('剪贴板去格式纯文本', 'Strip Formatting (Plain Text)');
const CLEAR = t('清空未置顶历史', 'Clear Unpinned History');
const FULL = t('空间已满，请先删除一些记录或短语', 'Storage full. Remove some clips or snippets.');
const BUSY = t('剪贴板繁忙，请稍后重试', 'Clipboard busy. Try again later.');
const disposers = [];
const activeWatchdogs = new Set();
let unloaded = false, panelOpen = false;
let tab = 0, filter = '', manage = false, deleting = false;
let notice = '', noticeTimer = null, islandTimer = null, clearTimer = null, clearUntil = 0;
let actions = Object.create(null);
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

// Only evict from a candidate snapshot. A rejected insertion or failed write
// must not silently remove old clips or any protected item.
function save(changes, inserted) {
  const next = { ...vault, ...changes };
  const history = next.history = next.history.slice();
  const max = maxHistory();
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
  if (history.length > maxHistory() || jsonBytes({ vault }) > MAX_BYTES) save({ history });
}

function capture(raw) {
  if (!raw.trim()) return;
  if (desk.settings.ignore_secret !== '0' && possibleSecret(raw)) {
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

function addSnippet(raw, parseTitle) {
  if (vault.snippets.length >= MAX_SNIPPETS) return flash(t('短语已达 60 条上限', 'Limit of 60 snippets reached'));
  const split = parseTitle ? raw.indexOf('|') : -1;
  const title = split < 0 ? '' : limit(raw.slice(0, split).trim(), 80);
  const text = limit(split < 0 ? raw : raw.slice(split + 1).replace(/^[ \t]+/, ''), MAX_CHARS);
  if (!text.trim()) return flash(t('请输入短语内容', 'Enter some snippet text'));
  if (save({ snippets: [{ title: title || limit(text, 18), text }, ...vault.snippets] })) {
    flash(t('已保存短语', 'Snippet saved'));
  }
}

// A timeout ends the UI operation, not the native call. Only native settlement
// releases the read/write slot. Coalesce capture separately from user actions.
let reading = null, writing = null, dirtyClipboard = false, debounceTimer = null;
let pendingCaptureDiscard = null;
let lastSelfWriteText = '', lastSelfWriteAt = 0, echoTimer = null;
const pending = [];

function watch(job, start, finish) {
  const timer = setTimeout(() => {
    activeWatchdogs.delete(timer);
    if (unloaded) return;
    job.expired = true;
    job.echo = '';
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

function enqueue(kind, text) {
  if (unloaded) return;
  if (pending.length >= 8 || (writing && writing.expired) || (kind !== 'copy' && reading && reading.expired)) {
    return flash(BUSY);
  }
  pending.push({ kind, text });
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
    const job = { kind: 'capture' };
    if (pendingCaptureDiscard) {
      job.discard = pendingCaptureDiscard;
      pendingCaptureDiscard = null;
    }
    read(job);
  }
}

function changed() {
  if (unloaded) return;
  if (reading && reading.kind === 'copy_plain') reading.stale = true;
  if (vault.paused) return;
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
  // A second copy can replace the echo marker before this native read returns.
  if (job.kind === 'capture' && nowMs() - lastSelfWriteAt <= 1500) job.echo = lastSelfWriteText;
  watch(job, () => desk.clipboard.readText(), raw => {
    reading = null;
    if (job.expired || job.cancelled) return;
    if (job.stale) return flash(t('剪贴板内容已变化，请重试', 'Clipboard changed. Try again.'));
    if (typeof raw !== 'string') return flash(t('无法读取剪贴板', 'Could not read clipboard'));
    if (job.kind === 'capture') {
      if (vault.paused || raw === job.echo || (raw === lastSelfWriteText && nowMs() - lastSelfWriteAt <= 1500)) return;
      if (job.discard && job.discard.has(limit(raw, MAX_CHARS))) return;
      capture(raw);
    } else if (!raw) {
      flash(t('剪贴板中没有文本', 'No clipboard text'));
    } else if (job.kind === 'save_clip_snippet') {
      addSnippet(raw, false);
    } else if (atReadCap(raw)) {
      flash(t('文本达到读取上限，未转换', 'Text reached read limit. Clipboard unchanged.'));
    } else {
      // Replacing all clipboard formats with Unicode text strips HTML and RTF.
      // Do not apply the 6000-character storage cap to this explicit operation.
      write({ kind: 'copy_plain', text: raw.replace(/\r\n/g, '\n') });
    }
  });
}

function markSelfWrite(text) {
  clearTimeout(echoTimer);
  lastSelfWriteText = text;
  lastSelfWriteAt = nowMs();
  if (!text) {
    echoTimer = null;
    return;
  }
  echoTimer = setTimeout(() => {
    lastSelfWriteText = '';
    echoTimer = null;
  }, 1500);
}

function write(job) {
  writing = job;
  markSelfWrite(job.text);
  watch(job, () => desk.clipboard.writeText(job.text), ok => {
    writing = null;
    markSelfWrite(ok === true ? job.text : '');
    if (job.expired) return;
    if (ok !== true) return flash(t('复制失败', 'Copy failed'));
    const message = job.kind === 'copy_plain'
      ? t('已转为纯文本', 'Converted to plain text') : t('已复制', 'Copied');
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

function matches(item, key) {
  return !key || item.text.toLowerCase().includes(key) || (!!item.title && item.title.toLowerCase().includes(key));
}

function icon(item) {
  return item.title ? NOTE : item.pinned ? PIN : ICON;
}

function search({ q }) {
  if (unloaded || typeof q !== 'string') return [];
  const mode = desk.settings.search_mode || 'prefix';
  let key;
  if (mode === 'direct') {
    key = q.trim();
    if (Array.from(key).length < 2) return [];
  } else if (mode === 'prefix') {
    const prefix = /^(?:cb|clip|剪贴板)\s+/i.exec(q);
    if (!prefix) return [];
    key = q.slice(prefix[0].length).trim();
  } else return [];

  key = key.toLowerCase();
  const results = [];
  const groups = [
    [TABS[2], vault.snippets],
    [TABS[1], vault.history.filter(i => i.pinned)],
    [TABS[0], vault.history.filter(i => !i.pinned)],
  ];
  for (const [sub, items] of groups) {
    for (const item of items) {
      if (!matches(item, key)) continue;
      const label = item.title && !item.text.startsWith(item.title) ? item.title + ' · ' + item.text : item.text;
      results.push({ text: preview(label), sub, icon: icon(item), copy: item.text });
      if (results.length === 6) return results;
    }
  }
  return results;
}

// Tokens contain no user text or array indices. A redraw can keep a token for
// the same immutable item and operation, but removes stale and hidden actions.
const tokens = new WeakMap();
let serial = 0;
function token(item, operation) {
  if (!tokens.has(item)) tokens.set(item, Object.create(null));
  const ids = tokens.get(item);
  if (!ids[operation]) ids[operation] = 'v' + (++serial).toString(36);
  const id = ids[operation];
  actions[id] = { item, operation };
  return id;
}

function itemAction({ item, operation }) {
  if (operation === 'copy') return enqueue('copy', item.text);
  if (item.title) {
    if (save({ snippets: vault.snippets.filter(i => i !== item) })) flash(t('已删除短语', 'Snippet deleted'));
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
    rows.push({ tag: 'input', text: t('标题 | 内容，或直接输入短语后回车', 'Title | text or just text, then Enter'), act: 'add_snippet' },
      { tag: 'button', text: t('将当前剪贴板存为短语', 'Save clipboard as snippet'), act: 'save_clip_snippet' });
  } else {
    rows.push({ tag: 'input', text: t('输入关键词后回车筛选', 'Type a filter and press Enter'), act: 'filter' });
    if (filter) rows.push({ tag: 'row', text: preview(filter, 28), right: t('清除筛选', 'Clear filter'), act: 'clear_filter' });
  }
  const options = modes();
  rows.push({ tag: 'row', text: t('去格式纯文本', 'Convert to plain text'), icon: ICON, act: 'copy_plain' },
    { tag: 'select', options, value: options[manage ? 1 : 0], act: 'mode' });
  if (manage && !snippets) {
    rows.push({ tag: 'switch', text: t('点击删除单条', 'Tap to delete individual clips'), check: deleting, act: 'delete_mode' });
  }
  if (confirmation || (manage && !snippets)) {
    rows.push({ tag: 'button', text: confirmation || CLEAR, act: 'clear_history', check: !!confirmation });
  }

  const key = snippets ? '' : filter.toLowerCase();
  const items = list.filter(item => matches(item, key));
  rows.push({ tag: 'title', text: TABS[tab], right: String(items.length) });
  if (!items.length) {
    const empty = key ? t('没有匹配的记录', 'No matching clips')
      : [t('复制文本后会出现在这里', 'Copy some text to get started.'),
         t('在历史中选择「置顶与管理」以置顶', 'Pin a clip in History using Pin & manage.'),
         t('在上方输入短语或从剪贴板保存', 'Type a snippet above or save the clipboard.')][tab];
    rows.push({ tag: 'text', text: empty, dim: true });
  }
  for (const item of items) {
    const op = !manage ? 'copy' : snippets || deleting ? 'delete' : 'pin';
    const right = op === 'delete' ? t('删除', 'Delete')
      : op === 'pin' ? (item.pinned ? t('取消置顶', 'Unpin') : t('置顶', 'Pin')) : '';
    rows.push({ tag: 'row', text: preview(item.title || item.text, 36), icon: icon(item),
      sub: snippets ? preview(item.text) : '', right, act: token(item, op) });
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
  switch (act) {
    case 'toggle_pause': return togglePause();
    case 'copy_plain': return enqueue('copy_plain');
    case 'clear_history': return clearHistory();
    case 'save_clip_snippet': return enqueue('save_clip_snippet');
    case 'add_snippet': return addSnippet(text, true);
    case 'tab':
      if (!TABS.includes(text)) return;
      tab = TABS.indexOf(text);
      deleting = manage = false;
      filter = '';
      break;
    case 'mode':
      if (!modes().includes(text)) return;
      manage = text === modes()[1];
      deleting = false;
      break;
    case 'delete_mode': deleting = manage && text === '1'; break;
    case 'filter': filter = text.trim(); break;
    case 'clear_filter': filter = ''; break;
    default: return;
  }
  disarmClear();
  draw();
}

function unload() {
  if (unloaded) return;
  unloaded = true;
  panelOpen = false;
  cancelCapture();
  clearTimeout(noticeTimer);
  clearTimeout(echoTimer);
  disarmClear();
  clearIsland();
  for (const timer of activeWatchdogs) clearTimeout(timer);
  activeWatchdogs.clear();
  pending.length = 0;
  lastSelfWriteText = filter = '';
  actions = Object.create(null);
  for (const off of disposers) {
    try { off(); } catch {}
  }
  disposers.length = 0;
}

restore();
for (const [id, title] of [
  ['toggle_pause', t('暂停/恢复记录', 'Pause / Resume Capture')],
  ['copy_plain', PLAIN],
  ['clear_history', CLEAR],
]) {
  disposers.push(desk.commands.register(id, { title }, () => act({ act: id })));
}

disposers.push(
  desk.on('clipboard.changed', changed),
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
    disarmClear();
    filter = '';
    manage = deleting = false;
    draw();
  }),
  desk.on('set', () => {
    if (unloaded) return;
    if (desk.settings.island_tip !== '1') clearIsland();
    if (vault.history.length > maxHistory()) save({ history: vault.history });
    draw();
  }),
  desk.on('theme', draw),
  desk.on('unload', unload),
);
draw();
