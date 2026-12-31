// 顶栏虚拟键盘按钮：默认显示 Windows 11 触摸键盘（TabTip），也可在插件设置里换成经典屏幕键盘（osk.exe）
const EN = desk.lang === 'en';
const OSK = '%SystemRoot%\\System32\\osk.exe';
const TIP = '%ProgramFiles%\\Common Files\\microsoft shared\\ink\\TabTip.exe';
const SHOW = 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{dir}\\touch-keyboard.ps1"';

let busy = false;

function draw() {
  const label = desk.settings.label === '0' ? '' : (EN ? 'Keyboard' : '键盘');
  desk.bar({ icon: 'E765', text: label, act: 'open' });
}

async function openTouch() {
  if (busy) return;
  busy = true;
  try {
    const out = await desk.run(SHOW, { timeout: 15 });
    // TabTip 还没运行（UIHostNoLaunch 未注册）：直接启动 TabTip 会弹出触摸键盘
    if (String(out).includes('start-tabtip')) desk.open(TIP);
  } catch (e) {
    console.error(String(e));
  } finally {
    busy = false;
  }
}

desk.on('act', ({ act }) => {
  if (act !== 'open') return;
  if (desk.settings.mode === 'osk') desk.open(OSK);
  else openTouch();
});

desk.on('set', draw);
draw();
