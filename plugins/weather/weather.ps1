param([string]$city = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
if (!$city.Trim() -and !$zh) { 'Set a city'; '==='; 'title Weather'; 'text Enter a city name in the plugin settings, such as Berlin'; exit }
if (!$city.Trim()) { '填写城市'; '==='; 'title 天气'; 'text 在插件设置里填写城市名，比如「杭州」'; exit }

# 城市的经纬度记在数据目录里，不用每次都查
$inv = [Globalization.CultureInfo]::InvariantCulture
$save = Join-Path $env:DESKGLAZE_DATA 'place.json'
$spot = $null
if (Test-Path $save) { $spot = Get-Content $save -Raw -Encoding UTF8 | ConvertFrom-Json }
if (!$spot -or $spot.city -ne $city -or $spot.lang -ne $env:DESKGLAZE_LANG) {
    $r = Invoke-RestMethod ('https://geocoding-api.open-meteo.com/v1/search?count=1&language=' + $(if ($zh) { 'zh' } else { 'en' }) + '&name=' + [Uri]::EscapeDataString($city)) -TimeoutSec 10
    if (!$r.results -and !$zh) { 'City not found'; '==='; 'title Weather'; "text Could not find $($city -replace '[|"]'), check the spelling"; exit }
    if (!$r.results) { '找不到城市'; '==='; 'title 天气'; "text 没有找到「$($city -replace '[|"]')」，换个写法试试，比如去掉「市」"; exit }
    $spot = [pscustomobject]@{ city = $city; lang = $env:DESKGLAZE_LANG; name = $r.results[0].name; lat = $r.results[0].latitude; lon = $r.results[0].longitude }
    $spot | ConvertTo-Json | Set-Content $save -Encoding UTF8
}
$u = 'https://api.open-meteo.com/v1/forecast?latitude={0}&longitude={1}' -f $spot.lat.ToString($inv), $spot.lon.ToString($inv)
$w = Invoke-RestMethod ($u + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day&hourly=temperature_2m&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset&timezone=auto&forecast_days=6') -TimeoutSec 12

function Name($c) {
    if (!$zh) {
        switch ($c) {
            0 { 'Clear' } { $_ -in 1, 2 } { 'Cloudy' } 3 { 'Overcast' } { $_ -in 45, 48 } { 'Fog' } { $_ -ge 51 -and $_ -le 57 } { 'Drizzle' }
            { $_ -in 61, 80 } { 'Light rain' } { $_ -in 63, 66, 81 } { 'Rain' } { $_ -in 65, 67, 82 } { 'Heavy rain' }
            { $_ -in 71, 85 } { 'Light snow' } { $_ -in 73, 77 } { 'Snow' } { $_ -in 75, 86 } { 'Heavy snow' } { $_ -ge 95 } { 'Storm' } default { 'Unknown' }
        }
        return
    }
    switch ($c) {
        0 { '晴' } { $_ -in 1, 2 } { '多云' } 3 { '阴' } { $_ -in 45, 48 } { '雾' } { $_ -ge 51 -and $_ -le 57 } { '毛毛雨' }
        { $_ -in 61, 80 } { '小雨' } { $_ -in 63, 66, 81 } { '中雨' } { $_ -in 65, 67, 82 } { '大雨' }
        { $_ -in 71, 85 } { '小雪' } { $_ -in 73, 77 } { '中雪' } { $_ -in 75, 86 } { '大雪' } { $_ -ge 95 } { '雷雨' } default { '未知' }
    }
}
function T($v) { '{0}°' -f [math]::Round($v) }
$c = $w.current; $d = $w.daily
$icon = 'w' + $c.weather_code + $(if ($c.is_day) { '' } else { 'n' })
"$(T $c.temperature_2m) $(Name $c.weather_code)"
'==='
$place = $spot.name -replace '[|"]'
"title $place | right=`"$(if ($zh) { "$($c.time.Substring(11)) 更新" } else { "Updated $($c.time.Substring(11))" })`" act=refresh"
"big $(T $c.temperature_2m) | icon=$icon sub=`"$(Name $c.weather_code)`" right=`"$(T $d.temperature_2m_min[0]) / $(T $d.temperature_2m_max[0])`""
$word = if ($zh) { '体感', '湿度', '风速', '日落', '接下来 24 小时', '今天' } else { 'Feels like', 'Humidity', 'Wind', 'Sunset', 'Next 24 hours', 'Today' }
"cell $($word[0]) | right=`"$(T $c.apparent_temperature)`""
"cell $($word[1]) | right=`"$($c.relative_humidity_2m)%`""
"cell $($word[2]) | right=`"$([math]::Round($c.wind_speed_10m)) km/h`""
"cell $($word[3]) | right=`"$($d.sunset[0].Substring(11))`""
'gap'
# 接下来 24 小时，每 2 小时一根
$i = 0
while ($i -lt $w.hourly.time.Count - 24 -and [string]::CompareOrdinal($w.hourly.time[$i], $c.time) -lt 0) { $i++ }
$k = 0..11 | ForEach-Object { $i + $_ * 2 }
$data = ($k | ForEach-Object { $w.hourly.temperature_2m[$_].ToString($inv) }) -join ','
$hour = ($k | ForEach-Object { $w.hourly.time[$_].Substring(11, 2) }) -join ','
"chart $($word[4]) | fit data=$data labels=`"$hour`""
'gap'
$week = if ($zh) { '周日', '周一', '周二', '周三', '周四', '周五', '周六' } else { 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat' }
for ($n = 0; $n -lt $d.time.Count; $n++) {
    $day = if ($n -eq 0) { $word[5] } else { $week[[int][datetime]::ParseExact($d.time[$n], 'yyyy-MM-dd', $inv).DayOfWeek] }
    "cell $day | icon=w$($d.weather_code[$n]) right=`"$(T $d.temperature_2m_max[$n])`" sub=`"$(T $d.temperature_2m_min[$n])`""
}
