$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
[Net.ServicePointManager]::DefaultConnectionLimit = 8
Add-Type -AssemblyName System.Net.Http
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
$inv = [Globalization.CultureInfo]::InvariantCulture
$max = 6
function L($a, $b) { if ($zh) { $a } else { $b } }
function Safe($s) { "$s" -replace '["|\x00-\x1f]' }
function Num($n) { ([long]$n).ToString('N0', $inv) }

# 仓库名会拼进网址，只收 GitHub 允许的字符
$repos = @(); $bad = @(); $more = $false
foreach ($r in "$($args[0])" -split '[,，、;；\s]+') {
    if (!$r) { continue }
    if ($r -notmatch '^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}\z' -or $r -match '/\.{1,2}\z') { $bad += $r }
    elseif ($repos -contains $r) { continue }
    elseif ($repos.Count -ge $max) { $more = $true }
    else { $repos += $r }
}

# 缓存：每个仓库一条，记着上次的数据、ETag 和前一天的 star 数；reset 是限流恢复的时间（Unix 秒）
$file = Join-Path $env:DESKGLAZE_DATA 'github.json'
$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$today = [DateTime]::Now.ToString('yyyy-MM-dd', $inv)
$keys = 'name', 'at', 'etag', 'stars', 'open', 'day', 'prevDay', 'prevStars', 'miss', 'relAt', 'relTag', 'tag', 'date'
$all = @{}; $reset = 0L
try {
    $j = [IO.File]::ReadAllText($file) | ConvertFrom-Json
    if ([long]$j.reset -le $now + 7200) { $reset = [long]$j.reset }
    foreach ($o in $j.repos) {
        $h = @{}; foreach ($k in $keys) { $h[$k] = $o.$k }
        foreach ($k in 'at', 'relAt', 'stars', 'open', 'prevStars') { $h[$k] = [long]$h[$k] }
        # 很久没用到的不再保留
        if ($h.name -and $h.at -gt $now - 30 * 86400) { $all["$($h.name)".ToLowerInvariant()] = $h }
    }
} catch { }

# 匿名访问每小时 60 次，304 也算一次：仓库 20 分钟、版本 1 小时查一次，手动刷新最快一分钟一次
$force = $env:DESKGLAZE_ACTION -eq 'refresh'
$jobs = @(); $fail = $false
$web = New-Object Net.Http.HttpClient
$web.Timeout = [TimeSpan]::FromSeconds(12)
$web.MaxResponseContentBufferSize = 2MB
[void]$web.DefaultRequestHeaders.TryAddWithoutValidation('User-Agent', 'deskglaze-plugin')
[void]$web.DefaultRequestHeaders.TryAddWithoutValidation('Accept', 'application/vnd.github+json')
function Due($at, $ttl) { $age = $now - $at; $age -lt 0 -or $age -ge $(if ($force) { 60 } else { $ttl }) }
function Send($h, $url, $tag, $rel) {
    $q = New-Object Net.Http.HttpRequestMessage 'Get', "https://api.github.com/repos/$url"
    if ($tag) { [void]$q.Headers.TryAddWithoutValidation('If-None-Match', $tag) }
    @{ repo = $h; rel = $rel; task = $web.SendAsync($q) }
}
if ($reset -le $now) {
    foreach ($r in $repos) {
        $h = $all[$r.ToLowerInvariant()]
        if (!$h) { $h = @{ name = $r; at = 0L; relAt = 0L }; $all[$r.ToLowerInvariant()] = $h }
        if (Due $h.at 1200) { $jobs += Send $h $r $h.etag $false }
        if (!$h.miss -and (Due $h.relAt 3600)) { $jobs += Send $h "$r/releases/latest" $h.relTag $true }
    }
}
foreach ($x in $jobs) {
    $h = $x.repo
    try {
        $r = $x.task.GetAwaiter().GetResult()
        $code = [int]$r.StatusCode
        $head = { param($n) $v = $null; if ($r.Headers.TryGetValues($n, [ref]$v)) { @($v)[0] } }
        if ($code -in 403, 429) {
            $wait = & $head 'Retry-After'; $end = & $head 'X-RateLimit-Reset'; $t = 0L
            if ($wait -and [long]::TryParse($wait, [ref]$t)) { $t += $now }
            elseif ((& $head 'X-RateLimit-Remaining') -eq '0') { [void][long]::TryParse("$end", [ref]$t) }
            if ($t -gt $now) { $reset = [math]::Max($reset, [math]::Min($t, $now + 7200)) } else { $fail = $true }
            continue
        }
        if ($code -eq 404) {
            # 版本 404 表示还没有发布过；仓库 404 是改名、删除或私有
            if ($x.rel) { $h.relAt = $now; $h.relTag = $h.tag = $h.date = $null } else { $h.at = $now; $h.miss = $true; $h.etag = $null }
            continue
        }
        if ($code -eq 304) { if ($x.rel) { $h.relAt = $now } else { $h.at = $now; $h.miss = $null }; continue }
        if ($code -ne 200) { $fail = $true; continue }
        $d = $r.Content.ReadAsStringAsync().Result | ConvertFrom-Json
        $etag = "$(& $head 'ETag')"
        if ($x.rel) {
            if (!$d.tag_name) { throw 'bad' }
            $h.tag = (Safe $d.tag_name)
            $h.date = if ("$($d.published_at)" -match '^\d{4}-\d\d-\d\d') { $Matches[0] }
            $h.relTag = $etag; $h.relAt = $now
        } else {
            if ($null -eq $d.stargazers_count -or $null -eq $d.open_issues_count) { throw 'bad' }
            $stars = [long]$d.stargazers_count; $h.open = [long]$d.open_issues_count
            # 换了一天：昨天最后一次看到的数就是比较的基准
            if ($h.day -and $h.day -ne $today) { $h.prevDay = $h.day; $h.prevStars = $h.stars }
            $h.stars = $stars; $h.day = $today; $h.miss = $null; $h.etag = $etag; $h.at = $now
        }
    } catch { $fail = $true }
}
# 304 说明 star 没变，换了一天时同样要记
foreach ($r in $repos) {
    $h = $all[$r.ToLowerInvariant()]
    if ($h.day -and $h.day -ne $today -and $h.at -eq $now) { $h.prevDay = $h.day; $h.prevStars = $h.stars; $h.day = $today }
}
if ($jobs) {
    try {
        $text = @{ reset = $reset; repos = @($all.Values) } | ConvertTo-Json -Depth 4 -Compress
        [IO.File]::WriteAllText("$file.tmp", $text)
        if ([IO.File]::Exists($file)) { [IO.File]::Replace("$file.tmp", $file, [NullString]::Value) } else { [IO.File]::Move("$file.tmp", $file) }
    } catch { }
}

$first = if ($repos) { $all[$repos[0].ToLowerInvariant()] }
if ($first.day) { Num $first.stars } else { 'GitHub' }
'==='
$seen = @($repos | ForEach-Object { $all[$_.ToLowerInvariant()] } | Where-Object { $_.at } | ForEach-Object { $_.at })
$when = ''
if ($seen) {
    $t = [DateTimeOffset]::FromUnixTimeSeconds(($seen | Measure-Object -Minimum).Minimum).LocalDateTime
    $when = $t.ToString($(if ($t.Date -eq [DateTime]::Today) { 'HH:mm' } else { 'MM-dd HH:mm' }), $inv)
}
$limited = $reset -gt $now
$right = if (!$when) { L '刷新' 'Refresh' } elseif ($fail -or $limited) { L "数据停在 $when" "Data from $when" } else { L "$when 更新" "Updated $when" }
"title $(L 'GitHub 动态' 'GitHub') | right=`"$right`" act=refresh"
if ($limited) {
    $t = [DateTimeOffset]::FromUnixTimeSeconds($reset).LocalDateTime.ToString('HH:mm', $inv)
    "text $(L "GitHub 限制了匿名访问的次数，$t 恢复" "GitHub's hourly limit for anonymous access is used up. Back at $t") | color=#FF9F0A"
    'gap'
} elseif ($fail) {
    "text $(L '没能连上 GitHub 或返回的内容不对，稍后会再试' 'Could not get valid data from GitHub, will try again later') | color=#FF9F0A"
    'gap'
}
if (!$repos -and !$bad) { "text $(L '在插件设置里填写仓库，比如 perfree/deskglaze' 'Add repos in the plugin settings, such as perfree/deskglaze') | dim" }
foreach ($r in $repos) {
    $h = $all[$r.ToLowerInvariant()]
    $url = "https://github.com/$r"
    if ($h.miss) {
        "row $r | icon=E7BA color=#FF9F0A sub=`"$(L '找不到，可能改名、删除或是私有仓库' 'Not found: renamed, deleted or private')`" open=`"$url`""
        'gap'; continue
    }
    "row $r | bold icon=E943 open=`"$url`""
    if (!$h.day) { "text $(L '还没有数据' 'No data yet') | dim"; 'gap'; continue }
    $diff = L '明天起显示变化' 'No trend yet'
    if ($h.prevDay) {
        $n = $h.stars - $h.prevStars
        $n = if ($n -gt 0) { "+$(Num $n)" } elseif ($n) { Num $n } else { L '持平' 'no change' }
        # 昨天没开机时，如实写出和哪天比
        $diff = if ($h.prevDay -eq [DateTime]::Today.AddDays(-1).ToString('yyyy-MM-dd', $inv)) { L "比昨天 $n" "$n vs yesterday" } else { $m = "$($h.prevDay)".Substring(5); L "比 $m $n" "$n since $m" }
    }
    "cell Star | cols=3 right=`"$(Num $h.stars)`" sub=`"$(Safe $diff)`" open=`"$url/stargazers`""
    "cell Issue + PR | right=`"$(Num $h.open)`" sub=`"$(L '未关闭' 'open')`" open=`"$url/issues`""
    $tag = if ($h.tag) { $h.tag } else { L '无' 'None' }
    "cell $(L '最新版本' 'Release') | right=`"$(Safe $tag)`" sub=`"$(if ($h.tag) { Safe $h.date } else { L '还没有发布' 'not released' })`" open=`"$url/releases`""
    'gap'
}
foreach ($b in $bad | Select-Object -First 5) { "row $(Safe $b) | icon=E7BA color=#FF9F0A sub=`"$(L '格式不对，应为 owner/repo' 'Should look like owner/repo')`"" }
if ($more) { "text $(L "最多显示 $max 个仓库，后面的没有查询" "Only the first $max repos are shown") | dim" }
