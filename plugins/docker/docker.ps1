[Console]::OutputEncoding = [Text.Encoding]::UTF8
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
function T($a, $b) { if ($zh) { $a } else { $b } }
function Clean($s) { ("$s" -replace '["|\s]+', ' ').Trim() }

# 运行 docker 并限时。code：-1 没有安装，-2 超时，其余是退出码
function Run($line, $secs) {
    $i = New-Object Diagnostics.ProcessStartInfo 'docker', $line
    $i.UseShellExecute = $false; $i.CreateNoWindow = $true
    $i.RedirectStandardOutput = $true; $i.RedirectStandardError = $true
    $i.StandardOutputEncoding = [Text.Encoding]::UTF8; $i.StandardErrorEncoding = [Text.Encoding]::UTF8
    try { $p = [Diagnostics.Process]::Start($i) } catch { return @{ code = -1 } }
    $o = $p.StandardOutput.ReadToEndAsync(); $e = $p.StandardError.ReadToEndAsync()
    if (!$p.WaitForExit($secs * 1000)) { try { $p.Kill() } catch {}; return @{ code = -2 } }
    [void][Threading.Tasks.Task]::WaitAll(@($o, $e), 2000)
    @{ code = $p.ExitCode; out = $(if ($o.IsCompleted) { $o.Result }); err = $(if ($e.IsCompleted) { $e.Result }) }
}
# 出问题时的说明页
function Stuck($head, $body, $detail) {
    '| icon=E7B8'
    '==='
    "title $(T 'Docker 容器' 'Docker containers') | right=`"$(T '刷新' 'Refresh')`" act=refresh"
    "text $head | bold"
    "text $body | dim"
    if ($detail) { "text $(Clean $detail) | dim size=11" }
    exit
}
# 「0.0.0.0:8080->80/tcp, [::]:8080->80/tcp」→ 能在浏览器打开的端口，IPv4 和 IPv6 合并
function Ports($s) {
    $seen = @{}
    foreach ($m in [regex]::Matches("$s", '(?<h>[^\s,]+):(?<a>\d+)(-(?<b>\d+))?->(?<c>\d+)(-\d+)?/tcp')) {
        $a = [int]$m.Groups['a'].Value; $b = if ($m.Groups['b'].Success) { [int]$m.Groups['b'].Value } else { $a }
        # 绑定在某个具体地址上的端口，用 localhost 打不开
        $h = $m.Groups['h'].Value
        if ($h -notmatch '^\d+(\.\d+){3}$' -or $h -match '^(0|127)\.') { $h = 'localhost' }
        for ($p = $a; $p -le $b -and $seen.Count -lt 20; $p++) {
            if ($seen["$h$p"]) { continue }
            $seen["$h$p"] = 1
            [pscustomobject]@{ port = $p; to = [int]$m.Groups['c'].Value + $p - $a; url = "http://${h}:$p" }
        }
    }
}
# 「Up 3 hours (healthy)」→「已运行 3 小时 (健康)」，不认识的词保持原样
$words = @(
    '^Up Less than a second', '刚刚启动', '^Up (About )?an? ', '已运行 1 ', '^Up ', '已运行 ', '^Exited ', '已退出 ', '^Created$', '未启动过', '^Restarting ', '正在重启 ', '^Dead$', '已失效', '^Removal In Progress$', '正在删除',
    'Less than a second ago', '刚刚', '(About )?an? (?=minute|hour)', '1 ', ' seconds?', ' 秒', ' minutes?', ' 分钟', ' hours?', ' 小时', ' days?', ' 天', ' weeks?', ' 周', ' months?', ' 个月', ' years?', ' 年', ' ago', '前',
    '\(healthy\)', '(健康)', '\(unhealthy\)', '(不健康)', '\(health: starting\)', '(检查中)', '\(Paused\)', '(已暂停)'
)
function Status($s) {
    $s = Clean $s
    if ($zh) { for ($k = 0; $k -lt $words.Count; $k += 2) { $s = $s -creplace $words[$k], $words[$k + 1] } }
    $s
}

# 动作只带容器 ID，不是十六进制就当作普通刷新
$act, $id = "$env:DESKGLAZE_ACTION" -split ':', 2
if ($id -cnotmatch '^[0-9a-f]{12,64}\z') { $act = $id = '' }
$note = ''
if ($act -cin 'start', 'stop', 'restart') {
    # 停止时 docker 默认先等容器 10 秒再强制结束
    $r = Run "$act $id" 25
    if ($r.code -eq -2) { $note = T 'Docker 还在处理，过几秒再点「刷新」看结果' 'Docker is still working on it, refresh in a few seconds' }
    elseif ($r.code -gt 0) { $note = "$(T '操作没有成功：' 'That did not work: ')$(Clean $r.err)" }
}

# 不加 --size=false 时，{{json .}} 会让引擎计算每个容器的磁盘占用，很慢
$r = Run 'ps -a --size=false --format "{{json .}}"' 6
if ($r.code -eq -1) { Stuck (T '没有找到 docker 命令' 'The docker command was not found') (T '安装 Docker Desktop 后重新打开面板；刚装好的话，需要重启琉璃桌面。' 'Install Docker Desktop and open this panel again. If you just installed it, restart DeskGlaze first.') }
if ($r.code -eq -2) { Stuck (T 'Docker 没有回应' 'Docker is not responding') (T '引擎可能正在启动，稍等一会儿再刷新。' 'The engine may be starting. Wait a moment, then refresh.') }
if ($r.code -and $r.err -match 'error during connect|Cannot connect to the Docker daemon|failed to connect to the docker API|daemon is not running') {
    Stuck (T 'Docker 引擎没有运行' 'The Docker engine is not running') (T '需要时请自己打开 Docker Desktop，启动完成后点「刷新」。' 'Open Docker Desktop when you need it, then refresh once it is ready.')
}
if ($r.code) { Stuck (T 'Docker 返回了错误' 'Docker returned an error') (T '如果引擎正在启动，稍等一会儿再刷新。' 'If the engine is starting, wait a moment and refresh.') $r.err }

$bad = 0
$all = @(foreach ($l in "$($r.out)" -split '\r?\n') {
    if (!$l.Trim()) { continue }
    try { $c = ConvertFrom-Json $l -ErrorAction Stop } catch { $bad++; continue }
    if ($c.ID -cnotmatch '^[0-9a-f]{12,64}\z') { $bad++; continue }
    # 较旧的版本没有 State
    $state = if ($c.State) { $c.State } elseif ($c.Status -like '*(Paused)*') { 'paused' } elseif ($c.Status -like 'Up*') { 'running' } else { 'exited' }
    [pscustomobject]@{ id = $c.ID; name = Clean $c.Names; image = Clean $c.Image; state = $state; status = Status $c.Status; ports = @(Ports $c.Ports) }
})
$up = @($all | Where-Object { $_.state -eq 'running' })
if ($up.Count) { "$($up.Count)" } else { '| icon=E7B8' }
'==='
function Color($c) { if ($c.state -eq 'running') { if ($c.status -match '不健康|unhealthy') { ' color=#FF9F0A' } else { ' color=#30D158' } } elseif ($c.state -in 'paused', 'restarting') { ' color=#FF9F0A' } }

$c = if ($id) { $all | Where-Object { $_.id.StartsWith($id) -or $id.StartsWith($_.id) } | Select-Object -First 1 }
if ($c) {
    "title $($c.name) | right=`"$(T '返回列表' 'Back to list')`" act=list"
    if ($note) { "text $note | color=#FF9F0A"; 'gap' }
    "row $($c.status) | icon=E9D9 right=`"$(T '状态' 'Status')`"$(Color $c)"
    "row $($c.image) | icon=E7B8 right=`"$(T '镜像' 'Image')`""
    'gap'
    foreach ($p in $c.ports) { "row $($p.port) | icon=E774 right=`"$(T '打开' 'Open') $($p.url)`" sub=`"$(T '容器内端口' 'Container port') $($p.to)`" open=`"$($p.url)`"" }
    if (!$c.ports) { "text $(if ($c.state -eq 'running') { T '没有映射到本机的端口' 'No ports are published to this PC' } else { T '启动后才能看到端口' 'Ports appear once it is running' }) | dim" }
    'gap'
    if ($c.state -in 'running', 'paused', 'restarting') {
        "button $(T '停止' 'Stop') | icon=E71A act=stop:$($c.id)"
        "button $(T '重启' 'Restart') | icon=E777 act=restart:$($c.id)"
    } else { "button $(T '启动' 'Start') | icon=E768 check=1 act=start:$($c.id)" }
    "button $(T '刷新' 'Refresh') | icon=E72C act=show:$($c.id)"
    exit
}

"title $(T 'Docker 容器' 'Docker containers') | right=`"$($up.Count) $(T '个运行中' 'running') / $($all.Count)`" act=refresh"
if ($id) { "text $(T '这个容器已经不在了' 'That container no longer exists') | color=#FF9F0A"; 'gap' }
if ($bad) { "text $(T "有 $bad 行 docker 的输出没能识别" "$bad lines of docker output were not recognized") | color=#FF9F0A"; 'gap' }
if (!$all -and !$bad) { "text $(T '还没有容器' 'No containers yet') | dim" }
# 运行中的在前，其余按 docker 给出的顺序（新建的在前）
$rows = $up + @($all | Where-Object { $_.state -ne 'running' })
foreach ($c in $rows | Select-Object -First 80) {
    $p = @($c.ports | Select-Object -First 2 | ForEach-Object { ":$($_.port)" }) -join ' '
    if ($c.ports.Count -gt 2) { $p += " +$($c.ports.Count - 2)" }
    "row $($c.name) | icon=E7B8 right=`"$p`" sub=`"$($c.status) · $($c.image)`" act=show:$($c.id)$(Color $c)$(if ($c.state -ne 'running') { ' dim' })"
}
if ($rows.Count -gt 80) { "text $(T "还有 $($rows.Count - 80) 个没有列出" "$($rows.Count - 80) more not shown") | dim" }
