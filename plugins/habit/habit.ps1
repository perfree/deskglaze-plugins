[Console]::OutputEncoding = [Text.Encoding]::UTF8
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
$inv = [Globalization.CultureInfo]::InvariantCulture
$today = [DateTime]::Now.Date
$max = 50
function L($a, $b) { if ($zh) { $a } else { $b } }

# 每行一个习惯，用制表符隔开：编号、起始日期、从那天起每天一个字符（1 打过，0 没打）、名称
$file = [IO.Path]::Combine($env:DESKGLAZE_DATA, 'habits.txt')
$list = [Collections.ArrayList]::new()
$bad = 0; $busy = $false; $msg = ''
function Load {
    $list.Clear(); $script:bad = 0
    if (![IO.File]::Exists($file)) { return }
    try { $all = [IO.File]::ReadAllLines($file) } catch { $script:busy = $true; return }
    foreach ($l in $all) {
        $t = [DateTime]::MinValue
        if ($l -match '^([0-9a-f]+)\t((?:19|20)[0-9]{6})\t([01]*)\t(.*\S.*)$' -and [DateTime]::TryParseExact($matches[2], 'yyyyMMdd', $inv, 'None', [ref]$t)) {
            [void]$list.Add([pscustomobject]@{ id = $matches[1]; from = $t; days = $matches[3]; name = $matches[4] })
        } elseif ($l.Trim()) { $script:bad++ }
    }
}
function Save {
    $s = foreach ($h in $list) { $h.id, $h.from.ToString('yyyyMMdd', $inv), $h.days, $h.name -join "`t" }
    try {
        [IO.File]::WriteAllLines("$file.tmp", [string[]]@($s))
        # 有读不懂的行时，把原文件留作备份
        $old = if ($bad) { "$file.$([DateTime]::UtcNow.Ticks).bak" } else { [NullString]::Value }
        if ([IO.File]::Exists($file)) { [IO.File]::Replace("$file.tmp", $file, $old) } else { [IO.File]::Move("$file.tmp", $file) }
        $script:bad = 0
    } catch { $script:msg = L '没有保存成功，数据文件可能正被占用，请再试一次' 'Could not save, the data file may be in use. Please try again'; Load }
}
function Find($id) { foreach ($h in $list) { if ($h.id -eq $id) { return $h } } }
function Mark($h, [string]$v) {
    $i = ($today - $h.from).Days
    # 系统日期被调到起始日期之前
    if ($i -lt 0) { $h.days = $h.days.PadLeft($h.days.Length - $i, '0'); $h.from = $today; $i = 0 }
    $d = $h.days.PadRight($i + 1, '0')
    $h.days = $d.Substring(0, $i) + $v + $d.Substring($i + 1)
}
# 到今天为止的记录，最后一个字符是今天
function Past($h) {
    $n = [math]::Max(0, ($today - $h.from).Days + 1)
    $h.days.PadRight($n, '0').Substring(0, $n)
}
# 今天还没打不算断
function Streak([string]$s) {
    if ($s.EndsWith('0')) { $s = $s.Substring(0, $s.Length - 1) }
    $s.Length - 1 - $s.LastIndexOf([char]'0')
}
function Days($n) { if ($zh) { "$n 天" } elseif ($n -eq 1) { '1 day' } else { "$n days" } }

Load
# 正在看哪一页：list 打卡、browse 选习惯、习惯编号加月份；超过 3 分钟回到打卡页
$save = [IO.Path]::Combine($env:DESKGLAZE_DATA, 'view.txt')
$view = 'list'; $month = $today.AddDays(1 - $today.Day); $now = $month
if (([DateTime]::UtcNow - [IO.File]::GetLastWriteTimeUtc($save)).TotalMinutes -lt 3) {
    try { $v = [IO.File]::ReadAllText($save).Trim() -split ' '; $month = [DateTime]::ParseExact($v[1], 'yyyyMM', $inv); $view = $v[0] } catch { }
}
$ask = $false
$act, $arg = $env:DESKGLAZE_ACTION -split ':', 2
if ($busy) { $act = ''; $msg = L '数据文件正被别的程序占用，稍后再打开' 'The data file is in use, try again later' }
$h = Find $arg
switch ($act) {
    'add' {
        $t = ("$env:DESKGLAZE_TEXT" -replace '\p{Cc}', ' ').Trim()
        if ($t.Length -gt 40) { $t = $t.Substring(0, 40) -replace '[\uD800-\uDBFF]$' }
        if (!$t) { break }
        if (@($list | Where-Object { $_.name -eq $t }).Count) { $msg = L '已经有这个习惯了' 'You already have this habit'; break }
        if ($list.Count -ge $max) { $msg = L "最多 $max 个习惯，先删掉不用的" "Up to $max habits, delete one first"; break }
        [void]$list.Add([pscustomobject]@{ id = [DateTime]::UtcNow.Ticks.ToString('x'); from = $today; days = ''; name = $t })
        Save
    }
    # 动作写明结果而不是「切换」，连点两下也不会变回去
    'on' { if ($h) { Mark $h '1'; Save } }
    'off' { if ($h) { Mark $h '0'; Save } }
    'list' { $view = 'list' }
    'browse' { $view = 'browse' }
    'open' { $view = $arg; $month = $now }
    'prev' { $month = $month.AddMonths(-1) }
    'next' { $month = $month.AddMonths(1) }
    'now' { $month = $now }
    'ask' { $view = $arg; $ask = $true }
    'kill' { if ($h) { $list.Remove($h); Save; $view = if ($list.Count) { 'browse' } else { 'list' } } }
}
$one = Find $view
if ($one) {
    $first = $one.from.AddDays(1 - $one.from.Day)
    if ($month -lt $first) { $month = $first }
    if ($month -gt $now) { $month = $now }
} elseif ($view -ne 'browse' -or !$list.Count) { $view = 'list' }
if ($act) { try { [IO.File]::WriteAllText($save, "$view $($month.ToString('yyyyMM', $inv))") } catch { } }

$done = 0
foreach ($h in $list) { if ((Past $h).EndsWith('1')) { $done++ } }
if ($list.Count) { "$done/$($list.Count)" } else { L '打卡' 'Habits' }
'==='
if ($one -and $ask) {
    $n = (Past $one).Replace('0', '').Length
    "title $(L '删除这个习惯？' 'Delete this habit?') | bold"
    "text $($one.name) | bold"
    "text $(L "$n 次打卡记录会一起删除，不能恢复" "Its $n check-ins will be deleted too. This cannot be undone") | dim"
    "button $(L '取消' 'Cancel') | act=open:$($one.id)"
    "button $(L '删除' 'Delete') | icon=E74D color=#FF453A act=kill:$($one.id)"
} elseif ($one) {
    $s = Past $one
    $best = 0
    foreach ($r in $s.Split([char]'0')) { if ($r.Length -gt $best) { $best = $r.Length } }
    "title $($one.name) | right=`"$(L '返回' 'Back')`" act=browse"
    if ($msg) { "text $msg | color=#FF9F0A"; 'gap' }
    "cell $(L '当前连续' 'Streak') | cols=3 right=`"$(Days (Streak $s))`""
    "cell $(L '最长连续' 'Longest') | right=`"$(Days $best)`""
    "cell $(L '累计' 'Total') | right=`"$($s.Replace('0', '').Length)$(L ' 次' '')`""
    $m = if ($zh) { $month.ToString('yyyy年M月', $inv) } else { $month.ToString('MMMM yyyy', $inv) }
    $from = ($month - $one.from).Days
    $len = [DateTime]::DaysInMonth($month.Year, $month.Month)
    $grid = for ($d = 1; $d -le $len; $d++) {
        $i = $from + $d - 1
        $o = "cell $d | cols=7"
        if ($i -ge 0 -and $i -lt $s.Length -and $s[$i] -eq '1') { $o += ' check=1' }
        $t = $month.AddDays($d - 1)
        if ($t -eq $today) { $o += ' bold' } elseif ($t -gt $today) { $o += ' dim' }
        $o
    }
    $hit = @($grid -match 'check=1').Count
    "title $m | right=`"$(L "打卡 $hit 天" (Days $hit))`""
    foreach ($w in $(if ($zh) { '一', '二', '三', '四', '五', '六', '日' } else { 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun' })) { "cell $w | cols=7 dim" }
    'line'
    for ($i = ([int]$month.DayOfWeek + 6) % 7; $i -gt 0; $i--) { 'cell | cols=7' }
    $grid
    'gap'
    "button $(L '上个月' 'Previous') | icon=E76B $(if ($month -gt $first) { 'act=prev' } else { 'dim' })"
    "button $(L '下个月' 'Next') | icon=E76C $(if ($month -lt $now) { 'act=next' } else { 'dim' })"
    "button $(L '删除' 'Delete') | icon=E74D act=ask:$($one.id)"
} elseif ($view -eq 'browse') {
    "title $(L '打卡记录' 'History') | right=`"$(L '返回' 'Back')`" act=list"
    if ($msg) { "text $msg | color=#FF9F0A"; 'gap' }
    foreach ($h in $list) { "row $($h.name) | right=`"$(L "累计 $((Past $h).Replace('0', '').Length) 次" "$((Past $h).Replace('0', '').Length) total")  ›`" act=open:$($h.id)" }
} else {
    $m = if ($zh) { $today.ToString('M月d日', $inv) } else { $today.ToString('MMM d', $inv) }
    "title $(L '习惯打卡' 'Habits') | right=`"$m$(if ($list.Count) { " · $done/$($list.Count)" })`""
    "input $(L '添加习惯，按回车' 'Add a habit and press Enter') | act=add"
    if ($msg) { "text $msg | color=#FF9F0A" }
    if ($bad) { "text $(L "有 $bad 行数据读不懂，已跳过；下次保存时原文件会留作备份" "Skipped $bad unreadable lines. The original file is backed up on the next save") | color=#FF9F0A" }
    'gap'
    if (!$list.Count) { if (!$busy) { "text $(L '还没有习惯，先加一个吧，比如「喝水」' 'No habits yet. Add your first one, such as Reading') | dim" } }
    foreach ($h in $list) {
        $s = Past $h
        $on = $s.EndsWith('1')
        "row $($h.name) | check=$(if ($on) { "1 act=off:" } else { "0 act=on:" })$($h.id) right=`"$(L "连续 $(Streak $s) 天" "$(Streak $s)-day streak")`""
    }
    if ($list.Count) { 'gap'; "button $(L '查看记录' 'History') | icon=E787 act=browse" }
}
