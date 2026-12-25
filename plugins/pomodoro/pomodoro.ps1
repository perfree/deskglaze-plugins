param([string]$focus, [string]$short, [string]$long, [string]$rounds, [string]$auto)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
function L($a, $b) { if ($zh) { $a } else { $b } }

# 倒计时、提醒、到点唤醒都要主程序支持
if (!$env:DESKGLAZE_API) {
    L '番茄钟：请更新 DeskGlaze | icon=E7BA' 'Pomodoro: update DeskGlaze | icon=E7BA'
    '==='
    "title $(L '番茄钟' 'Pomodoro')"
    "row $(L '需要更新 DeskGlaze' 'DeskGlaze needs an update') | icon=E7BA color=#FF9F0A bold"
    "text $(L '现在的版本还不能倒计时和到点提醒。请在「设置 → 系统」里检查更新，更新后就能使用。' 'This version cannot count down or remind you yet. Check for updates in Settings > System, then come back.') | dim"
    "button $(L '打开下载页' 'Open downloads') | icon=E896 check=1 open=https://github.com/perfree/deskglaze/releases"
    exit
}

$inv = [Globalization.CultureInfo]::InvariantCulture
function Num($s, $def) { $n = 0.0; if ([double]::TryParse($s, 'Float', $inv, [ref]$n) -and $n -gt 0 -and $n -le 600) { $n } else { $def } }
$secs = @{ focus = [long](60 * (Num $focus 25)); short = [long](60 * (Num $short 5)); long = [long](60 * (Num $long 15)) }
$rounds = [int](Num $rounds 4)
$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
function Local($t) { [DateTimeOffset]::FromUnixTimeSeconds($t).LocalDateTime }

# 第一行是状态：阶段 idle/run/pause 截止时刻 剩余秒数 总秒数 这一轮完成几个；之后每天一行：日期 个数 分钟。
# 放在一个文件里一次写入，状态和计数不会对不上
$file = Join-Path $env:DESKGLAZE_DATA 'state.txt'
$phase = 'focus'; $mode = 'idle'; [long]$end = 0; [long]$left = 0; [long]$total = 0; $round = 0
$days = @{}
$was = try { [IO.File]::ReadAllText($file) } catch { '' }
foreach ($l in $was -split "`r?`n") {
    if ($l -match '^(focus|short|long) (idle|run|pause) (\d{1,11}) (\d{1,6}) (\d{1,6}) (\d{1,2})$') {
        $phase = $Matches[1]; $mode = $Matches[2]; $end = $Matches[3]; $left = $Matches[4]; $total = $Matches[5]; $round = [int]$Matches[6]
    } elseif ($l -match '^(\d{4}-\d\d-\d\d) (\d{1,4}) (\d{1,5})$') { $days[$Matches[1]] = @([int]$Matches[2], [int]$Matches[3]) }
}
if ($mode -ne 'idle' -and !$total) { $mode = 'idle' }
# 系统时间被往回调了：最多再等一整段
if ($mode -eq 'run' -and $end - $now -gt $total) { $end = $now + $total }

function Enter($p, $go) {
    $script:phase = $p; $script:mode = 'idle'
    if ($go) { $script:mode = 'run'; $script:total = $secs[$p]; $script:end = $now + $secs[$p] }
}
function After { if ($phase -ne 'focus') { 'focus' } elseif ($round -ge $rounds) { 'long' } else { 'short' } }
$name = @{ focus = L '专注' 'Focus'; short = L '短休息' 'Short break'; long = L '长休息' 'Long break' }
function Mins($s) { $m = [math]::Max(1, [math]::Round($s / 60)); L "$m 分钟" "$m min" }

$say = ''
if ($mode -eq 'run' -and $end -le $now) {
    # 到点。计数记在到点的那一天；睡眠、关机、全屏时错过太久的，不自动开始下一段
    $late = $now - $end; $done = $phase; $at = (Local $end).ToString('HH:mm', $inv)
    if ($done -eq 'focus') {
        $d = (Local $end).ToString('yyyy-MM-dd', $inv)
        $old = if ($days[$d]) { $days[$d] } else { 0, 0 }
        $days[$d] = @(($old[0] + 1), ($old[1] + [int][math]::Round($total / 60)))
        $round++
    } elseif ($done -eq 'long') { $round = 0 }
    $go = $auto -ne '0' -and $late -le 120
    Enter (After) $go
    $next = "$($name[$phase]) $(Mins $secs[$phase])"
    $sub = if ($late -gt 120) { L "$at 就到点了，点这里继续" "Ended at $at, click to continue" } elseif ($go) { L "已开始$next" "Now: $next" } else { L "接下来$next，点这里开始" "Next: $next, click to start" }
    if ($late -le 3600) { $say = "notify $(if ($done -eq 'focus') { L '专注完成，休息一下' 'Focus done, take a break' } else { L '休息结束，继续专注' 'Break over, back to focus' }) | sub=`"$sub`" icon=$(if ($done -eq 'focus') { 'EC32' } else { 'E916' })" }
} else {
    switch ($env:DESKGLAZE_ACTION) {
        'start' { if ($mode -eq 'idle') { Enter $phase $true } }
        'pause' { if ($mode -eq 'run') { $left = $end - $now; $mode = 'pause' } }
        'resume' { if ($mode -eq 'pause') { $end = $now + $left; $mode = 'run' } }
        # 跳过的专注不计数；跳过长休息也算一轮结束
        'skip' {
            $go = $mode -ne 'idle' -and $auto -ne '0'
            if ($phase -eq 'long') { $round = 0 }
            Enter $(if ($phase -eq 'focus') { 'short' } else { 'focus' }) $go
        }
        'stop' { $round = 0; Enter 'focus' $false }
    }
}

$keep = [string[]]@($days.Keys); [Array]::Sort($keep)
$text = (@("$phase $mode $end $left $total $round") + @($keep[-60..-1] | ForEach-Object { "$_ $($days[$_][0]) $($days[$_][1])" })) -join "`n"
$bad = $false
if ($text -ne $was) {
    try {
        [IO.File]::WriteAllText("$file.tmp", $text)
        if ([IO.File]::Exists($file)) { [IO.File]::Replace("$file.tmp", $file, [NullString]::Value) } else { [IO.File]::Move("$file.tmp", $file) }
    } catch { $bad = $true }
}

# 写法和主程序的 {left:…} 一致
function Clock($s) { $h = [math]::Floor($s / 3600); $m = [math]::Floor($s / 60); if ($h) { '{0}:{1:00}:{2:00}' -f $h, ($m % 60), ($s % 60) } else { '{0:00}:{1:00}' -f $m, ($s % 60) } }
$rest = $phase -ne 'focus'
$color = if ($rest) { '#30D158' } else { '#FF5E57' }
$icon = if ($rest) { 'EC32' } else { 'E916' }
# 顶栏
switch ($mode) {
    'run' { "{left:$end} | icon=$icon$(if ($rest) { " color=$color" })" }
    'pause' { "$(Clock $left) | icon=E769" }
    default { if ($rest -or $round) { "$($name[$phase]) | icon=$icon" } else { "| icon=$icon" } }
}
'==='
if ($say) { $say }
if ($mode -eq 'run') { "wake $end" }
# 灵动岛：计时的时候才上岛，暂停了只当小圆点；旧版本会跳过这一行
if ($mode -eq 'run') { "island $($name[$phase]) {left:$end} | color=$color value={left:${end}:$total} sub=`"$(L "$((Local $end).ToString('HH:mm', $inv)) 结束" "Ends at $((Local $end).ToString('HH:mm', $inv))")`"" }
elseif ($mode -eq 'pause') { "island $($name[$phase]) $(Clock $left) | icon=E769 color=$color level=passive sub=`"$(L '已暂停' 'Paused')`"" }
$nth = [math]::Min($rounds, $round + $(if ($rest) { 0 } else { 1 }))
"title $(L '番茄钟' 'Pomodoro') | right=`"$(if ($rest) { L "已完成 $nth / $rounds" "$nth of $rounds done" } else { L "第 $nth / $rounds 个" "$nth of $rounds" })`""
switch ($mode) {
    'run' {
        "big {left:$end} | icon=$icon color=$color sub=`"$($name[$phase])`""
        "bar $(L "$((Local $end).ToString('HH:mm', $inv)) 结束" "Ends at $((Local $end).ToString('HH:mm', $inv))") | dim color=$color value={left:${end}:$total}"
        "button $(L '暂停' 'Pause') | icon=E769 check=1 color=$color act=pause"
    }
    'pause' {
        "big $(Clock $left) | icon=$icon color=$color sub=`"$($name[$phase])`""
        "bar $(L '已暂停' 'Paused') | dim color=$color value=$([math]::Round($left * 100 / $total, 1).ToString($inv))"
        "button $(L '继续' 'Resume') | icon=E768 check=1 color=$color act=resume"
    }
    default {
        "big $(Clock $secs[$phase]) | icon=$icon color=$color sub=`"$($name[$phase])`""
        "bar $(L '还没开始' 'Not started') | dim color=$color value=100 right=`"$(Mins $secs[$phase])`""
        "button $(L '开始' 'Start') | icon=E768 check=1 color=$color act=start"
    }
}
if ($mode -ne 'idle' -or $rest) { "button $(L '跳过' 'Skip') | icon=E893 act=skip" }
if ($mode -ne 'idle' -or $rest -or $round) { "button $(L '结束' 'End') | icon=E71A act=stop" }
if ($bad) { "text $(L '没能保存记录，请检查磁盘空间' 'Could not save, check your disk space') | color=#FF9F0A" }
'gap'
$week = if ($zh) { '周日', '周一', '周二', '周三', '周四', '周五', '周六' } else { 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat' }
$today = (Local $now).Date; $data = @(); $labels = @()
foreach ($k in 6..0) {
    $d = $today.AddDays(-$k); $v = $days[$d.ToString('yyyy-MM-dd', $inv)]
    $data += if ($v) { $v[0] } else { 0 }
    $labels += if ($k) { $week[[int]$d.DayOfWeek] } else { L '今天' 'Today' }
}
$v = $days[$today.ToString('yyyy-MM-dd', $inv)]; $sum = 0; $data | ForEach-Object { $sum += $_ }
$m = if ($v) { $v[1] } else { 0 }
"cell $(L '今天完成' 'Done today') | right=`"$(L "$($data[6]) 个" $data[6])`""
"cell $(L '今天专注' 'Focused') | right=`"$(if ($m -ge 60) { L "$([math]::Floor($m / 60)) 小时 $($m % 60) 分" "$([math]::Floor($m / 60))h $($m % 60)m" } else { L "$m 分钟" "$m min" })`""
'gap'
"chart $(L '近 7 天' 'Last 7 days') | right=`"$(L "共 $sum 个" "$sum in total")`" color=#FF5E57 data=$($data -join ',') labels=`"$($labels -join ',')`""
