$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
$inv = [Globalization.CultureInfo]::InvariantCulture
function L($a, $b) { if ($zh) { $a } else { $b } }
function Safe($s) { "$s" -replace '["|\x00-\x1f]' }

# 代码 | 中文名 | 英文名 | 其他叫法
$cur = [ordered]@{}; $alias = @{}
foreach ($l in @'
CNY|人民币|Chinese yuan|元,块,块钱,rmb,yuan,¥
USD|美元|US dollar|美金,美刀,刀,dollar,dollars,$,us$
EUR|欧元|Euro|euro,euros,€
JPY|日元|Japanese yen|日圆,日币,yen,円
HKD|港币|Hong Kong dollar|港元,港纸,hk$
GBP|英镑|British pound|镑,pound,pounds,£
TWD|新台币|New Taiwan dollar|台币,nt$
MOP|澳门元|Macanese pataca|澳门币
KRW|韩元|South Korean won|韩币,韩圆,won,₩
SGD|新加坡元|Singapore dollar|新币,新元,坡币,s$
AUD|澳元|Australian dollar|澳币,澳大利亚元,a$
CAD|加元|Canadian dollar|加币,加拿大元,c$
NZD|新西兰元|New Zealand dollar|纽币,纽元
CHF|瑞士法郎|Swiss franc|瑞郎,法郎
THB|泰铢|Thai baht|铢,泰币,baht,฿
MYR|林吉特|Malaysian ringgit|马币,令吉,ringgit
VND|越南盾|Vietnamese dong|越盾,dong,₫
PHP|菲律宾比索|Philippine peso|菲币,₱
IDR|印尼盾|Indonesian rupiah|印尼卢比,rupiah
INR|印度卢比|Indian rupee|卢比,rupee,rupees,₹
RUB|卢布|Russian ruble|俄罗斯卢布,ruble,₽
TRY|土耳其里拉|Turkish lira|里拉,lira,₺
AED|迪拉姆|UAE dirham|阿联酋迪拉姆,dirham
SAR|沙特里亚尔|Saudi riyal|
SEK|瑞典克朗|Swedish krona|
NOK|挪威克朗|Norwegian krone|
DKK|丹麦克朗|Danish krone|
PLN|波兰兹罗提|Polish zloty|兹罗提
CZK|捷克克朗|Czech koruna|
HUF|匈牙利福林|Hungarian forint|福林
RON|罗马尼亚列伊|Romanian leu|
ILS|以色列谢克尔|Israeli shekel|谢克尔,₪
MXN|墨西哥比索|Mexican peso|
BRL|巴西雷亚尔|Brazilian real|雷亚尔
ZAR|南非兰特|South African rand|兰特
EGP|埃及镑|Egyptian pound|
KZT|坚戈|Kazakhstani tenge|哈萨克斯坦坚戈
MNT|蒙古图格里克|Mongolian tugrik|图格里克
KHR|柬埔寨瑞尔|Cambodian riel|瑞尔
LAK|老挝基普|Lao kip|基普
MMK|缅甸元|Myanmar kyat|缅元,缅币
PKR|巴基斯坦卢比|Pakistani rupee|
LKR|斯里兰卡卢比|Sri Lankan rupee|
UAH|格里夫纳|Ukrainian hryvnia|乌克兰格里夫纳
'@ -split '\r?\n') {
    $c, $a, $b, $o = $l -split '\|'
    $cur[$c] = if ($zh) { $a } else { $b }
    foreach ($k in @($c, $a, $b) + ($o -split ',')) { if ($k) { $alias[$k.ToLowerInvariant()] = $c } }
}

# 设置：本位币和关注的货币，代码或名称都行
$b, $w = "$($args[0])" -split '\|', 2
$base = $alias["$b".Trim().ToLowerInvariant()]
$bad = @()
if (!$base) { if ("$b".Trim()) { $bad += "$b".Trim() }; $base = if ($zh) { 'CNY' } else { 'USD' } }
$watch = @()
foreach ($x in "$w" -split '[,，、;；]+') {
    if (!($x = $x.Trim())) { continue }
    $c = $alias[$x.ToLowerInvariant()]
    if (!$c) { $bad += $x } elseif ($c -ne $base -and $watch -notcontains $c) { $watch += $c }
}

# 汇率统一存成「1 美元等于多少」，换本位币不用重新下载
$file = Join-Path $env:DESKGLAZE_DATA 'rates.json'
$today = [DateTime]::Now.ToString('yyyy-MM-dd', $inv)
$rate = @{}; $day = @{}; $got = ''
# 只留下认识的货币和正常的数字
function Valid($list) {
    foreach ($r in $list) {
        $v = 0
        if ($r.base -eq 'USD' -and $cur.Contains("$($r.quote)") -and "$($r.date)" -match '^\d{4}-\d\d-\d\d\z') { try { $v = [decimal]$r.rate } catch { } }
        if ($v -gt 0) { $r }
    }
}
function Take($list) { foreach ($r in $list) { $rate[$r.quote] = [decimal]$r.rate; $day[$r.quote] = $r.date } }
try { $j = [IO.File]::ReadAllText($file) | ConvertFrom-Json; Take (Valid $j.rates); if ($rate.Count) { $got = "$($j.got)" } } catch { }
$fail = $false
$act = $env:DESKGLAZE_ACTION
# 每天取一次；换算时只要有数据就不等网络
if (!$rate.Count -or $act -eq 'refresh' -or (!$act -and $got -ne $today)) {
    try {
        Add-Type -AssemblyName System.Net.Http
        $web = New-Object Net.Http.HttpClient
        $web.Timeout = [TimeSpan]::FromSeconds(10)
        $web.MaxResponseContentBufferSize = 1MB
        [void]$web.DefaultRequestHeaders.TryAddWithoutValidation('User-Agent', 'deskglaze-plugin')
        $list = $web.GetStringAsync('https://api.frankfurter.dev/v2/rates?base=USD').GetAwaiter().GetResult() | ConvertFrom-Json
        $list = @(Valid $list)
        # 内容不对时保留旧数据
        if ($list.Count -lt 10) { throw 'bad' }
        Take $list
        $got = $today
        try {
            [IO.File]::WriteAllText("$file.tmp", (@{ got = $got; rates = $list } | ConvertTo-Json -Depth 3 -Compress))
            if ([IO.File]::Exists($file)) { [IO.File]::Replace("$file.tmp", $file, [NullString]::Value) } else { [IO.File]::Move("$file.tmp", $file) }
        } catch { }
    } catch { $fail = $true }
}
if ($rate.Count) { $rate['USD'] = [decimal]1; if (!$day['USD']) { $day['USD'] = ($day.Values | Sort-Object)[-1] } }

function Money([decimal]$v) {
    $n = if ($v -ge 1 -or $v -eq 0) { 2 } elseif ($v -ge 0.01) { 4 } else { 8 }
    [decimal]::Round($v, $n, [MidpointRounding]::AwayFromZero).ToString("N$n", $inv)
}
function Rate4([decimal]$v) { [decimal]::Round($v, 4, [MidpointRounding]::AwayFromZero).ToString('N4', $inv) }
function Plain([decimal]$v) { $v.ToString('#,##0.########', $inv) }
# 先乘后除，少一次舍入
function Convert([decimal]$v, $from, $to) { $v * $rate[$to] / $rate[$from] }

# 认出「100 usd」「100 美元 日元」「50 eur to cny」「5万日元换人民币」
$note = ''; $from = $to = $null; $sum = [decimal]1
if ($act -eq 'convert') {
    $q = "$env:DESKGLAZE_TEXT".Normalize('FormKC').Trim().ToLowerInvariant()
    $m = [regex]::Match($q, '(-\s*)?(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(万|亿)?')
    $rest = $q
    if ($m.Success) {
        $rest = $q.Remove($m.Index, $m.Length).Insert($m.Index, ' ')
        $n = $m.Groups[2].Value
        if ($m.Groups[1].Success) { $note = L '金额要大于 0' 'The amount must be positive' }
        elseif ($n.Contains(',') -and $n -notmatch '^\d{1,3}(,\d{3})+(\.\d+)?\z') { $note = L '金额看不懂，小数点请用「.」' 'Unclear amount, use "." for decimals' }
        elseif (![decimal]::TryParse($n.Replace(',', ''), 'AllowDecimalPoint', $inv, [ref]$sum) -or $sum -gt 1e15) { $note = L '金额太大了' 'That amount is too large' }
        else {
            if ($m.Groups[3].Value) { $sum *= $(if ($m.Groups[3].Value -eq '万') { 10000 } else { 100000000 }) }
            if ($sum -le 0) { $note = L '金额要大于 0' 'The amount must be positive' }
            elseif ($sum -gt 1e15) { $note = L '金额太大了' 'That amount is too large' }
        }
    }
    if (!$note) {
        # 长的叫法优先，「澳门元」不会被认成「元」；字母的前后不能还是字母
        $names = ($alias.Keys | Sort-Object { -$_.Length } | ForEach-Object { $e = [regex]::Escape($_); if ($_ -match '^[a-z]') { $e = "(?<![a-z])$e" }; if ($_ -match '[a-z]\z') { $e += '(?![a-z])' }; $e }) -join '|'
        $hit = @([regex]::Matches($rest, $names) | ForEach-Object { $alias[$_.Value] })
        $left = [regex]::Replace($rest, $names, ' ')
        $left = [regex]::Replace($left, '(?<![a-z])(to|in|into)(?![a-z])|等于多少|是多少|多少|等于|兑换|换成|[换兑转成到=>→?/,\s-]+', ' ').Trim()
        if ($left) { $note = L "不支持「$left」，试试 100 usd" "`"$left`" is not supported, try 100 usd or 50 eur to jpy" }
        elseif (!$hit) { $note = L '写上货币，比如 100 usd 或 100 美元 日元' 'Add a currency, such as 100 usd or 50 eur to jpy' }
        elseif ($hit.Count -gt 2) { $note = L '一次只能换算两种货币' 'Only two currencies at a time' }
        else { $from = $hit[0]; $to = if ($hit.Count -gt 1) { $hit[1] } elseif ($from -ne $base) { $base } }
    }
}

# 顶栏：第一种关注的货币
$list = @($watch | Where-Object { $rate[$_] })
if ($rate[$base] -and $list) {
    $v = Convert 1 $list[0] $base; $k = if ($v -lt 0.1) { 100 } else { 1 }
    "$(if ($k -gt 1) { "$k " })$($list[0]) $(Rate4 ($v * $k))"
} else { L '汇率' 'Rates' }
'==='
$right = if ($fail -and $got) { L "更新失败，数据取于 $($got.Substring(5))" "Offline, fetched $($got.Substring(5))" } else { L '刷新' 'Refresh' }
"title $(L '汇率换算' 'Currency') | right=`"$(Safe $right)`" act=refresh"
"input $(L '100 usd 或 100 美元 日元' '100 usd or 50 eur to jpy') | act=convert"
if (!$rate.Count) {
    'gap'
    "text $(L '还没有汇率数据，连不上 frankfurter.dev 或返回的内容不对' 'No rates yet: could not get valid data from frankfurter.dev') | color=#FF9F0A"
    "button $(L '重试' 'Try again') | icon=E72C act=refresh"
    exit
}
if ($note) { "text $(Safe $note) | color=#FF9F0A" }
$miss = @($from, $to | Where-Object { $_ -and !$rate[$_] })
if ($miss) { "text $(L "数据源暂时没有 $($miss -join '、') 的汇率" "No rate for $($miss -join ', ') right now") | color=#FF9F0A" }
elseif ($to) {
    # 两种货币的汇率日期可能不同，写较早的
    $d = ($day[$from], $day[$to] | Sort-Object)[0]
    $v = Convert 1 $from $to; $k = if ($v -lt 0.01) { 10000 } elseif ($v -lt 0.1) { 100 } else { 1 }
    "big $(Money (Convert $sum $from $to)) | sub=`"$to`""
    "row $(Plain $sum) $(L $cur[$from] $from) = | dim right=`"$k $from = $(Rate4 ($v * $k)) $to`""
    "text $(L "汇率日期 $d" "Rate date $d") | dim size=11"
}
'gap'
if (!$rate[$base]) { "text $(L "数据源暂时没有 $base 的汇率" "No rate for $base right now") | color=#FF9F0A" }
elseif ($from -and !$to) {
    # 输入的就是本位币：换算成每一种关注的货币
    "text $(Plain $sum) $($cur[$from]) = | dim"
    foreach ($c in $list) { "row $($cur[$c]) | right=`"$(Money (Convert $sum $from $c)) $c`"" }
} else {
    foreach ($c in $list) {
        $v = Convert 1 $c $base; $k = if ($v -lt 0.01) { 10000 } elseif ($v -lt 0.1) { 100 } else { 1 }
        "row $k $($cur[$c]) $c | right=`"$(Rate4 ($v * $k)) $base`""
    }
    if (!$list) { "text $(L '在插件设置里填写关注的货币' 'Add currencies in the plugin settings') | dim" }
}
foreach ($c in $watch | Where-Object { !$rate[$_] }) { "row $($cur[$c]) $c | dim right=`"$(L '暂无数据' 'no data')`"" }
if ($bad) { "text $(Safe (L "设置里有不支持的货币：$($bad -join '、')" "Not supported in settings: $($bad -join ', ')")) | color=#FF9F0A" }
$d = @(@($base) + $list | Where-Object { $day[$_] } | ForEach-Object { $day[$_] } | Sort-Object)[0]
"text $(L "汇率日期 $d，央行参考价，仅供参考" "Rates of $d, for reference only") | dim size=11"
