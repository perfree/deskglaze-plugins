param([string]$bar = '600', [string]$chart = '1')
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
function T($a, $b) { if ($zh) { $a } else { $b } }
$clock = [Diagnostics.Stopwatch]::StartNew()
$budget = 15   # 每次最多扫描这么多秒，剩下的下次接着来
$inv = [Globalization.CultureInfo]::InvariantCulture
$latin = [Text.Encoding]::GetEncoding(28591)
$today = (Get-Date).Date
$first = $today.AddDays(1 - $today.Day)
$from = $(if ($first -lt $today.AddDays(-13)) { $first } else { $today.AddDays(-13) }).ToString('yyyyMMdd', $inv)

# 支持的工具，以后加别的就在这里多写一项：
#   mark  要解析的行里一定有的文字，其余的行直接跳过
#   read  参数是解析好的一行。返回 去重键, 时间, 模型, 输入, 输出, 缓存写入, 缓存读取；无关的行返回空，认不出来就 throw
$tools = @(
    @{
        id = 'claude'; name = 'Claude Code'; mark = '"assistant"'
        root = Join-Path $(if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $env:USERPROFILE '.claude' }) 'projects'
        read = {
            param($j)
            if ($j['type'] -ne 'assistant') { return }
            $m = $j['message']
            if ($m -isnot [Collections.IDictionary]) { throw 'message' }
            # 程序自己生成的提示，没有请求模型
            if ($m['model'] -eq '<synthetic>') { return }
            $u = $m['usage']
            if ($u -isnot [Collections.IDictionary] -or $null -eq $u['input_tokens'] -or $null -eq $u['output_tokens']) { throw 'usage' }
            # 一条消息会写成好几行。请求编号的键名随版本不同，都没有时只用消息编号
            $req = if ($j['requestId']) { $j['requestId'] } else { $j['requestRef'] }
            $key = if ($m['id']) { "$($m['id'])/$req" } elseif ($j['uuid']) { "$($j['uuid'])" } else { throw 'id' }
            $key, $j['timestamp'], $m['model'], $u['input_tokens'], $u['output_tokens'], $u['cache_creation_input_tokens'], $u['cache_read_input_tokens']
        }
    }
)

function Fresh { @{ files = @{}; sum = @{}; bad = @{}; grew = @{}; last = New-Object Collections.Specialized.OrderedDictionary; keys = @{}; ready = $false } }
# 进度文件，每行用制表符分隔：f 文件（路径的哈希）读到哪里、u 每天每个模型的用量、b 认不出的行数、g 新增的字节数、c 已经完整读过一遍、
# r 最近的消息（后面的行可能带来更大的数字）；「=日期」之后是那天计过的消息编号
function Load($path) {
    $s = Fresh
    if (![IO.File]::Exists($path)) { return $s }
    try {
        $t = [IO.File]::ReadAllText($path)
        if (!$t.StartsWith("v1`n") -or !$t.EndsWith("`n=end`n")) { throw 'state' }
        $part = $t.Split([string[]]@("`n="), 'None')
        foreach ($l in $part[0].Split("`n")) {
            $c = $l.Split("`t")
            switch -CaseSensitive ($c[0]) {
                'f' { $s.files[$c[1]] = [long[]]($c[2], $c[3]) }
                'u' { if ($c[1] -ge $from) { $s.sum["$($c[1])`t$($c[2])"] = [long[]]$c[3..6] } }
                'b' { if ($c[1] -ge $from) { $s.bad[$c[1]] = [long]$c[2] } }
                'g' { if ($c[1] -ge $from) { $s.grew[$c[1]] = [long]$c[2] } }
                'c' { $s.ready = $true }
                'r' { if ($c[2] -ge $from) { $s.last[$c[1]] = @($c[2], $c[3], [long[]]$c[4..7]) } }
            }
        }
        for ($i = 1; $i -lt $part.Count - 1; $i++) {
            $d = $part[$i].Substring(0, 8)
            if ($d -ge $from) { $s.keys[$d] = $part[$i].Substring(9) + "`n" }
        }
        $s
    } catch { Fresh }   # 进度文件坏了就重新统计
}
function Save($path, $s, $new) {
    $o = New-Object Text.StringBuilder
    [void]$o.Append("v1`n")
    foreach ($k in $s.files.Keys) { [void]$o.Append("f`t$k`t$($s.files[$k][0])`t$($s.files[$k][1])`n") }
    foreach ($k in $s.sum.Keys) { [void]$o.Append("u`t$k`t$($s.sum[$k] -join "`t")`n") }
    foreach ($k in $s.bad.Keys) { [void]$o.Append("b`t$k`t$($s.bad[$k])`n") }
    foreach ($k in $s.grew.Keys) { [void]$o.Append("g`t$k`t$($s.grew[$k])`n") }
    if ($s.ready) { [void]$o.Append("c`n") }
    $n = $s.last.Count
    foreach ($k in $s.last.Keys) { if ($n-- -le 200) { $v = $s.last[$k]; [void]$o.Append("r`t$k`t$($v[0])`t$($v[1])`t$($v[2] -join "`t")`n") } }
    foreach ($d in @($s.keys.Keys) + @($new.Keys) | Sort-Object -Unique) {
        [void]$o.Append("=$d`n").Append($s.keys[$d])
        if ($new[$d]) { [void]$o.Append($new[$d].ToString()) }
        $o.Length--   # 下一段以换行开头
        [void]$o.Append("`n")
    }
    [void]$o.Append("=end`n")
    [IO.File]::WriteAllText("$path.tmp", $o.ToString())
    if ([IO.File]::Exists($path)) { [IO.File]::Replace("$path.tmp", $path, [NullString]::Value) } else { [IO.File]::Move("$path.tmp", $path) }
}
function Hash($t) { [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($t)), 0, 10) -replace '-' }

# 读一个工具新增的日志。返回 状态、已读与总字节数
function Scan($tool) {
    $path = Join-Path $env:DESKGLAZE_DATA "$($tool.id).txt"
    if ($env:DESKGLAZE_ACTION -eq 'reset') { [IO.File]::Delete($path) }
    $s = Load $path
    $r = @{ s = $s; done = 0L; total = 0L; count = 0; found = [IO.Directory]::Exists($tool.root) }
    if (!$r.found) { return $r }
    $list = @(try { (New-Object IO.DirectoryInfo $tool.root).GetFiles('*.jsonl', 'AllDirectories') } catch { Get-ChildItem -LiteralPath $tool.root -Filter *.jsonl -Recurse -File -ErrorAction SilentlyContinue })
    $r.count = $list.Count
    # 正在写的文件，目录里记的大小可能是旧的
    foreach ($f in $list) { if ($f.LastWriteTime -gt $today.AddDays(-2)) { $f.Refresh() } }
    # 统计范围以前就没动过的文件不用读；先读最近的，今天的数字最早准确
    $start = [datetime]::ParseExact($from, 'yyyyMMdd', $inv)
    $list = @($list | Where-Object { $_.Exists -and $_.LastWriteTime -ge $start } | Sort-Object LastWriteTime -Descending)
    $sha = [Security.Cryptography.SHA256]::Create()
    $day = $today.ToString('yyyyMMdd', $inv)
    $old = $s.files; $s.files = @{}
    $dirty = $false; $new = @{}; $seen = $null; $json = $null; $buf = $null
    foreach ($f in $list) {
        $id = Hash $f.FullName.Substring($tool.root.Length)
        [long]$pos, [long]$skip = if ($old.ContainsKey($id)) { $old[$id] } else { 0, 0 }
        $len = $f.Length
        # 文件变短了，从头再读；计过的消息有编号，不会重复
        if ($pos -gt $len) { $pos = $skip = 0 }
        $r.total += $len
        $at = $pos
        if ($pos -lt $len -and $clock.Elapsed.TotalSeconds -lt $budget) {
            $in = $null
            try {
                $in = New-Object IO.FileStream $f.FullName, 'Open', 'Read', 'ReadWrite, Delete', 4096
                if ($pos -gt 0 -and !$skip) {
                    # 上次停在一行的末尾，不是的话说明文件被改写过
                    $in.Position = $pos - 1
                    if ($in.ReadByte() -ne 10) { $pos = 0 }
                }
                if (!$buf) { $buf = New-Object byte[] 4MB }
                while ($pos -lt $len -and $clock.Elapsed.TotalSeconds -lt $budget) {
                    $in.Position = $pos
                    $n = $in.Read($buf, 0, $buf.Length)
                    if ($n -le 0) { break }
                    $end = [Array]::LastIndexOf($buf, [byte]10, $n - 1, $n)
                    if ($end -lt 0) {
                        # 最后半行留到下次。超过 4 MB 的一行只会是图片之类的附件，跳过它
                        if ($n -lt $buf.Length) { $at = $len; break }
                        $skip = 1; $pos += $n; $at = $pos
                        continue
                    }
                    # 一个字节对应一个字符，位置不会错，也比按 UTF-8 解码快
                    $t = $latin.GetString($buf, 0, $end + 1)
                    $i = 0
                    if ($skip) { $i = $t.IndexOf([char]10); $skip = 0 }
                    while (($i = $t.IndexOf($tool.mark, $i, [StringComparison]::Ordinal)) -ge 0) {
                        $a = $t.LastIndexOf([char]10, $i) + 1
                        $b = $t.IndexOf([char]10, $i)
                        $line = $t.Substring($a, $b - $a)
                        $i = $b
                        if (!$json) {
                            Add-Type -AssemblyName System.Web.Extensions
                            $json = New-Object Web.Script.Serialization.JavaScriptSerializer
                            $json.MaxJsonLength = 16MB; $json.RecursionLimit = 1000
                        }
                        try {
                            $v = & $tool.read $json.DeserializeObject($line)
                            if (!$v) { continue }
                            $when = [DateTimeOffset]::Parse($v[1], $inv, 'AssumeUniversal').LocalDateTime.ToString('yyyyMMdd', $inv)
                            $num = [long[]]($v[3..6] | ForEach-Object { [long]$_ })
                        } catch { $s.bad[$day] = 1 + $s.bad[$day]; continue }
                        if ($when -lt $from) { continue }
                        $key = $v[0] -replace '\s'
                        $p = $s.last[$key]
                        if ($p) {
                            # 同一条消息的后续行：只补上增加的部分
                            $sum = $s.sum["$($p[0])`t$($p[1])"]
                            for ($k = 0; $k -lt 4; $k++) { if ($num[$k] -gt $p[2][$k]) { $sum[$k] += $num[$k] - $p[2][$k]; $p[2][$k] = $num[$k] } }
                            continue
                        }
                        if (!$seen) {
                            $seen = New-Object 'Collections.Generic.HashSet[string]'
                            foreach ($x in $s.keys.Values) { $seen.UnionWith([string[]]$x.Split("`n")) }
                        }
                        if (!$seen.Add($key)) { continue }
                        $model = ([Text.Encoding]::UTF8.GetString($latin.GetBytes("$($v[2])")) -replace '[\s|"]+', ' ').Trim()
                        if (!$new[$when]) { $new[$when] = New-Object Text.StringBuilder }
                        [void]$new[$when].Append("$key`n")
                        $s.last[$key] = @($when, $model, $num)
                        $k = "$when`t$model"
                        if (!$s.sum[$k]) { $s.sum[$k] = New-Object long[] 4 }
                        for ($n2 = 0; $n2 -lt 4; $n2++) { $s.sum[$k][$n2] += $num[$n2] }
                    }
                    if ($s.ready) { $s.grew[$day] = $end + 1 + $s.grew[$day] }
                    $pos += $end + 1; $at = $pos
                }
            } catch [IO.IOException], [UnauthorizedAccessException] { $at = $len } finally { if ($in) { $in.Dispose() } }
        }
        $r.done += $at
        $s.files[$id] = [long[]]($pos, $skip)
        if (!$old.ContainsKey($id) -or $old[$id][0] -ne $pos) { $dirty = $true }
    }
    if (!$s.ready -and $r.done -ge $r.total) { $s.ready = $dirty = $true }
    if ($dirty -or $old.Count -ne $s.files.Count) { Save $path $s $new }
    $r
}

function N($v) {
    if ($v -ge 1e9) { return ($v / 1e9).ToString('0.##', $inv) + 'B' }
    if ($v -ge 1e6) { return ($v / 1e6).ToString('0.#', $inv) + 'M' }
    if ($v -ge 1e3) { return ($v / 1e3).ToString('0.#', $inv) + 'K' }
    "$v"
}

$got = @(foreach ($t in $tools) { $x = Scan $t; $x.name = $t.name; $x })
$title = T 'AI 用量' 'AI usage'
$d0 = $today.ToString('yyyyMMdd', $inv); $d6 = $today.AddDays(-6).ToString('yyyyMMdd', $inv); $m0 = $first.ToString('yyyyMMdd', $inv)
$cols = (New-Object long[] 4), (New-Object long[] 4), (New-Object long[] 4)   # 今天、近 7 天、本月
$days = @{}; $models = @{}; $done = $total = $count = $bad = $any = $grew = 0; $recent = $false
$chart = [math]::Max(0, [math]::Min(3, [int]$chart))
foreach ($x in $got) {
    $done += $x.done; $total += $x.total; $count += $x.count
    foreach ($k in $x.s.bad.Keys) { if ($k -ge $d6) { $bad += $x.s.bad[$k] } }
    $grew += [long]$x.s.grew[$d0]
    foreach ($e in $x.s.sum.GetEnumerator()) {
        $day, $model = $e.Key.Split("`t")
        $any++
        if ($day -ge $today.AddDays(-1).ToString('yyyyMMdd', $inv)) { $recent = $true }
        for ($i = 0; $i -lt 4; $i++) {
            if ($day -ge $d0) { $cols[0][$i] += $e.Value[$i] }
            if ($day -ge $d6) { $cols[1][$i] += $e.Value[$i] }
            if ($day -ge $m0) { $cols[2][$i] += $e.Value[$i] }
        }
        $days[$day] += $e.Value[$chart]
        if ($day -ge $m0) { $models[$model] += $e.Value[1] }
    }
}
$wait = $done -lt $total

if ($bar -eq '0' -or $wait -or !$any) { '| icon=E99A' } else { T "今日 $(N $cols[0][1])" "$(N $cols[0][1]) today" }
'==='
"title $title | right=`"$((Get-Date).ToString('HH:mm', $inv)) $(T '更新' 'updated')`" act=refresh"
if (!$count -and !$any) {
    "text $(T '没有找到 Claude Code 的日志' 'No Claude Code logs were found') | bold"
    "text $(T '在这台电脑上用过 Claude Code 之后，这里会显示用量。' 'Usage appears here after you use Claude Code on this PC.') | dim"
    exit
}
if ($wait) {
    "bar $(T '正在统计日志' 'Reading logs') | value=$([math]::Floor(100 * $done / $total)) right=`"$([math]::Floor($done / 1MB)) / $([math]::Ceiling($total / 1MB)) MB`""
    "text $(T '日志较多，分几次读完，之后只读新增的部分。读完前下面的数字偏小。' 'There is a lot to read, so it takes a few rounds. Numbers below are low until it finishes.') | dim size=11"
    "button $(T '继续' 'Continue') | icon=E768 check=1 act=scan"
    'gap'
}
if (!$any -and !$wait) {
    if ($bad) { "text $(T '日志的格式变了，暂时统计不了' 'The log format has changed and cannot be read') | bold"; "text $(T '请等插件更新。' 'Please wait for a plugin update.') | dim" }
    else { "text $(T '最近的日志里没有认出用量记录' 'No usage records were recognized in recent logs') | bold"; "text $(T '可能最近没有用过，也可能是日志的格式变了。' 'You may not have used it lately, or the log format has changed.') | dim" }
    "button $(T '重新统计' 'Count again') | icon=E72C act=reset"
    exit
}
if ($bad) { "text $(T "近 7 天有 $bad 行日志认不出来，实际用量可能更多" "$bad log lines from the last 7 days were not recognized, actual usage may be higher") | color=#FF9F0A size=11"; 'gap' }
elseif ($grew -gt 256KB -and !$recent) { "text $(T '今天的日志有更新，但没有认出用量，格式可能变了' 'Logs were updated today but no usage was recognized, the format may have changed') | color=#FF9F0A size=11"; 'gap' }

$kind = if ($zh) { '输入', '输出', '缓存写入', '缓存读取' } else { 'Input', 'Output', 'Cache write', 'Cache read' }
foreach ($h in 'Token', (T '今天' 'Today'), (T '近 7 天' '7 days'), (T '本月' 'This month')) { "cell $h | cols=4 dim" }
'line'
for ($i = 0; $i -lt 4; $i++) {
    "cell $($kind[$i]) | cols=4 dim"
    foreach ($c in $cols) { "cell $(N $c[$i]) | cols=4 bold" }
}
'gap'
$span = 13..0 | ForEach-Object { $today.AddDays(-$_) }
$data = @($span | ForEach-Object { [long]$days[$_.ToString('yyyyMMdd', $inv)] })
"chart $(T '近 14 天' 'Last 14 days') · $($kind[$chart]) | data=$($data -join ',') labels=`"$(($span | ForEach-Object { $_.Day }) -join ',')`" right=`"$(T '最高' 'Peak') $(N ($data | Measure-Object -Maximum).Maximum)`""
# 按本月的输出量排序，最多五个，其余合并
$rank = @($models.GetEnumerator() | Sort-Object Value -Descending)
$sum = ($rank | Measure-Object Value -Sum).Sum
if ($sum) {
    "title $(T '按模型' 'By model') | right=`"$(T '本月输出' 'Output this month')`""
    $top = @($rank | Select-Object -First 5 | ForEach-Object { , @($_.Key, $_.Value) })
    if ($rank.Count -gt 5) { $top += , @((T '其他' 'Other'), ($rank | Select-Object -Skip 5 | Measure-Object Value -Sum).Sum) }
    foreach ($m in $top) { $pc = (100 * $m[1] / $sum).ToString('0.#', $inv); "bar $($m[0]) | value=$pc right=`"$(N $m[1]) · $pc%`"" }
}
