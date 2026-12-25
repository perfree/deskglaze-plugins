[Console]::OutputEncoding = [Text.Encoding]::UTF8
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
# 正在看的月份与今天相差几个月；重新打开超过 10 分钟后回到本月
$save = Join-Path $env:DESKGLAZE_DATA 'month.txt'
$off = 0
if ((Test-Path $save) -and ((Get-Date) - (Get-Item $save).LastWriteTime).TotalMinutes -lt 10) { [void][int]::TryParse((Get-Content $save -Raw).Trim(), [ref]$off) }
switch ($env:DESKGLAZE_ACTION) { 'prev' { $off-- } 'next' { $off++ } 'today' { $off = 0 } }
$off = [math]::Max(-600, [math]::Min(600, $off))
if ($env:DESKGLAZE_ACTION) { Set-Content $save $off }

$cal = New-Object Globalization.ChineseLunisolarCalendar
$mon = '正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'
$num = '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'
$fest = @{ '1-1' = '春节'; '1-15' = '元宵'; '5-5' = '端午'; '7-7' = '七夕'; '8-15' = '中秋'; '9-9' = '重阳'; '12-8' = '腊八' }
$solar = @{ '1-1' = '元旦'; '5-1' = '劳动节'; '6-1' = '儿童节'; '10-1' = '国庆节' }
function Lunar([datetime]$t) {
    if ($t -lt $cal.MinSupportedDateTime -or $t -gt $cal.MaxSupportedDateTime) { return $null }
    $y = $cal.GetYear($t); $m = $cal.GetMonth($t); $d = $cal.GetDayOfMonth($t); $leap = $cal.GetLeapMonth($y)
    $isLeap = $leap -gt 0 -and $m -eq $leap
    if ($leap -gt 0 -and $m -ge $leap) { $m-- }
    $dn = if ($d -le 10) { '初' + $num[$d - 1] } elseif ($d -lt 20) { '十' + $num[$d - 11] } elseif ($d -eq 20) { '二十' } elseif ($d -lt 30) { '廿' + $num[$d - 21] } else { '三十' }
    $mn = $(if ($isLeap) { '闰' } else { '' }) + $mon[$m - 1] + '月'
    $f = if (!$isLeap) { $fest["$m-$d"] }
    # 除夕：第二天是正月初一
    if (!$f -and $m -eq 12 -and $t.AddDays(1) -le $cal.MaxSupportedDateTime -and $cal.GetDayOfYear($t.AddDays(1)) -eq 1) { $f = '除夕' }
    [pscustomobject]@{ month = $mn; day = $dn; first = $d -eq 1; fest = $f; year = $y }
}
$now = (Get-Date).Date
$l = Lunar $now
"$($l.month)$($l.day)"
'==='
$first = (Get-Date -Year $now.Year -Month $now.Month -Day 1).Date.AddMonths($off)
"title $(if ($zh) { $first.ToString('yyyy年M月') } else { $first.ToString('MMMM yyyy', [Globalization.CultureInfo]::InvariantCulture) }) | right=`"$(if ($off) { if ($zh) { '回到今天' } else { 'Back to today' } } else { "$(if ($zh) { '今天' } else { 'Today' }) $($l.month)$($l.day)" })`" act=today"
foreach ($w in $(if ($zh) { '一', '二', '三', '四', '五', '六', '日' } else { 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun' })) { "cell $w | cols=7 dim" }
'line'
$t = $first.AddDays(-(([int]$first.DayOfWeek + 6) % 7))
$end = $first.AddMonths(1)
while ($t -lt $end -or $t.DayOfWeek -ne 'Monday') {
    $x = Lunar $t
    $s = $solar["$($t.Month)-$($t.Day)"]
    if (!$s -and $x) { $s = if ($x.fest) { $x.fest } elseif ($x.first) { $x.month } else { $x.day } }
    $o = "cell $($t.Day) | cols=7 sub=`"$s`""
    if ($t -eq $now) { $o += ' check=1 bold' }
    if ($t.Month -ne $first.Month) { $o += ' dim' }
    $o
    $t = $t.AddDays(1)
}
'gap'
"button $(if ($zh) { '上个月' } else { 'Previous' }) | icon=E76B act=prev"
"button $(if ($zh) { '下个月' } else { 'Next' }) | icon=E76C act=next"
