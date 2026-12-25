param([string]$bar = 'day', [string]$cur = '')
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
$inv = [Globalization.CultureInfo]::InvariantCulture
$today = [DateTime]::Now.Date
$now = $today.AddDays(1 - $today.Day)
$page = 10
# 清单里在符号前加了等号，这样「-」开头的符号不会被当成参数名
$cur = ($cur -replace '^=' -replace '[|"\p{C}]').Trim()
if ($cur.Length -gt 6) { $cur = $cur.Substring(0, 6) }
function L($a, $b) { if ($zh) { $a } else { $b } }
function Money([decimal]$v) { $cur + $v.ToString('#,##0.00', $inv) }
function Day([DateTime]$d) { if ($zh) { $d.ToString('M月d日', $inv) } else { $d.ToString('MMM d', $inv) } }

# 账本是一个 CSV：日期,金额,备注；支出是负数，收入是正数
$file = [IO.Path]::Combine($env:DESKGLAZE_DATA, 'ledger.csv')
$text = ''; $stamp = 0; $legacy = $false; $msg = ''; $busy = $false; $undo = ''; $lost = 0
function Load {
    $script:text = ''; $script:stamp = 0
    if (![IO.File]::Exists($file)) { return }
    try {
        # 表格软件开着这个文件时也能读
        $f = [IO.File]::Open($file, 'Open', 'Read', 'ReadWrite, Delete')
        try { $m = [IO.MemoryStream]::new(); $f.CopyTo($m); $b = $m.ToArray() } finally { $f.Close() }
        $script:stamp = [IO.File]::GetLastWriteTimeUtc($file).Ticks
    } catch { $script:busy = $true; return }
    # 有些表格软件会另存成系统编码；系统编码就是 UTF-8 时按中文 GBK 读
    try { $t = [Text.UTF8Encoding]::new($false, $true).GetString($b) } catch {
        $e = [Text.Encoding]::Default
        if ($e.CodePage -eq 65001) { $e = [Text.Encoding]::GetEncoding(936) }
        $t = $e.GetString($b); $script:legacy = $true
    }
    $script:text = $t.TrimStart([char]0xFEFF)
}
function Save([string]$t) {
    try {
        [IO.File]::WriteAllText("$file.tmp", $t, [Text.UTF8Encoding]::new($true))
        # 原来不是 UTF-8 的，转换前留一份备份
        $old = if ($legacy) { "$file.$([DateTime]::UtcNow.Ticks).bak" } else { [NullString]::Value }
        if ([IO.File]::Exists($file)) { [IO.File]::Replace("$file.tmp", $file, $old) } else { [IO.File]::Move("$file.tmp", $file) }
        $script:legacy = $false
        Load
        $true
    } catch { $false }
}
# 匹配一笔；年月留空时匹配任意月份
function Pattern([string]$y = '[0-9]{4}', [string]$m = '(?:0?[1-9]|1[0-2])') {
    [regex]('(?m)^"?(?<y>' + $y + ')[-/](?<m>0?' + $m + ')[-/](?<d>0?[1-9]|[12][0-9]|3[01])(?![0-9])[^,\r\n]*,' +
        '(?:(?<a>[+-]?[0-9]{1,15}(?:\.[0-9]{1,8})?)|"(?<a>[+-]?[0-9][0-9,]{0,15}(?:\.[0-9]{1,8})?)")(?=,|\r?$)' +
        '(?:,(?<n>"[^"]*(?:""[^"]*)*"|[^,\r\n]*))?[^\r\n]*\r?$')
}
function Amount($x) { [decimal]::Parse($x.Groups['a'].Value, 'AllowLeadingSign, AllowDecimalPoint, AllowThousands', $inv) }
# 开头是 = + - @ 的备注前面加单引号，表格软件就不会当成公式；读的时候去掉
function Pack([string]$s) {
    if ($s -match "^'*[=+\-@＝＋－＠]") { $s = "'" + $s }
    if ($s -match '[",]') { '"' + $s.Replace('"', '""') + '"' } else { $s }
}
function Note($x) {
    $s = $x.Groups['n'].Value
    if ($s.Length -gt 1 -and $s[0] -eq '"' -and $s[-1] -eq '"') { $s = $s.Substring(1, $s.Length - 2).Replace('""', '"') }
    if ($s -match "^'+[=+\-@＝＋－＠]") { $s = $s.Substring(1) }
    $s = ($s -replace '\s+', ' ').Trim()
    if ($s) { $s } elseif ((Amount $x) -gt 0) { L '收入' 'Income' } else { L '支出' 'Expense' }
}
# 某个月的合计、每日支出，和按时间倒序的每一笔
function Month([DateTime]$t) {
    $n = [DateTime]::DaysInMonth($t.Year, $t.Month)
    $day = [decimal[]]::new($n + 1); $in = [decimal]0; $out = [decimal]0
    $key = [Collections.Generic.List[long]]::new(); $row = [Collections.Generic.List[object]]::new()
    foreach ($x in (Pattern $t.Year $t.Month).Matches($text)) {
        $d = [int]$x.Groups['d'].Value
        if ($d -gt $n) { $script:lost++; continue }
        $v = Amount $x
        if ($v -gt 0) { $in += $v } else { $out -= $v; $day[$d] -= $v }
        $key.Add([long]$d * 1000000000 + $x.Index); $row.Add($x)
    }
    $key = $key.ToArray(); $row = $row.ToArray()
    [Array]::Sort($key, $row); [Array]::Reverse($row)
    [pscustomobject]@{ in = $in; out = $out; day = $day; row = $row }
}
# 「昨天 打车 32.5」→ 日期、带符号的金额、备注；看不懂时返回一句提示
function Parse([string]$s) {
    $s = ($s -replace '\p{Cc}', ' ').Trim()
    $d = $today; $raw = $s
    $word = @{ '今天' = 0; '昨天' = -1; '前天' = -2; 'today' = 0; 'yesterday' = -1 }
    if ($s -match '^(今天|昨天|前天)的?\s*(.+)$' -or $s -match '^(today|yesterday)\s+(.+)$') { $d = $today.AddDays($word[$matches[1]]); $s = $matches[2] }
    elseif ($s -match '^(?:([0-9]{4})[-/年])?([0-9]{1,2})[-/月]([0-9]{1,2})日?\s+(.+)$') {
        $s = $matches[4]; $d = $null
        # 没写年份时取最近的过去那一天
        foreach ($y in $(if ($matches[1]) { [int]$matches[1] } else { $today.Year, ($today.Year - 1) })) {
            $t = [DateTime]::MinValue
            if (!$d -and [DateTime]::TryParseExact("$y-$($matches[2])-$($matches[3])", 'yyyy-M-d', $inv, 'None', [ref]$t) -and ($matches[1] -or $t -le $today)) { $d = $t }
        }
        if (!$d -or $d.Year -lt 2000 -or $d.Year -gt 2099) { return L "日期不对：$raw" "Not a valid date: $raw" }
    }
    # 「+ 5000」中间多打了空格
    $s = $s -replace '(^|\s)([+＋])\s+(?=[0-9０-９¥￥$][^\s]*$)', '$1$2' -replace '^([+＋])\s+(?=[0-9０-９¥￥$])', '$1'
    $re = '^([+-]?)(?:[¥$€£]|' + [regex]::Escape($cur) + ')?((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?)(?:元|块钱?)?$'
    $w = $s -split '\s+'
    # 全角数字和符号先换成半角
    $a = $w[-1].Normalize('FormKC'); $b = $w[0].Normalize('FormKC')
    $note = $null
    if ($a -match $re -and !($b[0] -eq '+' -and $a[0] -ne '+' -and $b -match $re)) { $note = $s.Substring(0, $s.Length - $w[-1].Length) }
    elseif ($b -match $re) { $a = $b; $note = $s.Substring($w[0].Length) }
    elseif ($s -match '^(.*[\u3400-\u9fff])([^\u3400-\u9fff\s]+(?:元|块钱?)?)$') { $note = $matches[1]; $a = $matches[2].Normalize('FormKC') }
    if ($null -eq $note -or !($a -match $re)) { return L "没看懂金额：$raw" "No amount found: $raw" }
    $sign = $matches[1]; $num = $matches[2]
    if ($num -match '\.[0-9]{3,}$') { return L "金额最多两位小数：$raw" "Use at most two decimals: $raw" }
    if ($num.Length -gt 14) { return L "金额太大：$raw" "Amount is too large: $raw" }
    $v = [decimal]::Parse($num, 'AllowDecimalPoint, AllowThousands', $inv)
    if ($v -eq 0) { return L "金额不能是 0：$raw" "Amount cannot be 0: $raw" }
    if ($v -ge 100000000) { return L "金额太大：$raw" "Amount is too large: $raw" }
    if ($sign -ne '+') { $v = -$v }
    [pscustomobject]@{ day = $d; amount = $v; note = $note.Trim() }
}
# 动作里带着位置和文件时间：账本变过就不执行，连点两下也只删一笔
function Pick([string]$s) {
    $at, $t = $s -split ':', 2
    if ($t -eq "$stamp" -and $at -match '^[0-9]{1,9}$' -and [int]$at -lt $text.Length) {
        $x = (Pattern).Match($text, [int]$at)
        if ($x.Success -and $x.Index -eq [int]$at) { return $x }
    }
    $script:msg = L '账本刚刚变过，请重新选一次' 'The ledger has just changed, please pick again'
}
function Signed($x) { $v = Amount $x; $(if ($v -gt 0) { '+' } else { '-' }) + (Money ([math]::Abs($v))) }

Load
# 正在看的月份和页码；超过 10 分钟回到本月
$save = [IO.Path]::Combine($env:DESKGLAZE_DATA, 'view.txt')
$month = $now; $skip = 0
if (([DateTime]::UtcNow - [IO.File]::GetLastWriteTimeUtc($save)).TotalMinutes -lt 10) {
    try { $v = [IO.File]::ReadAllText($save).Trim() -split ' '; $month = [DateTime]::ParseExact($v[0], 'yyyyMM', $inv); $skip = [int]$v[1] } catch { }
}
$fail = L '没有保存成功：账本正被别的程序打开，关掉后再试一次' 'Not saved: another program has the ledger open. Close it and try again'
$item = $null
$act, $arg = $env:DESKGLAZE_ACTION -split ':', 2
if ($busy) { $act = ''; $msg = L '账本文件暂时读不了，稍后再打开' 'The ledger file cannot be read right now, try again later' }
switch ($act) {
    'add' {
        if (!"$env:DESKGLAZE_TEXT".Trim()) { break }
        $p = Parse $env:DESKGLAZE_TEXT
        if ($p -is [string]) { $msg = $p; break }
        $t = if ($text) { $text } else { (L '日期,金额,备注' 'Date,Amount,Note') + "`r`n" }
        if (!$t.EndsWith("`n")) { $t += "`r`n" }
        $at = $t.Length
        if (Save ($t + $p.day.ToString('yyyy-MM-dd', $inv) + ',' + $p.amount.ToString('0.00', $inv) + ',' + (Pack $p.note) + "`r`n")) {
            $month = $p.day.AddDays(1 - $p.day.Day); $skip = 0
            $undo = "${at}:$stamp"
            $x = Pick $undo
            $msg = "$(L '已记到' 'Added to') $(Day $p.day)$(L '：' ': ')$(Note $x) $(Signed $x)"
        } else { $msg = "$fail$(L '：' ': ')$env:DESKGLAZE_TEXT" }
    }
    'item' { $item = Pick $arg }
    'kill' {
        $x = Pick $arg
        if (!$x) { break }
        $end = $x.Index + $x.Length
        if ($end -lt $text.Length) { $end++ }
        $what = "$(Note $x) $(Signed $x)"
        $msg = if (Save $text.Remove($x.Index, $end - $x.Index)) { "$(L '已删除：' 'Deleted: ')$what" } else { $fail }
    }
    'prev' { $month = $month.AddMonths(-1); $skip = 0 }
    'next' { $month = $month.AddMonths(1); $skip = 0 }
    'now' { $month = $now; $skip = 0 }
    'newer' { $skip -= $page }
    'older' { $skip += $page }
}
$lo = [DateTime]::new(2000, 1, 1); $hi = [DateTime]::new(2099, 12, 1)
if ($month -lt $lo) { $month = $lo }
if ($month -gt $hi) { $month = $hi }

$cm = Month $now
$vm = if ($month -eq $now) { $cm } else { Month $month }
$skip = [math]::Max(0, [math]::Min($skip, [math]::Floor(($vm.row.Count - 1) / $page) * $page))
if ($act) { try { [IO.File]::WriteAllText($save, "$($month.ToString('yyyyMM', $inv)) $skip") } catch { } }

if ($bar -eq 'icon') { '| icon=E8C7' }
else { $v = if ($bar -eq 'month') { $cm.out } else { $cm.day[$today.Day] }; $cur + $v.ToString($(if ($v % 1) { '#,##0.00' } else { '#,##0' }), $inv) }
'==='
if ($item) {
    $d = [DateTime]::new([int]$item.Groups['y'].Value, [int]$item.Groups['m'].Value, 1).AddDays([int]$item.Groups['d'].Value - 1)
    "title $(L '这一笔' 'Entry') | right=`"$(L '返回' 'Back')`" act=back"
    "big $(Signed $item) | sub=`"$(if ($zh) { $d.ToString('yyyy年M月d日', $inv) } else { $d.ToString('MMM d, yyyy', $inv) })`"$(if ((Amount $item) -gt 0) { ' color=#30D158' })"
    "text $(Note $item) | dim"
    'gap'
    "button $(L '返回' 'Back') | act=back"
    "button $(L '删除这一笔' 'Delete entry') | icon=E74D color=#FF453A act=kill:$arg"
    exit
}
$m = if ($zh) { $month.ToString('yyyy年M月', $inv) } else { $month.ToString('MMMM yyyy', $inv) }
if ($month -ne $now) { "title $m | right=`"$(L '回到本月' 'This month')`" act=now" } else { "title $m | right=`"$($vm.row.Count) $(L '笔' 'entries')`"" }
"input $(L '午饭 25，收入写 +5000 工资' 'Lunch 25, or +5000 Salary for income') | act=add"
if ($msg) { "text $msg | $(if ($undo) { 'dim' } else { 'color=#FF9F0A' })" }
if ($undo) { "button $(L '撤销这一笔' 'Undo') | icon=E7A7 act=kill:$undo" }
# 去掉认得出的每一笔和表头，剩下的就是读不懂的行
$rest = @((Pattern).Replace($text, '') -split "`n" | Where-Object { $_.Trim() })
$n = $rest.Count
if ($n -and $rest[0] -match '^"?(日期|Date)\b') { $n-- }
$n += $lost
if ($n) { "text $(L "有 $n 行读不懂，没有计入，仍保留在文件里" "$n unreadable lines are not counted but kept in the file") | color=#FF9F0A" }
'gap'
"cell $(L '支出' 'Spent') | cols=2 right=`"$(Money $vm.out)`""
"cell $(L '收入' 'Income') | right=`"$(Money $vm.in)`""
if ($vm.row.Count) {
    $top = 0; $data = @(); $lab = @()
    for ($d = 1; $d -lt $vm.day.Length; $d++) {
        $data += $vm.day[$d].ToString($inv)
        $lab += $(if ($d -eq 1 -or $d % 5 -eq 0) { "$d" } else { '' })
        if ($vm.day[$d] -gt $vm.day[$top]) { $top = $d }
    }
    $peak = if ($top) { "$(L '最高' 'Peak') $(Day $month.AddDays($top - 1)) $(Money $vm.day[$top])" }
    "chart $(L '每日支出' 'Daily spending') | data=$($data -join ',') labels=`"$($lab -join ',')`" right=`"$peak`""
}
'gap'
if (!$vm.row.Count) { "text $(L '这个月还没有记录' 'Nothing logged this month') | dim" }
for ($i = $skip; $i -lt [math]::Min($vm.row.Count, $skip + $page); $i++) {
    $x = $vm.row[$i]
    $d = Day $month.AddDays([int]$x.Groups['d'].Value - 1)
    "row $(Note $x) | right=`"$d  $(Signed $x)`" act=item:$($x.Index):$stamp$(if ((Amount $x) -gt 0) { ' color=#30D158' })"
}
if ($vm.row.Count -gt $page) {
    "button $(L '更新的' 'Newer') | $(if ($skip) { 'act=newer' } else { 'dim' })"
    "button $(L '更早的' 'Older') | $(if ($skip + $page -lt $vm.row.Count) { 'act=older' } else { 'dim' })"
}
'gap'
"button $(L '上个月' 'Previous') | icon=E76B act=prev"
"button $(L '下个月' 'Next') | icon=E76C act=next"
"button $(L '数据文件夹' 'Data folder') | icon=E838 open=`"$env:DESKGLAZE_DATA`""
