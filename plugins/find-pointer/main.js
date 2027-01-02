// 找指针：鼠标快速晃动时把系统指针放大一会儿，方便找回指针。
// 识别和换指针由同目录的 big-cursor.ps1 完成；这里负责分段监听、设置、顶栏和面板。
const EN = desk.lang === 'en';
const PS = 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{dir}\\big-cursor.ps1"';
const CYCLE = 40; // 每段监听多少秒，到点脚本自己退出并恢复指针，这里紧接着再开下一段
// 改设置或停用插件时，用来叫停在跑的那段监听（脚本里等这个命名事件，最多 15ms 就醒）
const STOP_EVENT = 'DGFindPointer-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const T = (zh, en) => (EN ? en : zh);
const clamp = (v, lo, hi, fallback) => {
  const n = v === '' || v == null ? NaN : Number(v);
  return isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function options() {
  const sens = ['0', '1', '2'].includes(desk.settings.sens) ? desk.settings.sens : '1';
  return {
    factor: clamp(desk.settings.factor, 1.5, 4, 3),
    hold: clamp(desk.settings.hold, 0.2, 3, 1),
    sens,
    glow: desk.settings.glow !== '0',
    label: desk.settings.label !== '0',
  };
}

let stopped = false;
let gen = 0;        // 设置变化后加一，让正在跑的那段监听结束后用新设置重开
let lanes = 0;      // 正在运行的监听循环数
let ready = false;  // 是否成功跑完过一段监听
let errorText = '';
let triggers = 0;   // 本次运行识别到的晃动次数
let lastAt = 0;     // 上次识别到的时间
let previewing = false;
let previewNote = ''; // 预览遇到监听正忙时的提示，几秒后自动消失
let noteTimer = 0;
let applyTimer = 0;
let appliedKey = '';

const keyOf = o => `${o.factor}|${o.hold}|${o.sens}|${o.glow ? 1 : 0}`;

function draw() {
  const o = options();
  desk.bar({ icon: 'E8B0', text: o.label ? T('找指针', 'Find pointer') : '' });
  const status = previewing
    ? T('正在放大…', 'Enlarging…')
    : errorText
      ? T('监听中断，正在重试', 'Interrupted, retrying')
      : ready
        ? T('正在监听', 'Listening')
        : T('启动中…', 'Starting…');
  const found = triggers > 0
    ? T(`${triggers} 次，最近 ${new Date(lastAt).toTimeString().slice(0, 8)}`, `${triggers} time(s), last ${new Date(lastAt).toTimeString().slice(0, 8)}`)
    : T('还没有', 'Not yet');
  desk.panel([
    { tag: 'row', text: T('状态', 'Status'), right: status, icon: errorText ? 'E783' : 'E8B0' },
    { tag: 'row', text: T('已找到', 'Found'), right: found, icon: 'E721' },
    ...(previewNote ? [{ tag: 'text', text: previewNote, dim: true }] : []),
    { tag: 'gap' },
    {
      tag: 'text',
      text: o.glow
        ? T(
            `左右或上下快速晃动鼠标就会放大并高亮指针；指针停下约 ${o.hold} 秒后自动恢复。`,
            `Shake the mouse left-right or up-down to enlarge and highlight the pointer; it returns to normal about ${o.hold} s after the pointer stops.`,
          )
        : T(
            `左右或上下快速晃动鼠标就会放大指针；指针停下约 ${o.hold} 秒后自动恢复。`,
            `Shake the mouse left-right or up-down to enlarge the pointer; it returns to normal about ${o.hold} s after the pointer stops.`,
          ),
      dim: true,
    },
    { tag: 'gap' },
    {
      tag: 'button',
      text: previewing ? T('放大中…', 'Enlarging…') : T('立即放大一次', 'Enlarge now'),
      icon: 'E8B0',
      act: 'preview',
      check: true,
    },
    { tag: 'button', text: T('恢复默认指针', 'Restore pointer'), icon: 'E7A7', act: 'restore' },
  ]);
  desk.menu([
    { text: T('立即放大一次', 'Enlarge now'), act: 'preview' },
    { text: T('恢复默认指针', 'Restore pointer'), act: 'restore' },
  ]);
}

function clearNote() {
  clearTimeout(noteTimer);
  noteTimer = 0;
  previewNote = '';
}

async function preview() {
  if (previewing) return;
  previewing = true;
  clearNote();
  draw();
  const o = options();
  try {
    const out = String(await desk.run(`${PS} -Test -Factor ${o.factor} -Hold ${o.hold} -Glow ${o.glow ? 1 : 0}`, { timeout: 14 }));
    errorText = '';
    if (/"busy"\s*:\s*true/.test(out)) {
      previewNote = T('指针正在放大，稍后再试', 'The pointer is busy; try again in a moment');
      noteTimer = setTimeout(() => { previewNote = ''; noteTimer = 0; draw(); }, 4000);
    }
  } catch (e) {
    errorText = String((e && e.message) || e);
    console.warn('preview: ' + errorText);
  } finally {
    previewing = false;
    draw();
  }
}

async function restore() {
  try {
    await desk.run(`${PS} -Restore`, { timeout: 10 });
  } catch (e) {
    console.warn('restore: ' + String((e && e.message) || e));
  }
}

async function signalStop() {
  try {
    await desk.run(
      `powershell.exe -NoProfile -NonInteractive -Command "try { [System.Threading.EventWaitHandle]::OpenExisting('${STOP_EVENT}').Set() } catch { }"`,
      { timeout: 8 },
    );
  } catch (e) {
    // 旧的监听还没起来或已经退出时，没有事件可通知，忽略即可
  }
}

async function lane(myGen) {
  lanes++;
  try {
    while (!stopped && myGen === gen) {
      const o = options();
      const cmd = `${PS} -Factor ${o.factor} -Hold ${o.hold} -Sens ${o.sens} -Seconds ${CYCLE} -Event ${STOP_EVENT} -Glow ${o.glow ? 1 : 0}`;
      try {
        const pending = desk.run(cmd, { timeout: CYCLE + 10 });
        if (!ready) {
          ready = true;
          draw();
        }
        const out = String(await pending);
        const m = /\{"triggers":(\d+)/.exec(out);
        if (!m) throw new Error('unexpected output: ' + out.slice(0, 80));
        ready = true;
        errorText = '';
        const n = Number(m[1]);
        if (n > 0) {
          triggers += n;
          lastAt = Date.now();
        }
        draw();
      } catch (e) {
        if (stopped || myGen !== gen) break;
        errorText = String((e && e.message) || e);
        console.warn('watch: ' + errorText);
        draw();
        await sleep(1500);
      }
    }
  } finally {
    lanes--;
    if (!stopped && myGen !== gen) ensure();
  }
}

function ensure() {
  if (!stopped && lanes === 0) lane(gen);
}

desk.on('act', ({ act }) => {
  if (act === 'preview') preview();
  else if (act === 'restore') restore();
});

desk.on('set', () => {
  clearNote();
  draw();
  gen++;
  signalStop();
  clearTimeout(applyTimer);
  applyTimer = setTimeout(() => {
    if (stopped) return;
    ensure();
    const o = options();
    const key = keyOf(o);
    if (key !== appliedKey) {
      appliedKey = key;
      preview(); // 改完倍数或保持时间，马上演示一次新效果
    }
  }, 350);
});

desk.on('unload', () => {
  stopped = true;
  clearNote();
  clearTimeout(applyTimer);
  signalStop();
  try {
    Promise.resolve(desk.run(`${PS} -Restore`, { timeout: 5 })).catch(() => {});
  } catch (e) {
    // 退出阶段不再做别的清理
  }
});

appliedKey = keyOf(options());
draw();
restore().finally(ensure);
