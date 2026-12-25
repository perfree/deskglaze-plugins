param([string]$fest = '1')
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
$inv = [Globalization.CultureInfo]::InvariantCulture
$today = [datetime]::Today
$cal = [Globalization.ChineseLunisolarCalendar]::new()
$mon = '正二三四五六七八九十冬腊'
$dig = '一二三四五六七八九'
function T($a, $b) { if ($zh) { $a } else { $b } }
function Cut([string]$s, [int]$n) { if ($s.Length -le $n) { return $s }; if ([char]::IsHighSurrogate($s[$n - 1])) { $n-- }; $s.Substring(0, $n) + '…' }

# ---------- 日期 ----------
# 2 月 29 日在平年取 28 日
function Solar([int]$y, [int]$m, [int]$d) { [datetime]::new($y, $m, [math]::Min($d, [datetime]::DaysInMonth($y, $m))) }
# 当年没有这个闰月时按平月，没有三十时取月末
function Lunar([int]$y, [int]$m, [int]$d, [bool]$leap) {
    $k = $cal.GetLeapMonth($y)   # 闰月排在第几个，0 是没有；闰四月是 5
    $i = if ($k -and ($m -ge $k -or ($leap -and $m -eq $k - 1))) { $m + 1 } else { $m }
    $cal.ToDateTime($y, $i, [math]::Min($d, $cal.GetDaysInMonth($y, $i)), 0, 0, 0, 0)
}
# 腊月三十就是除夕，那年只有廿九也一样
function Eve($e) { $e.kind -eq 'lunar' -and $e.m -eq 12 -and $e.d -eq 30 }
# 下一次是哪天、第几年、有没有调整过
function Next($e) {
    $note = ''; $n = 0
    if ($e.kind -eq 'once') { $t = [datetime]::new($e.y, $e.m, $e.d) }
    elseif ($e.kind -eq 'year') {
        $y = $today.Year
        $t = Solar $y $e.m $e.d
        if ($t -lt $today) { $y++; $t = Solar $y $e.m $e.d }
        if ($t.Day -ne $e.d) { $note = T '按月末' 'month end' }
        if ($e.y) { $n = $y - $e.y }
    } else {
        $y = $cal.GetYear($today); $leap = $e.kind -eq 'leap'
        $t = Lunar $y $e.m $e.d $leap
        if ($t -lt $today) { $y++; $t = Lunar $y $e.m $e.d $leap }
        if ($leap -and $cal.GetLeapMonth($y) -ne $e.m + 1) { $note = T '按平月' 'regular month' }
        elseif ($cal.GetDayOfMonth($t) -ne $e.d -and !(Eve $e)) { $note = T '按月末' 'month end' }
        if ($e.y) { $n = $y - $e.y }
    }
    $e.date = $t; $e.days = ($t - $today).Days; $e.n = $n; $e.note = $note
}
function Entry($id, $kind, $y, $m, $d, $name) { @{ id = $id; kind = $kind; y = [int]$y; m = [int]$m; d = [int]$d; name = $name } }

# ---------- 识别输入 ----------
function Num([string]$s) {
    $s = $s -replace '初' -replace '廿', '二十' -replace '正', '一' -replace '冬', '十一' -replace '腊', '十二'
    if ($s -match '^\d+$') { return [int]$s }
    $a, $b = $s -split '十', 2
    if ($null -eq $b) { return $dig.IndexOf($a) + 1 }
    $(if ($a) { $dig.IndexOf($a) + 1 } else { 1 }) * 10 + $(if ($b) { $dig.IndexOf($b) + 1 } else { 0 })
}
$pre = '(?:(?<cal>农历|阴历|旧历|lunar)|公历|阳历)?\s*'
$forms = @(
    ($pre + '(?:(?<y>\d{4})\s*[-/.年]\s*)?(?<leap>闰|leap)?\s*(?<m>\d{1,2})\s*[-/.月]\s*(?<d>\d{1,2})\s*[日号]?'),
    ($pre + "(?:(?<y>\d{4})\s*年\s*)?(?<leap>闰)?(?<m>正|十[一二]|[${dig}十冬腊])月(?<d>初[${dig}十]|二十[$dig]?|廿[$dig]?|三十一?|十[$dig]?|[$dig])(?<day>[日号])?"),
    '(?:农历)?\s*(?<eve>除夕)'
)
# 日期写在名字后面或前面都行；认不出返回 $null，日期不存在返回 'bad'
function Parse([string]$s) {
    # 全角数字和标点
    $s = [regex]::Replace($s, '[０-９．／－]', { param($c) [string][char]([int]$c.Value[0] - 0xFEE0) }).Trim()
    $r = $null
    foreach ($f in $forms) {
        foreach ($p in "(?<![\d\-/.年月])(?:$f)\s*$", "^(?:$f)(?![\d\-/.])") {
            $r = [regex]::Match($s, $p, 'IgnoreCase, CultureInvariant')
            if ($r.Success) { break }
        }
        if ($r.Success) { break }
    }
    if (!$r.Success) { return $null }
    $name = Cut ($s.Remove($r.Index, $r.Length).Trim(" `t:：,，、|-".ToCharArray())) 60
    if (!$name) { $name = $r.Value.Trim() }
    $g = $r.Groups
    if ($g['eve'].Success) { return Entry 0 'lunar' 0 12 30 $name }
    $m = Num $g['m'].Value; $d = Num $g['d'].Value; $y = if ($g['y'].Success) { [int]$g['y'].Value } else { 0 }
    $leap = $g['leap'].Success
    # 「八月十五」按农历，「五月一日」按公历
    $cn = $g['m'].Value -notmatch '\d' -and (!$g['day'].Success -or ($g['m'].Value + $g['d'].Value) -match '[正冬腊初廿]')
    if ($m -lt 1 -or $m -gt 12 -or $d -lt 1 -or ($g['y'].Success -and $y -lt 1)) { return 'bad' }
    if ($g['cal'].Success -or $leap -or $cn) {
        if ($d -gt 30) { return 'bad' }
        $kind = if ($leap) { 'leap' } else { 'lunar' }
        if (!$y) { return Entry 0 $kind 0 $m $d $name }
        if ($y -lt 1901 -or $y -gt 2100) { return 'bad' }
        $t = Lunar $y $m $d $leap
        if ($t -le $today) { return Entry 0 $kind $y $m $d $name }
        return Entry 0 'once' $t.Year $t.Month $t.Day $name
    }
    if ($d -gt [datetime]::DaysInMonth($(if ($y) { $y } else { 2000 }), $m)) { return 'bad' }
    if (!$y) { return Entry 0 'year' 0 $m $d $name }
    Entry 0 $(if ([datetime]::new($y, $m, $d) -gt $today) { 'once' } else { 'year' }) $y $m $d $name
}

# ---------- 数据：编号|类型|年|月|日|名字，看不懂的行原样留着 ----------
$file = [IO.Path]::Combine($env:DESKGLAZE_DATA, 'dates.txt')
$list = [Collections.ArrayList]::new(); $other = [Collections.ArrayList]::new()
$warn = ''; $locked = $false; $max = 0
try {
    if ([IO.File]::Exists($file)) {
        foreach ($l in [IO.File]::ReadAllLines($file)) {
            if (!$l.Trim()) { continue }
            $e = $null
            if ($l -match '^(\d{1,8})\|(once|year|lunar|leap)\|(\d{1,4})\|(\d{1,2})\|(\d{1,2})\|(.+)$') {
                $e = Entry ([int]$Matches[1]) $Matches[2] $Matches[3] $Matches[4] $Matches[5] $Matches[6]
                try { Next $e } catch { $e = $null }
            }
            if ($e) { [void]$list.Add($e); $max = [math]::Max($max, $e.id) } else { [void]$other.Add($l) }
        }
    }
} catch { $locked = $true; $warn = T '数据文件暂时读不了，这次的改动不会保存' 'Cannot read the saved dates, changes are not saved' }

function Save {
    try {
        $v = [string[]]@(@($list | ForEach-Object { "$($_.id)|$($_.kind)|$($_.y)|$($_.m)|$($_.d)|$($_.name)" }) + @($other))
        [IO.File]::WriteAllLines("$file.tmp", $v)
        if ([IO.File]::Exists($file)) { [IO.File]::Replace("$file.tmp", $file, [NullString]::Value) } else { [IO.File]::Move("$file.tmp", $file) }
    } catch { $script:warn = T '没能保存，请检查磁盘空间和文件权限' 'Could not save, check disk space and permissions' }
}

$act, $arg = "$env:DESKGLAZE_ACTION" -split ':', 2
$sel = if ($act -eq 'sel') { $arg } else { '' }
$new = 0; $hint = $false
if (!$locked) {
    if ($act -eq 'add' -and "$env:DESKGLAZE_TEXT".Trim()) {
        $in = $env:DESKGLAZE_TEXT.Trim()
        $e = Parse $in
        if ($e -is [hashtable]) { try { Next $e } catch { $e = 'bad' } }
        if ($null -eq $e) { $hint = $true; $warn = T "没认出「$(Cut $in 40)」里的日期" "No date found in `"$(Cut $in 40)`"" }
        elseif ($e -is [string]) { $hint = $true; $warn = T "「$(Cut $in 40)」里的日期不存在" "The date in `"$(Cut $in 40)`" does not exist" }
        elseif ($list.Count -ge 100) { $warn = T '最多记 100 个日子，先删掉几个吧' 'Up to 100 dates, delete some first' }
        else { $new = $e.id = $max + 1; [void]$list.Add($e); Save }
    } elseif ($act -eq 'del') {
        # 按编号删，连点两次也不会误删下一个
        $e = @($list | Where-Object { "$($_.id)" -eq $arg })[0]
        if ($e) { $list.Remove($e); Save }
    }
}

# ---------- 排序 ----------
$all = @($list)
if ($fest -ne '0') {
    $w = $today.Year
    # 清明按公式算，2000–2099 年有效
    $qing = { param($y) $k = $y % 100; [int]([math]::Floor($k * 0.2422 + 4.81) - [math]::Floor($k / 4)) }
    $q = & $qing $w
    if ([datetime]::new($w, 4, $q) -lt $today) { $q = & $qing ($w + 1) }
    $all += @(
        (Entry 0 'year' 0 1 1 (T '元旦' "New Year's Day")), (Entry 0 'lunar' 0 1 1 (T '春节' 'Chinese New Year')),
        (Entry 0 'year' 0 4 $q (T '清明' 'Qingming')), (Entry 0 'year' 0 5 1 (T '劳动节' 'Labour Day')),
        (Entry 0 'lunar' 0 5 5 (T '端午' 'Dragon Boat')), (Entry 0 'lunar' 0 8 15 (T '中秋' 'Mid-Autumn')),
        (Entry 0 'year' 0 10 1 (T '国庆节' 'National Day'))
    ) | ForEach-Object { Next $_; $_ }
}
# 同一天的，自己加的排在节日前面
$i = 0
$sort = [Collections.Generic.SortedDictionary[string, object]]::new([StringComparer]::Ordinal)
foreach ($e in $all) { $sort['{0:D7}{1}{2:D4}' -f [math]::Abs($e.days), [int](!$e.id), $i] = $e; $i++ }
$soon = @($sort.Values | Where-Object { $_.days -ge 0 })
$past = @($sort.Values | Where-Object { $_.days -lt 0 })

# ---------- 显示 ----------
$week = if ($zh) { '周日', '周一', '周二', '周三', '周四', '周五', '周六' } else { 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat' }
function Day($t) {
    # 一年以内的不用写年份
    $n = ($t - $today).Days; $y = $n -ge 365 -or ($n -lt 0 -and $t.Year -ne $today.Year)
    if ($zh) { $t.ToString($(if ($y) { 'yyyy年M月d日' } else { 'M月d日' }), $inv) + ' ' + $week[[int]$t.DayOfWeek] }
    else { $week[[int]$t.DayOfWeek] + ', ' + $t.ToString($(if ($y) { 'MMM d, yyyy' } else { 'MMM d' }), $inv) }
}
function More($e) {
    if (Eve $e) { T '农历除夕' "lunar New Year's Eve" }
    elseif ($e.kind -in 'lunar', 'leap') {
        if ($zh) {
            $dn = if ($e.d -le 10) { '初' + "${dig}十"[$e.d - 1] } elseif ($e.d -lt 20) { '十' + $dig[$e.d - 11] } elseif ($e.d -eq 20) { '二十' } elseif ($e.d -lt 30) { '廿' + $dig[$e.d - 21] } else { '三十' }
            $(if ($e.kind -eq 'leap') { '闰' } else { '农历' }) + $mon[$e.m - 1] + '月' + $dn
        } else { "lunar $(if ($e.kind -eq 'leap') { 'leap ' })$($e.m)-$($e.d)" }
    }
    if ($e.n -gt 0) { T "第 $($e.n) 年" "year $($e.n)" }
    if ($e.note) { $e.note }
}
function Left($e) {
    $n = [math]::Abs($e.days); $s = if ($n -ne 1) { 's' }
    if (!$n) { T '今天' 'Today' } elseif ($e.days -lt 0) { T "已过 $n 天" "$n day$s ago" } else { T "还有 $n 天" "$n day$s left" }
}
# 自己加的点一下才出现删除按钮
function Act($e) { if ($e.id) { " act=$(if ("$($e.id)" -eq $sel) { 'none' } else { "sel:$($e.id)" })" } }
function Tools($e) {
    if (!$e.id -or "$($e.id)" -ne $sel) { return }
    "button $(T '删除' 'Delete') | icon=E74D color=#FF453A act=del:$($e.id)"
    "button $(T '取消' 'Cancel') | act=none"
}
function Row($e) {
    $o = "row $($e.name) | icon=$(if ($e.id) { 'E735 color=#FF9F0A' } else { 'E787' }) right=`"$(Left $e)`" sub=`"$((@(Day $e.date) + @(More $e)) -join ' · ')`"$(Act $e)"
    if ($e.days -lt 0) { $o = $o -replace ' color=#FF9F0A' ; $o += ' dim' }
    if ($e.id -and $e.id -eq $new) { $o += ' bold' }
    $o
    # 一行放不下的，点中后完整显示
    $m = @(More $e)
    if ($m.Count -gt 1 -and "$($e.id)" -eq $sel) { "text $($m -join ' · ') | dim size=11.5" }
    Tools $e
}

if ($soon.Count) {
    $e = $soon[0]
    "$(Cut $e.name 12) $(if (!$e.days) { T '今天' 'today' } else { T "$($e.days) 天" "$($e.days)d" }) | icon=E916"
} else { "$(T '倒数日' 'Countdown') | icon=E916" }
'==='
"title $(T '倒数日' 'Countdown') | right=`"$(T '今天' 'Today') $(Day $today)`""
"input $(T '例如 妈妈生日 农历8-15' 'e.g. Trip 2027-05-01') | act=add"
if ($warn) { "text $warn | color=#FF9F0A" }
if ($hint) {
    if ($zh) { 'text 可以这样写：旅行 2027-05-01（只一次）、发薪日 5-15（每年）、结婚纪念日 2020-06-18（每年，显示第几年）、妈妈生日 农历8-15、外公生日 农历闰四月初五、年夜饭 除夕 | dim size=11.5' }
    else { 'text Try: Trip 2027-05-01 (once), Party 5-15 (every year), Wedding 2020-06-18 (every year, counted), Mom lunar 8-15, Grandpa lunar leap 4-5 | dim size=11.5' }
}
'gap'
if ($soon.Count) {
    $e = $soon[0]
    $big = if (!$e.days) { T '今天' 'Today' } else { T "$($e.days) 天" "$($e.days) day$(if ($e.days -ne 1) { 's' })" }
    "big $big | color=#FF9F0A sub=`"$($e.name -replace '["|]')`" right=`"$(Day $e.date)`"$(Act $e)"
    $m = @(More $e)
    if ($m) { "text $($m -join ' · ') | dim size=11.5" }
    Tools $e
    if ($soon.Count -gt 1) { 'gap' }
    for ($i = 1; $i -lt $soon.Count; $i++) { Row $soon[$i] }
} elseif (!$list.Count) {
    "text $(T '还没有日子，在上面输入名字和日期，按回车添加' 'Nothing here yet. Type a name and a date above, then press Enter') | dim"
}
if ($past.Count) {
    "title $(T '已经过去' 'Past')"
    foreach ($e in $past) { Row $e }
}
