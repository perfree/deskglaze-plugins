param([string]$all = '0', [string]$bar = '0')
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
function T($a, $b) { if ($zh) { $a } else { $b } }

$name = @{}
foreach ($p in [Diagnostics.Process]::GetProcesses()) { $name["$($p.Id)"] = $p.ProcessName }
# Windows 自己的进程；System 还代管 IIS 之类的网站，所以只隐藏它的固定端口
$sys = 'svchost', 'lsass', 'services', 'wininit', 'winlogon', 'csrss', 'smss', 'spoolsv', 'Idle'
$fixed = 139, 445, 2869, 5357, 5358, 5985, 5986, 10243, 47001

# Get-NetTCPConnection 要两秒多，netstat 只要几十毫秒。状态一栏会随系统语言变化，监听的特征是对方端口为 0
$list = @{}; $lines = 0
foreach ($l in & "$env:SystemRoot\System32\netstat.exe" -ano) {
    if ($l -notmatch '^\s*TCP\s+(\S+):(\d+)\s+\S+:0\s+.*?(\d+)\s*$') { continue }
    $lines++
    $addr = $Matches[1]; $port = [int]$Matches[2]; $id = $Matches[3]
    $who = if ($name[$id]) { $name[$id] } else { T '未知程序' 'Unknown' }
    $isSys = $who -in $sys -or ($id -eq '4' -and $port -in $fixed)
    # 同一程序在 IPv4 和 IPv6 上监听同一端口，合并成一条
    $k = "$port/$id"
    if (!$list[$k]) { $list[$k] = [pscustomobject]@{ port = $port; id = $id; who = $who; sys = $isSys; local = $false; any = $false; ip = '' } }
    $x = $list[$k]
    if ($addr -match '^127\.|^\[::1\]$') { $x.local = $true } elseif ($addr -in '0.0.0.0', '[::]') { $x.any = $true } elseif (!$x.ip -or $addr -notlike '`[*') { $x.ip = $addr }
}
$show = @($list.Values | Where-Object { $all -eq '1' -or !$_.sys } | Sort-Object port, who)
$hidden = $list.Count - $show.Count

if ($bar -ne '0' -and $show.Count) { "$($show.Count)" } else { '| icon=E968' }
'==='
"title $(T '本地端口' 'Local ports') | right=`"$($show.Count) $(T '个监听中' 'listening')`" act=refresh"
if (!$lines) { "text $(T '没能读到端口列表，点标题右侧重试' 'Could not read the port list, click the top right to retry') | color=#FF9F0A"; exit }
if (!$show) { "text $(T '没有程序在监听端口' 'No apps are listening') | dim" }
foreach ($x in $show | Select-Object -First 150) {
    $open = $x.any -or $x.ip
    $right = if ($open) { T '对外开放' 'Open to network' } else { T '仅本机' 'This PC only' }
    # 只绑定在某个网卡地址上时，localhost 打不开
    $h = if (!$x.any -and !$x.local -and $x.ip -match '^[\d.]+$') { $x.ip } else { 'localhost' }
    "row $($x.port) | icon=$(if ($open) { 'E774' } else { 'E72E' }) right=`"$right`" sub=`"$($x.who -replace '["|]') · PID $($x.id)`" open=`"http://${h}:$($x.port)`"$(if ($open) { ' color=#FF9F0A' })"
}
if ($show.Count -gt 150) { "text $(T "还有 $($show.Count - 150) 个没有列出" "$($show.Count - 150) more not shown") | dim" }
'gap'
if ($hidden) { "text $(T "已隐藏 $hidden 个系统端口，可在插件设置里显示" "$hidden system ports hidden, show them in the plugin settings") | dim size=11" }
"text $(T '「对外开放」指监听了网卡地址，外面能否连上还要看防火墙' 'Open to network means it listens beyond this PC, the firewall may still block it') | dim size=11"
