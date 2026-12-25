param([string]$bar = '0')
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
$inv = [Globalization.CultureInfo]::InvariantCulture
$utc = [datetime]::UtcNow
function T($a, $b) { if ($zh) { $a } else { $b } }

# Windows 时区 ID|中文名/别名=英文名/别名|…  逗号后面是旧系统没有这个时区时的替代
$table = @'
UTC|世界协调时=UTC/GMT
China Standard Time|北京=Beijing/Peking|上海=Shanghai|广州=Guangzhou|深圳=Shenzhen|成都=Chengdu|重庆=Chongqing|杭州=Hangzhou|香港=Hong Kong/HK|澳门=Macau/Macao
Taipei Standard Time|台北=Taipei|高雄=Kaohsiung
Tokyo Standard Time|东京=Tokyo|大阪=Osaka|京都=Kyoto|札幌=Sapporo
Korea Standard Time|首尔/汉城=Seoul|釜山=Busan
North Korea Standard Time|平壤=Pyongyang
Ulaanbaatar Standard Time|乌兰巴托=Ulaanbaatar
Singapore Standard Time|新加坡=Singapore|吉隆坡=Kuala Lumpur/KL|马尼拉=Manila|巴厘岛=Bali
SE Asia Standard Time|曼谷=Bangkok|普吉=Phuket|河内=Hanoi|胡志明市/西贡=Ho Chi Minh City/Saigon|雅加达=Jakarta|金边=Phnom Penh|万象=Vientiane
Myanmar Standard Time|仰光=Yangon
Bangladesh Standard Time|达卡=Dhaka
India Standard Time|新德里/德里=New Delhi/Delhi|孟买=Mumbai|班加罗尔=Bangalore/Bengaluru|加尔各答=Kolkata|金奈=Chennai
Sri Lanka Standard Time|科伦坡=Colombo
Nepal Standard Time|加德满都=Kathmandu
Pakistan Standard Time|卡拉奇=Karachi|伊斯兰堡=Islamabad|拉合尔=Lahore
West Asia Standard Time|塔什干=Tashkent|马累/马尔代夫=Male/Maldives
Qyzylorda Standard Time|阿拉木图=Almaty|阿斯塔纳=Astana
Central Asia Standard Time|比什凯克=Bishkek
Afghanistan Standard Time|喀布尔=Kabul
Iran Standard Time|德黑兰=Tehran
Arabian Standard Time|迪拜=Dubai|阿布扎比=Abu Dhabi
Azerbaijan Standard Time|巴库=Baku
Georgian Standard Time|第比利斯=Tbilisi
Caucasus Standard Time|埃里温=Yerevan
Mauritius Standard Time|毛里求斯/路易港=Mauritius/Port Louis
Arab Standard Time|利雅得=Riyadh|多哈=Doha|科威特=Kuwait City
Arabic Standard Time|巴格达=Baghdad
Turkey Standard Time|伊斯坦布尔=Istanbul|安卡拉=Ankara
Israel Standard Time|耶路撒冷=Jerusalem|特拉维夫=Tel Aviv
Middle East Standard Time|贝鲁特=Beirut
Russian Standard Time|莫斯科=Moscow|圣彼得堡=Saint Petersburg/St Petersburg
Ekaterinburg Standard Time|叶卡捷琳堡=Yekaterinburg
N. Central Asia Standard Time|新西伯利亚=Novosibirsk
North Asia East Standard Time|伊尔库茨克=Irkutsk
Vladivostok Standard Time|海参崴/符拉迪沃斯托克=Vladivostok
Belarus Standard Time|明斯克=Minsk
FLE Standard Time|基辅=Kyiv/Kiev|赫尔辛基=Helsinki|索非亚=Sofia|里加=Riga|塔林=Tallinn|维尔纽斯=Vilnius
GTB Standard Time|雅典=Athens|布加勒斯特=Bucharest
Central Europe Standard Time|布拉格=Prague|布达佩斯=Budapest|贝尔格莱德=Belgrade
Central European Standard Time|华沙=Warsaw|萨格勒布=Zagreb
W. Europe Standard Time|柏林=Berlin|慕尼黑=Munich|法兰克福=Frankfurt|汉堡=Hamburg|阿姆斯特丹=Amsterdam|罗马=Rome|米兰=Milan|威尼斯=Venice|苏黎世=Zurich|日内瓦=Geneva|维也纳=Vienna|斯德哥尔摩=Stockholm|奥斯陆=Oslo
Romance Standard Time|巴黎=Paris|马德里=Madrid|巴塞罗那=Barcelona|布鲁塞尔=Brussels|哥本哈根=Copenhagen
GMT Standard Time|伦敦=London|曼彻斯特=Manchester|爱丁堡=Edinburgh|都柏林=Dublin|里斯本=Lisbon
Greenwich Standard Time|雷克雅未克/冰岛=Reykjavik|阿克拉=Accra
Morocco Standard Time|卡萨布兰卡=Casablanca
W. Central Africa Standard Time|拉各斯=Lagos|阿尔及尔=Algiers|突尼斯=Tunis
Egypt Standard Time|开罗=Cairo
South Africa Standard Time|约翰内斯堡=Johannesburg|开普敦=Cape Town
E. Africa Standard Time|内罗毕=Nairobi|亚的斯亚贝巴=Addis Ababa
Eastern Standard Time|纽约=New York/NYC|华盛顿=Washington/Washington DC|波士顿=Boston|费城=Philadelphia|亚特兰大=Atlanta|迈阿密=Miami|底特律=Detroit|多伦多=Toronto|渥太华=Ottawa|蒙特利尔=Montreal
Central Standard Time|芝加哥=Chicago|休斯敦/休斯顿=Houston|达拉斯=Dallas|奥斯汀=Austin|新奥尔良=New Orleans
Manitoba Standard Time,Central Standard Time|温尼伯=Winnipeg
Mountain Standard Time|丹佛=Denver|盐湖城=Salt Lake City
Alberta Standard Time,Mountain Standard Time|卡尔加里=Calgary|埃德蒙顿=Edmonton
US Mountain Standard Time|凤凰城=Phoenix
Pacific Standard Time|洛杉矶/洛城=Los Angeles/LA|旧金山/三藩市/硅谷=San Francisco/SF/Silicon Valley|西雅图=Seattle|圣迭戈/圣地亚哥(美国)=San Diego|圣何塞=San Jose|拉斯维加斯=Las Vegas|波特兰=Portland
British Columbia Standard Time,Yukon Standard Time|温哥华=Vancouver|维多利亚=Victoria
Alaskan Standard Time|安克雷奇=Anchorage
Hawaiian Standard Time|檀香山/火奴鲁鲁/夏威夷=Honolulu/Hawaii
Atlantic Standard Time|哈利法克斯=Halifax
Newfoundland Standard Time|圣约翰斯=St. John's
Central Standard Time (Mexico)|墨西哥城=Mexico City
Cuba Standard Time|哈瓦那=Havana
SA Pacific Standard Time|利马=Lima|波哥大=Bogota|巴拿马城=Panama City
Venezuela Standard Time|加拉加斯=Caracas
Pacific SA Standard Time|圣地亚哥=Santiago
Argentina Standard Time|布宜诺斯艾利斯=Buenos Aires
E. South America Standard Time|圣保罗=Sao Paulo|里约热内卢/里约=Rio de Janeiro/Rio|巴西利亚=Brasilia
Montevideo Standard Time|蒙得维的亚=Montevideo
W. Australia Standard Time|珀斯=Perth
AUS Central Standard Time|达尔文=Darwin
Cen. Australia Standard Time|阿德莱德=Adelaide
E. Australia Standard Time|布里斯班=Brisbane|黄金海岸=Gold Coast
AUS Eastern Standard Time|悉尼=Sydney|墨尔本=Melbourne|堪培拉=Canberra
Tasmania Standard Time|霍巴特=Hobart
West Pacific Standard Time|关岛=Guam|塞班=Saipan
New Zealand Standard Time|奥克兰=Auckland|惠灵顿=Wellington|基督城=Christchurch|皇后镇=Queenstown
Fiji Standard Time|斐济/苏瓦=Fiji/Suva
'@
# 用第一个英文名当标识
$city = [ordered]@{}
foreach ($l in $table -split '\r?\n') {
    $z, $v = $l.Split('|')
    foreach ($c in $v) { $a, $b = $c.Split('='); $k = $b.Split('/')[0]; $city[$k] = @{ key = $k; zone = $z; zh = $a.Split('/'); en = $b.Split('/') } }
}
function Title($c) { if ($zh) { $c.zh[0] } else { $c.key } }
function Norm([string]$s) { ($s -replace "[\s.'’]").ToLowerInvariant() }
# 完全相同的优先，其次开头相同，最后是包含
function Find([string]$s) {
    $q = Norm $s
    if ($q.Length -gt 2 -and $q.EndsWith('市')) { $q = $q.TrimEnd('市') }
    if (!$q) { return }
    $head = @(); $part = @()
    foreach ($c in $city.Values) {
        $rank = 0
        foreach ($n in $c.zh + $c.en) {
            $n = (Norm $n)
            if ($n -eq $q -or $n -eq "${q}市") { return $c }
            if ($n.StartsWith($q, 'Ordinal')) { $rank = 2 } elseif (!$rank -and $n.Contains($q)) { $rank = 1 }
        }
        if ($rank -eq 2) { $head += $c } elseif ($rank) { $part += $c }
    }
    if ($head) { $head } else { $part }
}
function Zone($c) { foreach ($i in $c.zone.Split(',')) { try { return [TimeZoneInfo]::FindSystemTimeZoneById($i) } catch { } } }

# ---------- 数据：一行一个城市 ----------
$file = [IO.Path]::Combine($env:DESKGLAZE_DATA, 'cities.txt')
$list = [Collections.ArrayList]::new()
$warn = ''; $locked = $false
try {
    $in = if ([IO.File]::Exists($file)) { [IO.File]::ReadAllLines($file) } else { 'London', 'New York', 'Los Angeles', 'Tokyo', 'Paris', 'Sydney' }
    foreach ($k in $in) { if ($city.Contains($k.Trim()) -and !$list.Contains($city[$k.Trim()].key)) { [void]$list.Add($city[$k.Trim()].key) } }
} catch { $locked = $true; $warn = T '数据文件暂时读不了，这次的改动不会保存' 'Cannot read the saved cities, changes are not saved' }
function Save {
    try {
        [IO.File]::WriteAllLines("$file.tmp", [string[]]@($list))
        if ([IO.File]::Exists($file)) { [IO.File]::Replace("$file.tmp", $file, [NullString]::Value) } else { [IO.File]::Move("$file.tmp", $file) }
    } catch { $script:warn = T '没能保存，请检查磁盘空间和文件权限' 'Could not save, check disk space and permissions' }
}

$act, $arg = "$env:DESKGLAZE_ACTION" -split ':', 2
$sel = if ($act -eq 'sel') { $arg } else { '' }
$pick = @()
if (!$locked) {
    $add = $null
    if ($act -eq 'add') {
        $t = "$env:DESKGLAZE_TEXT".Trim()
        $f = @(if ($t) { Find $t })
        if ($f.Count -eq 1) { $add = $f[0] }
        elseif ($f.Count) { $pick = @($f | Select-Object -First 8) }
        elseif ($t) {
            if ($t.Length -gt 30) { $t = $t.Substring(0, 30) + '…' }
            $warn = T "没有收录「$t」，试试同一时区的大城市，中英文都行" "`"$t`" is not in the list, try a big city in the same time zone"
        }
    } elseif ($act -eq 'pick') { $add = $city[$arg] }
    if ($add) {
        if ($list.Contains($add.key)) { $sel = $add.key }
        elseif ($list.Count -ge 30) { $warn = T '最多放 30 个城市，先删掉几个吧' 'Up to 30 cities, delete some first' }
        else { [void]$list.Add($add.key); $sel = $add.key; Save }
    }
    if ($act -eq 'del' -and $list.Contains($arg)) { $list.Remove($arg); Save }
    if ($act -eq 'top' -and $list.Contains($arg)) { $list.Remove($arg); $list.Insert(0, $arg); Save }
}

# ---------- 显示 ----------
$local = [TimeZoneInfo]::Local
$here = [TimeZoneInfo]::ConvertTimeFromUtc($utc, $local)
$week = '周日', '周一', '周二', '周三', '周四', '周五', '周六'
function Span([TimeSpan]$d) { $m = [math]::Abs([int]$d.TotalMinutes); "$([math]::Floor($m / 60))$(if ($m % 60) { ':{0:D2}' -f ($m % 60) })" }
function Look($key) {
    $c = $city[$key]; $z = Zone $c
    if (!$z) { return @{ c = $c } }
    $t = [TimeZoneInfo]::ConvertTimeFromUtc($utc, $z)
    $off = $z.GetUtcOffset($utc)
    @{ c = $c; t = $t; off = $off; diff = $off - $local.GetUtcOffset($utc); dst = $z.IsDaylightSavingTime($utc)
        light = $t.Hour -ge 6 -and $t.Hour -lt 18; day = [math]::Sign(($t.Date - $here.Date).Days) }
}
$dayName = if ($zh) { '昨天', '今天', '明天' } else { 'Yesterday', 'Today', 'Tomorrow' }
function Cell($x) {
    $k = $x.c.key
    $o = "cell $(Title $x.c) | cols=3 act=`"$(if ($k -eq $sel) { 'none' } else { "sel:$k" })`""
    if ($k -eq $sel) { $o += ' check=1' }
    if (!$x.t) { return $o + " right=`"--:--`" sub=`"$(T '系统没有此时区' 'No zone data')`"" }
    $m = [int]$x.diff.TotalMinutes
    $d = if (!$m) { T '同时' 'same' } else { "$(if ($m -gt 0) { '+' } else { '-' })$(Span $x.diff)$(if ($m % 60 -eq 0) { T ' 小时' 'h' })" }
    $o + " icon=w0$(if (!$x.light) { 'n' }) right=`"$($x.t.ToString('HH:mm', $inv))`" sub=`"$($dayName[$x.day + 1]) $d`""
}
# 点中的城市：一句完整说明和按钮
function Detail($x) {
    $k = $x.c.key
    if ($x.t) {
        $m = [int]$x.diff.TotalMinutes; $h = [math]::Floor([math]::Abs($m) / 60); $r = [math]::Abs($m) % 60
        $u = 'UTC' + $(if ($x.off.Ticks -lt 0) { '-' } else { '+' }) + (Span $x.off)
        if ($zh) {
            $s = "$($x.t.ToString('M月d日', $inv)) $($week[[int]$x.t.DayOfWeek]) · $(if ($x.light) { '白天' } else { '夜里' }) · " + $(if ($m) { "比本地$(if ($m -gt 0) { '快' } else { '慢' })$(if ($h) { " $h 小时" })$(if ($r) { " $r 分钟" })" } else { '与本地相同' }) + " · $u$(if ($x.dst) { ' 夏令时' })"
        } else {
            $s = "$($x.t.ToString('ddd, MMM d', $inv)) · $(if ($x.light) { 'day' } else { 'night' }) · " + $(if ($m) { "$(Span $x.diff)$(if (!$r) { 'h' }) $(if ($m -gt 0) { 'ahead' } else { 'behind' })" } else { 'same as local' }) + " · $u$(if ($x.dst) { ' DST' })"
        }
        "text $s | dim size=11.5"
    }
    if ($list[0] -ne $k) { "button $(T '移到最前' 'Move to front') | icon=E74A act=`"top:$k`"" }
    "button $(T '删除' 'Delete') | icon=E74D color=#FF453A act=`"del:$k`""
}

$all = @(foreach ($k in $list) { Look $k })
if ($bar -ne '0' -and $all.Count -and $all[0].t) { "$(Title $all[0].c) $($all[0].t.ToString('HH:mm', $inv)) | icon=E909" } else { '| icon=E909' }
'==='
"title $(T '世界时钟' 'World clock') | right=`"$(T '本地' 'Local') $($here.ToString('HH:mm', $inv))`" act=refresh"
"input $(T '添加城市，例如 新加坡 或 Singapore' 'Add a city, e.g. Singapore') | act=add"
if ($warn) { "text $warn | color=#FF9F0A" }
if ($pick) {
    "text $(T '要添加哪一个？' 'Which one?') | dim"
    foreach ($c in $pick) { "row $(if ($zh) { "$($c.zh[0])  $($c.key)" } else { $c.key }) | icon=E710 act=`"pick:$($c.key)`"" }
}
'gap'
if (!$all.Count -and !$locked) { "text $(T '还没有城市，在上面输入名字，按回车添加' 'No cities yet. Type a name above and press Enter') | dim" }
for ($i = 0; $i -lt $all.Count; $i += 3) {
    $row = $all[$i..[math]::Min($i + 2, $all.Count - 1)]
    foreach ($x in $row) { Cell $x }
    foreach ($x in $row) { if ($x.c.key -eq $sel) { Detail $x } }
}
if ($bar -ne '0') {
    'gap'
    "text $(T '顶栏时间靠每分钟启动一次脚本更新，最多晚一分钟（省电模式四分钟）。想更省电，可在插件设置里改成只显示图标' 'The top bar time runs a script every minute and can lag by up to a minute (four in battery saver). Choose Icon only in settings to save power') | dim size=11"
}
