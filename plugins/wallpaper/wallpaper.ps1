$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
Add-Type -AssemblyName System.Net.Http, System.Drawing
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
$inv = [Globalization.CultureInfo]::InvariantCulture
$dir = $env:DESKGLAZE_DATA
$auto = $args[0] -eq '1'
function L($a, $b) { if ($zh) { $a } else { $b } }
function Safe($s) { "$s" -replace '["|\x00-\x1f]' }

$http = New-Object Net.Http.HttpClientHandler
$http.AllowAutoRedirect = $false
function Bing([uri]$u) { $u.IsAbsoluteUri -and $u.Scheme -eq 'https' -and $u.IsDefaultPort -and ($u.Host -eq 'bing.com' -or $u.Host.EndsWith('.bing.com')) }
# 只连必应：每次跳转都重新检查域名（国内会转到 cn.bing.com）
function Get-Bing([uri]$u, $secs, $size) {
    $web = New-Object Net.Http.HttpClient $http, $false
    $web.Timeout = [TimeSpan]::FromSeconds($secs)
    $web.MaxResponseContentBufferSize = $size
    [void]$web.DefaultRequestHeaders.TryAddWithoutValidation('User-Agent', 'deskglaze-plugin')
    foreach ($i in 0..3) {
        if (!(Bing $u)) { throw 'host' }
        $r = $web.GetAsync($u).GetAwaiter().GetResult()
        if ([int]$r.StatusCode -in 301, 302, 303, 307, 308) { $u = New-Object Uri $u, $r.Headers.Location; continue }
        if (!$r.IsSuccessStatusCode) { throw 'status' }
        return , $r.Content.ReadAsByteArrayAsync().Result
    }
    throw 'redirect'
}
function Put($file, [byte[]]$data) {
    [IO.File]::WriteAllBytes("$file.tmp", $data)
    if ([IO.File]::Exists($file)) { [IO.File]::Replace("$file.tmp", $file, [NullString]::Value) } else { [IO.File]::Move("$file.tmp", $file) }
}
# 下载一张图，确认真的是 JPEG 而且尺寸合理才留下
function Save-Pic($url, $file, $secs, $size, $wide) {
    if ([IO.File]::Exists($file)) { return }
    $b = Get-Bing $url $secs $size
    $s = New-Object IO.MemoryStream (, $b)
    $p = [Drawing.Image]::FromStream($s, $false, $false)
    try { if ($p.RawFormat.Guid -ne [Drawing.Imaging.ImageFormat]::Jpeg.Guid -or $p.Width -lt $wide -or $p.Width -gt 8000 -or $p.Height -lt $wide / 3 -or $p.Height -gt 8000) { throw 'image' } }
    finally { $p.Dispose(); $s.Dispose() }
    Put $file $b
}

# 图片清单：这个接口没有公开文档，每个字段都检查，不合格的跳过
$file = Join-Path $dir 'list.json'
$mkt = L 'zh-CN' 'en-US'
function Read-List($text) {
    foreach ($i in ($text | ConvertFrom-Json).images) {
        if ("$($i.urlbase)" -notmatch '^/th\?id=OHR\.([A-Za-z0-9_-]{1,100})\z') { continue }
        $name = $Matches[1]
        if ("$($i.fullstartdate)" -notmatch '^\d{12}\z') { continue }
        # 开始时间是 UTC：中国的图在北京时间零点换，美国的在太平洋时间零点换
        $t = [DateTime]::MinValue
        if (![DateTime]::TryParseExact($i.fullstartdate, 'yyyyMMddHHmm', $inv, 'None', [ref]$t)) { continue }
        $link = "$($i.copyrightlink)"
        $u = $null
        if ($link -match '["|\s]' -or ![Uri]::TryCreate($link, 'Absolute', [ref]$u) -or !(Bing $u)) { $link = 'https://www.bing.com' }
        @{ name = $name; day = $t.AddHours($(if ($zh) { 8 } else { 0 })); title = Safe $i.title; by = Safe $i.copyright; link = $link }
    }
}
$list = @(); $got = [DateTime]::MinValue; $fail = $false
try {
    $j = [IO.File]::ReadAllText($file) | ConvertFrom-Json
    if ($j.mkt -eq $mkt) { $list = @(Read-List $j.text); $got = [DateTime]::ParseExact($j.at, 's', $inv) }
} catch { }
$act, $key = "$env:DESKGLAZE_ACTION" -split ':', 2
$old = [DateTime]::UtcNow - $got
$today = [DateTime]::UtcNow.AddHours($(if ($zh) { 8 } else { -8 })).Date
# 有今天的图就用缓存；翻看和设壁纸时不等清单
if (!$list -or $act -eq 'refresh' -or (!$act -and ($list[0].day.Date -lt $today -or $old.TotalHours -gt 6 -or $old.Ticks -lt 0))) {
    try {
        $text = [Text.Encoding]::UTF8.GetString((Get-Bing "https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=$mkt" 8 1MB))
        $new = @(Read-List $text)
        if (!$new) { throw 'list' }
        $list = $new; $got = [DateTime]::UtcNow
        Put $file ([Text.Encoding]::UTF8.GetBytes((@{ mkt = $mkt; at = $got.ToString('s', $inv); text = $text } | ConvertTo-Json -Compress)))
    } catch { $fail = $true }
}
$list = @($list | Sort-Object { $_.day } -Descending)

function Big($p) { Join-Path $dir "bing-$($p.name)-uhd.jpg" }
# 正在用的壁纸：系统把路径记在几个地方（总的、每个显示器、每个虚拟桌面），读不到时返回空
function Used {
    try {
        $o = @()
        $k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Control Panel\Desktop')
        foreach ($n in $k.GetValueNames()) {
            if ($n -eq 'WallPaper') { $o += "$($k.GetValue($n))" }
            elseif ($n -like 'TranscodedImageCache*') { $o += [Text.Encoding]::Unicode.GetString($k.GetValue($n)) }
        }
        $d = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\Microsoft\Windows\CurrentVersion\Explorer\VirtualDesktops\Desktops')
        if ($d) { foreach ($n in $d.GetSubKeyNames()) { $o += "$($d.OpenSubKey($n).GetValue('Wallpaper'))" } }
        $o -join "`n"
    } catch { '' }
}
function Set-Wall($p) {
    $f = Big $p
    # 先要原图，没有就用 1080p
    try { Save-Pic "https://www.bing.com/th?id=OHR.$($p.name)_UHD.jpg" $f 30 30MB 1900 }
    catch { Save-Pic "https://www.bing.com/th?id=OHR.$($p.name)_1920x1080.jpg" $f 10 10MB 1900 }
    $api = Add-Type -PassThru -Name Wall -Namespace DeskGlaze -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool SystemParametersInfo(uint action, uint param, string file, uint flags);'
    # 20 = 设置壁纸，3 = 保存到用户配置并通知其他程序
    if (!$api::SystemParametersInfo(20, 0, $f, 3)) { throw 'set' }
}

$note = ''; $warn = $false
$at = 0
for ($i = 0; $i -lt $list.Count; $i++) { if ($list[$i].name -eq $key) { $at = $i } }
$p = if ($list) { $list[$at] }
if ($act -eq 'set' -and $p.name -eq $key) {
    try { Set-Wall $p; $note = L '已设为壁纸' 'Wallpaper set' } catch { $warn = $true; $note = L '没能设为壁纸，图片下载失败或系统不允许' 'Could not set it: download failed or not allowed' }
}
# 自动更换：每张新图只换一次，之后主人自己换了别的也不会改回来
if ($auto -and !$act -and $list) {
    $mark = Join-Path $dir 'auto.txt'
    $last = try { [IO.File]::ReadAllText($mark) } catch { '' }
    if ($last -ne $list[0].name) {
        try {
            if (!(Used).Contains([IO.Path]::GetFileName((Big $list[0])))) { Set-Wall $list[0] }
            Put $mark ([Text.Encoding]::UTF8.GetBytes($list[0].name))
        } catch { $warn = $true; $note = L '自动更换没有成功，稍后再试' 'Automatic change failed, will try again' }
    }
}
$used = Used

$small = ''
if ($p) {
    $small = "bing-$($p.name).jpg"
    try { Save-Pic "https://www.bing.com/th?id=OHR.$($p.name)_1920x1080.jpg&w=800&h=450&rs=1&c=4" (Join-Path $dir $small) 8 3MB 300 } catch { $small = '' }
    # 只清理自己下载的、已经不在清单里的图；读不到当前壁纸时不删大图
    if (!$act) {
        $keep = @($list | ForEach-Object { "bing-$($_.name).jpg"; "bing-$($_.name)-uhd.jpg" })
        foreach ($f in [IO.Directory]::GetFiles($dir, 'bing-*.jpg') + [IO.Directory]::GetFiles($dir, 'bing-*.jpg.tmp')) {
            $n = [IO.Path]::GetFileName($f)
            if ($keep -contains $n -or ($n -like '*-uhd.jpg' -and (!$used -or $used.IndexOf($n, [StringComparison]::OrdinalIgnoreCase) -ge 0))) { continue }
            try { [IO.File]::Delete($f) } catch { }
        }
    }
}

' | icon=E91B'
'---'
"$(L '打开图片文件夹' 'Open picture folder') | icon=E838 open=`"$dir`""
"$(L '必应首页' 'Bing') | icon=E774 open=https://www.bing.com"
'==='
if (!$p) {
    "title $(L '每日壁纸' 'Daily wallpaper')"
    "text $(L '还没有图片，连不上必应或返回的内容不对' 'No pictures yet: could not get valid data from Bing') | color=#FF9F0A"
    "button $(L '重试' 'Try again') | icon=E72C act=refresh"
    exit
}
$right = if ($fail) { L "更新失败，清单取于 $($got.ToLocalTime().ToString('MM-dd HH:mm', $inv))" "Offline, list from $($got.ToLocalTime().ToString('MM-dd HH:mm', $inv))" } elseif ($zh) { $p.day.ToString('M月d日', $inv) } else { $p.day.ToString('MMM d', $inv) }
"title $(L '每日壁纸' 'Daily wallpaper') | right=`"$right`" act=refresh"
if ($small) { "image $small | size=200" } else { "text $(L '预览图下载失败' 'Could not download the preview') | color=#FF9F0A" }
"text $($p.title) | bold size=14"
"text $($p.by) | dim size=11.5"
if ($note) { "text $note | $(if ($warn) { 'color=#FF9F0A' } else { 'color=#30D158' })" }
'gap'
$b = if ($at + 1 -lt $list.Count) { "act=go:$($list[$at + 1].name)" } else { 'dim' }
"button $(L '前一天' 'Older') | icon=E76B $b"
$b = if ($at) { "act=go:$($list[$at - 1].name)" } else { 'dim' }
"button $(L '后一天' 'Newer') | icon=E76C $b"
$b = if ($used.IndexOf([IO.Path]::GetFileName((Big $p)), [StringComparison]::OrdinalIgnoreCase) -ge 0) { "$(L '当前壁纸' 'In use') | icon=E73E dim" } else { "$(L '设为壁纸' 'Set') | icon=E91B check=1 act=set:$($p.name)" }
"button $b"
'gap'
"row $(L '打开图片所在文件夹' 'Open picture folder') | icon=E838 open=`"$dir`""
"row $(L '在必应上了解这张图' 'About this picture on Bing') | icon=E774 open=`"$($p.link)`""
