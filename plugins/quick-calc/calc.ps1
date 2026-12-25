[Console]::OutputEncoding = [Text.Encoding]::UTF8
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
$inv = [Globalization.CultureInfo]::InvariantCulture
function L($a, $b) { if ($zh) { $a } else { $b } }

# ---------- 算式 ----------
# 数值先用 decimal（0.1+0.2 正好是 0.3），放不下时换成 double

function Check([double]$d) {
    if ([double]::IsNaN($d)) { throw 'nan' }
    if ([double]::IsInfinity($d)) { throw 'big' }
    $d
}
function Parse-Num([string]$s) {
    if ($s -match '^0[xbo]') {
        try { return [decimal][Convert]::ToUInt64($s.Substring(2), @{ x = 16; b = 2; o = 8 }[$s.Substring(1, 1)]) } catch { throw 'big' }
    }
    $s = $s.Replace(',', '')
    $d = try { [double]::Parse($s, 'Float', $inv) } catch { throw 'big' }
    $m = [decimal]0
    if (($d -eq 0 -or [math]::Abs($d) -ge 1e-12) -and [decimal]::TryParse($s, 'Float', $inv, [ref]$m)) { $m } else { $d }
}
function Op([string]$o, $a, $b) {
    if ($o -in '/', 'mod' -and $b -eq 0) { throw 'zero' }
    if ($a -is [decimal] -and $b -is [decimal]) {
        try {
            $r = switch ($o) { '+' { [decimal]::Add($a, $b) } '-' { [decimal]::Subtract($a, $b) } '*' { [decimal]::Multiply($a, $b) } '/' { [decimal]::Divide($a, $b) } 'mod' { [decimal]::Remainder($a, $b) } }
            # decimal 只有 28 位小数，太小的积和商改用 double
            if ($o -notin '*', '/' -or $a -eq 0 -or $b -eq 0 -or [math]::Abs($r) -ge 1e-12) { return $r }
        } catch { }
    }
    $x = [double]$a; $y = [double]$b
    $r = switch ($o) { '+' { $x + $y } '-' { $x - $y } '*' { $x * $y } '/' { $x / $y } 'mod' { $x % $y } }
    if ($o -in '+', '-' -and [math]::Abs($r) -lt 1e-15 * [math]::Max([math]::Abs($x), [math]::Abs($y))) { $r = 0 }
    Check $r
}
function Pow($a, $b) {
    if ($a -eq 0 -and $b -lt 0) { throw 'zero' }
    $d = Check ([math]::Pow([double]$a, [double]$b))
    $n = [math]::Abs([double]$b)
    if ($a -isnot [decimal] -or $n -gt 1000 -or $n -ne [math]::Floor($n) -or [math]::Abs($d) -gt 7e28 -or [math]::Abs($d) -lt 1e-12) { return $d }
    $r = [decimal]1; $n = [int]$n
    while ($n) {
        if ($n -band 1) { $r = Op '*' $r $a }
        $n = $n -shr 1
        if ($n) { $a = Op '*' $a $a }
    }
    if ($b -lt 0) { Op '/' ([decimal]1) $r } else { $r }
}
$funcs = 'sqrt', 'cbrt', 'abs', 'floor', 'ceil', 'round', 'exp', 'ln', 'log', 'log10', 'log2', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'min', 'max', 'fact'
function Call([string]$f, $v) {
    $max = switch ($f) { { $_ -in 'min', 'max' } { 99 } { $_ -in 'log', 'round' } { 2 } default { 1 } }
    if ($v.Count -lt 1 -or $v.Count -gt $max) { throw 'syntax' }
    $x = $v[0]; $d = [double]$x
    $turn = if ($script:deg) { [math]::PI / 180 } else { 1 }
    if ($f -match '^a?(sin|cos|tan)$') { $script:trig = $true }
    # 去掉 sin(pi) 这类结果里的浮点误差
    $tidy = { param($r) if ([math]::Abs($r) -lt 1e-15 -and [math]::Abs($d) -gt 0.1) { 0.0 } else { $r } }
    $r = switch ($f) {
        'sqrt' { [math]::Sqrt($d) }
        'cbrt' { [math]::Sign($d) * [math]::Pow([math]::Abs($d), 1 / 3) }
        'abs' { return [math]::Abs($x) }
        'floor' { return [math]::Floor($x) }
        'ceil' { return [math]::Ceiling($x) }
        'round' {
            $n = if ($v.Count -gt 1) { [double]$v[1] } else { 0 }
            if ($n -lt 0 -or $n -gt 15 -or $n -ne [math]::Floor($n)) { throw 'syntax' }
            return [math]::Round($x, [int]$n, [MidpointRounding]::AwayFromZero)
        }
        'exp' { [math]::Exp($d) }
        { $_ -in 'ln', 'log', 'log10', 'log2' } {
            if ($d -le 0) { throw 'nan' }
            if ($f -eq 'ln') { [math]::Log($d) } elseif ($f -eq 'log2') { [math]::Log($d, 2) } elseif ($v.Count -lt 2) { [math]::Log10($d) } else {
                if ($v[1] -le 0 -or $v[1] -eq 1) { throw 'nan' }
                [math]::Log($d) / [math]::Log([double]$v[1])
            }
        }
        'sin' { & $tidy ([math]::Sin($d * $turn)) }
        'cos' { & $tidy ([math]::Cos($d * $turn)) }
        'tan' {
            if ([math]::Abs([math]::Cos($d * $turn)) -lt 1e-15) { throw 'nan' }
            & $tidy ([math]::Tan($d * $turn))
        }
        'asin' { [math]::Asin($d) / $turn }
        'acos' { [math]::Acos($d) / $turn }
        'atan' { [math]::Atan($d) / $turn }
        'min' { foreach ($y in $v) { if ($y -lt $x) { $x = $y } }; return $x }
        'max' { foreach ($y in $v) { if ($y -gt $x) { $x = $y } }; return $x }
        'fact' {
            if ($d -lt 0 -or $d -ne [math]::Floor($d)) { throw 'nan' }
            if ($d -gt 170) { throw 'big' }
            $m = [decimal]1
            for ($k = 2; $k -le $d; $k++) { $m = Op '*' $m ([decimal]$k) }
            return $m
        }
    }
    Check $r
}

$token = [regex]'\G\s*(0x[0-9a-f]+|0b[01]+|0o[0-7]+|(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?|[a-z][a-z0-9]*|\*\*|[-+*/%^(),°!])'
$comma = [regex]'\G\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?)(?![\d,])'
function Tokens([string]$s) {
    $list = [Collections.Generic.List[string]]::new()
    # 函数的括号里，逗号用来分隔参数；其他地方是千位分隔符
    $stack = [Collections.Generic.Stack[bool]]::new()
    $s = $s.TrimEnd()
    for ($i = 0; $i -lt $s.Length; $i += $m.Length) {
        $m = if (!$stack.Contains($true)) { $comma.Match($s, $i) } else { $null }
        if (!$m -or !$m.Success) { $m = $token.Match($s, $i) }
        if (!$m.Success) { throw 'syntax' }
        $t = $m.Groups[1].Value
        if ($t -eq '(') { $stack.Push($list.Count -and $funcs -contains $list[$list.Count - 1]) } elseif ($t -eq ')' -and $stack.Count) { [void]$stack.Pop() }
        $list.Add($(if ($t -eq '**') { '^' } else { $t }))
    }
    $list.Add('')
    , $list
}
# 优先级：1 加减，2 乘除和取余，3 正负号，4 乘方
function Expr([int]$min, [int]$depth) {
    if ($depth -gt 40) { throw 'deep' }
    $t = $tk[$script:at++]
    if ($t -match '^[.\d]') { $v = Parse-Num $t }
    elseif ($t -in '-', '+') {
        $v = Expr 3 ($depth + 1)
        if ($t -eq '-') { $v = Op '-' ([decimal]0) $v }
    }
    elseif ($t -eq '(') {
        $v = Expr 1 ($depth + 1)
        if ($tk[$script:at++] -ne ')') { throw 'paren' }
    }
    elseif ($t -eq 'pi') { $v = [math]::PI }
    elseif ($t -eq 'e') { $v = [math]::E }
    elseif ($funcs -contains $t) {
        $a = [Collections.ArrayList]::new()
        if ($tk[$script:at] -eq '(') {
            do { $script:at++; [void]$a.Add((Expr 1 ($depth + 1))) } while ($tk[$script:at] -eq ',')
            if ($tk[$script:at++] -ne ')') { throw 'paren' }
        } else { [void]$a.Add((Expr 3 ($depth + 1))) }
        $v = Call $t $a
    }
    else { throw 'syntax' }

    while ($true) {
        $t = $tk[$script:at]
        # 后面还有数就是取余，否则是百分号
        $rem = $t -eq '%' -and $tk[$script:at + 1] -match '^[.\da-z(]'
        if ($t -eq '%' -and !$rem) { $v = Op '/' $v ([decimal]100); $script:at++; continue }
        if ($t -eq '!') { $v = Call 'fact' @($v); $script:at++; continue }
        if ($t -eq '°') { if (!$script:deg) { $v = Op '*' $v ([math]::PI / 180) }; $script:at++; continue }
        $o, $p = if ($t -in '+', '-') { $t, 1 } elseif ($t -in '*', '/') { $t, 2 } elseif ($rem -or $t -eq 'mod') { 'mod', 2 } elseif ($t -eq '^') { '^', 4 } elseif ($t -match '^[a-z(]') { '', 2 } else { $null, 0 }
        if ($p -eq 0 -or $p -lt $min) { return $v }
        # 省略的乘号：2pi、3(1+2)
        if ($o) { $script:at++ } else { $o = '*' }
        $from = $script:at
        $b = Expr $(if ($p -eq 4) { 4 } else { $p + 1 }) ($depth + 1)
        if ($p -eq 1 -and $script:at - $from -eq 2 -and $tk[$script:at - 1] -eq '%') {
            $script:pct = $true
            if ($script:share) { $b = Op '*' $v $b }
        }
        $v = if ($o -eq '^') { Pow $v $b } else { Op $o $v $b }
    }
}
function Calc([string]$s, [bool]$deg = $false, [bool]$share = $true) {
    $script:deg = $deg; $script:share = $share; $script:trig = $false; $script:pct = $false; $script:at = 0
    $script:tk = Tokens $s
    $v = Expr 1 0
    if ($tk[$script:at] -eq ')') { throw 'paren' }
    if ($tk[$script:at] -ne '') { throw 'syntax' }
    $v
}
function Num($v, [int]$sig = 15) {
    $long = '0.############################'
    if ($v -is [decimal]) {
        if ($v -eq [decimal]::Truncate($v)) { return $v.ToString('0', $inv) }
        $s = $v.ToString($long, $inv)
        if ($sig -eq 15 -and $s.Length - $s.IndexOf('.') -le 11 -and $s.Length -le 22) { return $s }
    }
    $d = [double]$v
    if ($d -eq 0) { return '0' }
    $s = $d.ToString("G$sig", $inv)
    $a = [math]::Abs($d)
    if ($a -ge 1e-6 -and $a -lt 1e21) { return [decimal]::Parse($s, 'Float', $inv).ToString($long, $inv) }
    $s -replace 'E\+?(-?)0*', 'e$1'
}

# ---------- 单位 ----------
# 名称和别名=换成基本单位的倍数，「a/b」是分数；「中文~英文」是显示用的名称，? 开头的别名只在另一边也是这一类时才算
$units = @{
    len   = 'km,公里,千米,kilometer,kilometre=1000;m,米,公尺,meter,metre=1;dm,分米=0.1;cm,厘米,公分,centimeter,centimetre=0.01;mm,毫米,millimeter,millimetre=0.001;μm,um,微米,micron=0.000001;nm,纳米,nanometer=0.000000001;mi,英里,mile=1609.344;yd,码,yard=0.9144;ft,英尺,foot,feet=0.3048;in,英寸,inch,inches=0.0254;nmi,海里,nauticalmile=1852;里~li,里,华里=500;丈~zhang,丈=10/3;尺~chi,尺,市尺=1/3;寸~cun,寸=1/30;ly,光年,lightyear=9460730472580800'
    mass  = 't,吨,公吨,ton,tonne=1000000;kg,公斤,千克,kilo,kilogram=1000;g,克,gram=1;mg,毫克,milligram=0.001;斤~jin,斤,市斤=500;两~liang,两=50;钱~qian,钱=5;lb,磅,pound=453.59237;oz,盎司,ounce=28.349523125;st,英石,stone=6350.29318;ct,克拉,carat=0.2'
    temp  = '°C,c,℃,摄氏度,摄氏,度,celsius=1;°F,f,华氏度,华氏,fahrenheit=1;K,开尔文,开,kelvin=1'
    area  = 'km²,km2,平方公里,平方千米,sqkm=1000000;m²,m2,平方米,平米,平方,sqm=1;dm²,dm2,平方分米=0.01;cm²,cm2,平方厘米,sqcm=0.0001;mm²,mm2,平方毫米=0.000001;ha,公顷,hectare=10000;亩~mu,亩,市亩=2000/3;ac,英亩,acre=4046.8564224;mi²,mi2,平方英里,sqmi=2589988.110336;yd²,yd2,平方码,sqyd=0.83612736;ft²,ft2,平方英尺,sqft=0.09290304;in²,in2,平方英寸,sqin=0.00064516;坪~ping,坪=400/121'
    vol   = 'm³,m3,立方米,方=1000;L,升,公升,liter,litre=1;dL,分升=0.1;mL,毫升,cc,cm3,立方厘米,milliliter,millilitre=0.001;gal,加仑,美制加仑,gallon,usgal=3.785411784;gal (UK),英制加仑,ukgal,ukgallon=4.54609;qt,夸脱,quart=0.946352946;pt,品脱,pint=0.473176473;cup,杯=0.2365882365;fl oz,floz,液量盎司,液盎司,fluidounce,?oz,?盎司=0.0295735295625;tbsp,汤匙,tablespoon=0.01478676478125;tsp,茶匙,teaspoon=0.00492892159375;ft³,ft3,立方英尺,cuft=28.316846592;in³,in3,立方英寸,cuin=0.016387064'
    speed = 'km/h,kmh,kph,公里/小时,千米/小时,公里每小时,千米每小时,公里/时,千米/时,时速=5/18;m/s,mps,米/秒,米每秒=1;mph,mi/h,英里/小时,英里每小时,英里/时=0.44704;kn,节,knot,kt=463/900;ft/s,fps,英尺/秒,英尺每秒=0.3048'
    data  = 'bit,比特,位=1/8;Kbit,千比特=125;Mbit,兆比特=125000;Gbit,吉比特=125000000;B,byte,字节=1;KB,千字节,?k=K1;MB,兆字节,兆,?m=K2;GB,吉字节,?g=K3;TB,太字节,?t=K4;PB=K5;KiB=1024;MiB=1048576;GiB=1073741824;TiB=1099511627776'
    rate  = 'bps,bit/s,b/s=1/8;Kbps,kbit/s=125;Mbps,mbit/s=125000;Gbps,gbit/s=125000000;KB/s,kbyte/s=K1;MB/s,mbyte/s=K2;GB/s,gbyte/s=K3'
}
$usual = @{ len = 'km,m,cm,mi,ft,in'; mass = 'kg,斤,g,lb,oz'; temp = '°c,°f,k'; area = 'm²,亩,ha,ft²,ac,km²'; vol = 'l,ml,gal,cup,floz'; speed = 'km/h,m/s,mph,kn'; data = 'gb,mb,kb,b,tb'; rate = 'mb/s,mbps,kb/s,gbps' }
$kinds = if ($zh) { @{ len = '长度'; mass = '重量'; temp = '温度'; area = '面积'; vol = '体积'; speed = '速度'; data = '数据'; rate = '网速' } } else { @{ len = 'Length'; mass = 'Weight'; temp = 'Temperature'; area = 'Area'; vol = 'Volume'; speed = 'Speed'; data = 'Data'; rate = 'Data rate' } }

$book = $null
function Key([string]$s) { $s.ToLowerInvariant() -replace '[\s^.]' }
function Look([string]$s) {
    if (!$script:book) {
        $script:book = [Collections.Generic.Dictionary[string,Collections.ArrayList]]::new()
        foreach ($kind in $units.Keys) {
            foreach ($u in $units[$kind].Split(';')) {
                $names, $rate = $u.Split('=')
                $names = $names.Split(',')
                $show = $names[0].Split('~')
                $names[0] = $show[-1]
                foreach ($n in $names) {
                    $k = (Key $n).TrimStart('?')
                    if (!$script:book.ContainsKey($k)) { $script:book[$k] = [Collections.ArrayList]::new() }
                    [void]$script:book[$k].Add(@{ kind = $kind; name = $(if ($zh) { $show[0] } else { $show[-1] }); rate = $rate; weak = $n[0] -eq '?'; bit = $false })
                }
            }
        }
    }
    $k = Key $s
    if ($k.Length -gt 2 -and !$script:book.ContainsKey($k)) { $k = $k -replace 's$' }
    if (!$k -or !$script:book.ContainsKey($k)) { return }
    $script:book[$k]
    # 小写 b 的 Mb、Gb 严格来说是比特
    if ($s -cmatch '^\s*[KkMGT]b(/s)?\s*$') {
        $x = $script:book[($k[0] + 'bit' + $matches[1])]
        if ($x) { $y = $x[0].Clone(); $y.bit = $true; $y }
    }
}
# 倍数 → 分子、分母；KB、MB、GB 按 $base 的几次方
function Rate([string]$r, [decimal]$base) {
    if ($r[0] -eq 'K') { return (Pow $base ([decimal][int]$r.Substring(1))), ([decimal]1) }
    $n, $m = $r.Split('/')
    [decimal]::Parse($n, $inv)
    if ($m) { [decimal]::Parse($m, $inv) } else { [decimal]1 }
}
function Convert-Unit($v, $a, $b, [decimal]$base) {
    if ($a.kind -eq 'temp') {
        $z = [decimal]273.15; $q = [decimal]1.8; $w = [decimal]32
        $c = switch ($a.name) { '°C' { $v } '°F' { Op '/' (Op '-' $v $w) $q } 'K' { Op '-' $v $z } }
        if ($c -lt - $z) { throw 'cold' }
        switch ($b.name) { '°C' { $c } '°F' { Op '+' (Op '*' $c $q) $w } 'K' { Op '+' $c $z } }
        return
    }
    $an, $am = Rate $a.rate $base
    $bn, $bm = Rate $b.rate $base
    Op '/' (Op '*' $v (Op '*' $an $bm)) (Op '*' $am $bn)
}
$link = '^\s*(?:->|→|=>|=|to(?![a-z])|in(?![a-z])|as(?![a-z])|是多少|等于多少|等于|多少|转换成|转换为|换算成|换算为|转成|转为|换成|转|换|到|成)\s*'
function Units([string]$s) {
    if ($s -notmatch '^([-+.\d(](?:[-+*/^(),.\d\s]|(?<=\d)e(?=[-+]?\d))*?)\s*(?!e[-+]?\d)([^-+*/^(),.\d\s%=].*)$') { return }
    $num = $matches[1]; $rest = $matches[2] -replace '\s*(是多少|等于多少|多少|=)\s*$'
    $from = @(Look $rest); $to = @(); $gap = $rest
    if (!$from) {
        for ($i = $rest.Length - 1; $i -gt 0 -and !$to; $i--) {
            if ($rest.Substring($i - 1, 2) -match '^[a-z]{2}$') { continue }
            $from = @(Look $rest.Substring(0, $i))
            if (!$from) { continue }
            $gap = $rest.Substring($i)
            $to = @(Look $gap)
            if (!$to) { $to = @(Look ($gap -replace $link)) }
        }
        if (!$to) { return }
    }
    $v = Calc $num
    foreach ($a in $from) {
        $list = $to
        if (!$to) {
            if ($a.weak) { continue }
            $list = foreach ($n in $usual[$a.kind].Split(',')) { @(Look $n) | Where-Object { $_.kind -eq $a.kind -and $_.name -ne $a.name -and !$_.bit } }
        }
        $n = 0
        foreach ($b in $list) {
            if ($a.kind -ne $b.kind -or ($a.weak -and $b.weak)) { continue }
            $two = ($a.rate + $b.rate) -match 'K'
            foreach ($base in $(if ($two) { 1024, 1000 } else { 1 })) {
                $r = Convert-Unit $v $a $b $base
                # 没写换成什么时，只列几个大小合适的
                if (!$to -and ($n -ge 4 -or ($a.kind -ne 'temp' -and $r -ne 0 -and ([math]::Abs($r) -lt 0.01 -or [math]::Abs($r) -gt 2e6)))) { continue }
                $n++
                $note = $kinds[$a.kind]
                if ($two) { $note = if ($base -eq 1024) { L '按 1024，同 Windows' '1024-based, as Windows' } else { L '按 1000，硬盘标称' '1000-based, as on drives' } }
                if ($a.bit -or $b.bit) { $note = (L 'b 当作比特' 'b as bits') + $(if ($two) { " · $base" }) }
                Add $note "$(Num $r 10) $($b.name)"
            }
        }
    }
}

# ---------- 时间 ----------
$days = if ($zh) { '周日', '周一', '周二', '周三', '周四', '周五', '周六' } else { 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat' }
function Add-Local([DateTimeOffset]$t) {
    $x = $t.ToLocalTime()
    Add "$(L '本地时间' 'Local time') · $($days[[int]$x.DayOfWeek])" $x.ToString($(if ($t.Millisecond) { 'yyyy-MM-dd HH:mm:ss.fff' } else { 'yyyy-MM-dd HH:mm:ss' }), $inv)
}
function Add-Stamp([DateTimeOffset]$t) {
    Add (L '时间戳 · 秒' 'Timestamp · s') $t.ToUnixTimeSeconds().ToString($inv)
    Add (L '时间戳 · 毫秒' 'Timestamp · ms') $t.ToUnixTimeMilliseconds().ToString($inv)
}
function Times([string]$s) {
    if ($s -in 'now', 'now()', 'today', '现在', '当前时间', '时间戳', 'timestamp') {
        $t = [DateTimeOffset]::Now
        if ($s -eq 'today') { $t = [DateTimeOffset]::new($t.Date) }
        Add-Stamp $t
        Add-Local $t.AddMilliseconds(-$t.Millisecond)
        return
    }
    if ($s -match '^\d{10}$|^\d{13}$') {
        $t = if ($s.Length -eq 10) { [DateTimeOffset]::FromUnixTimeSeconds([long]$s) } else { [DateTimeOffset]::FromUnixTimeMilliseconds([long]$s) }
        Add-Local $t
        Add 'UTC' $t.ToString('yyyy-MM-dd HH:mm:ss', $inv)
        return
    }
    $clock = '(\d{1,2})[:时](\d{1,2})(?:[:分](?:(\d{1,2})(?:\.(\d{1,3})\d*)?秒?)?)?'
    $zone = '\s*(z|utc|gmt|[-+]\d{2}:?\d{2})?'
    if ($s -match "^(\d{4})([-/.年])(\d{1,2})[-/.月](\d{1,2})日?(?:[\sT]*$clock$zone)?$") { $y, $mo, $d, $h, $mi, $sec, $ms, $z = $matches[1], $matches[3], $matches[4], $matches[5], $matches[6], $matches[7], $matches[8], $matches[9] }
    elseif ($s -match '^((?:19|20)\d\d)(\d\d)(\d\d)$') { $y, $mo, $d, $h, $mi, $sec, $ms, $z = $matches[1], $matches[2], $matches[3], 0, 0, 0, 0, '' }
    elseif ($s -match "^$clock$") { $now = [datetime]::Now; $y, $mo, $d, $h, $mi, $sec, $ms, $z = $now.Year, $now.Month, $now.Day, $matches[1], $matches[2], $matches[3], $matches[4], '' }
    else { return }
    try {
        $x = [datetime]::new([int]$y, [int]$mo, [int]$d, [int]$h, [int]$mi, [int]$sec).AddMilliseconds([int]"$ms".PadRight(3, '0'))
        if (!$z) { $t = [DateTimeOffset]::new($x) }
        else {
            $o = [timespan]::Zero
            if ($z -match '^([-+])(\d\d):?(\d\d)$') { $o = [timespan]::FromMinutes(([int]$matches[2] * 60 + [int]$matches[3]) * $(if ($matches[1] -eq '-') { -1 } else { 1 })) }
            $t = [DateTimeOffset]::new($x, $o)
        }
        Add-Stamp $t
        if ($z) { Add-Local $t }
    } catch { }
}

# ---------- 进制 ----------
$radix = @{ hex = 16; bin = 2; oct = 8; dec = 10; 十六进制 = 16; 二进制 = 2; 八进制 = 8; 十进制 = 10; '16进制' = 16; '2进制' = 2; '8进制' = 8; '10进制' = 10 }
function Base-Name([int]$b) { L "$(@{ 16 = '十六'; 2 = '二'; 8 = '八'; 10 = '十' }[$b])进制" @{ 16 = 'Hex'; 2 = 'Binary'; 8 = 'Octal'; 10 = 'Decimal' }[$b] }
function To-Base([uint64]$u, [int]$b, [string]$sign) {
    if ($b -eq 10) { return $sign + $u.ToString($inv) }
    if ($b -eq 16) { return $sign + '0x' + $u.ToString('X') }
    $sign + $(if ($b -eq 2) { '0b' } else { '0o' }) + [Convert]::ToString([BitConverter]::ToInt64([BitConverter]::GetBytes($u), 0), $b)
}
function Add-Base([uint64]$u, [string]$sign, $bases, [string]$note = '') {
    foreach ($b in $bases) {
        $x = To-Base $u $b $sign
        Add ((Base-Name $b) + $note) $(if ($x.Length -gt 38) { $x.Substring(0, 18) + '…' + $x.Substring($x.Length - 16) } else { $x }) $x
    }
}
function Bases([string]$s) {
    if ($s -notmatch '^([-+]?)(0x[0-9a-f]+|0b[01]+|0o[0-7]+|[0-9a-f]+?)(?:\s*(to|in|转换成|转换为|转成|转为|转|到|->|→|=)?\s*(hex|bin|oct|dec|(?:十六|16|二|2|八|8|十|10)进制))?$') { return }
    $sign = $matches[1].Replace('+', ''); $n = $matches[2]; $by = $matches[3]; $want = if ($matches[4]) { $radix[$matches[4]] } else { 0 }
    $all = 10, 16, 2, 8
    if ($n -match '^0([xbo])(.+)') {
        $b = @{ x = 16; b = 2; o = 8 }[$matches[1]]; $body = $matches[2]
        try { $u = [Convert]::ToUInt64($body, $b) } catch { throw 'big' }
        Add-Base $u $sign $(if ($want) { $want } else { $all | Where-Object { $_ -ne $b } })
        # 最高位是 1 的 32 位、64 位数，也可能是负数
        if (!$sign -and $b -eq 16 -and $body -match '^[89a-f]([0-9a-f]{7}|[0-9a-f]{15})$') {
            $i = if ($body.Length -eq 8) { [Convert]::ToInt32($body, 16) } else { [Convert]::ToInt64($body, 16) }
            Add (L "有符号 $($body.Length * 4) 位" "Signed $($body.Length * 4)-bit") $i.ToString($inv)
        }
        return
    }
    $u = [uint64]0
    $plain = $n -match '^\d+$'
    if ($plain -and [uint64]::TryParse($n, 'None', $inv, [ref]$u)) {
        if ($want -and $want -ne 10) { Add-Base $u $sign $want } elseif (!$want -and ($n.Length -lt 14)) { Add-Base $u $sign 16, 2, 8 }
    }
    if (!$want) { return }
    # 「ff hex」「1010 二进制」：也可能是说这个数本来就是这种进制
    foreach ($b in $(if ($want -eq 10) { 16, 2 } elseif (!$by) { $want })) {
        if ($n -notmatch @{ 16 = '^[0-9a-f]{1,16}$'; 2 = '^[01]{1,64}$'; 8 = '^[0-7]{1,21}$' }[$b]) { continue }
        Add-Base ([Convert]::ToUInt64($n, $b)) $sign 10 (L " · 原数当作$(Base-Name $b)" " · read as $((Base-Name $b).ToLower())")
    }
    if ($want -eq 10 -and $plain -and !$by) { Add-Base $u $sign 16, 2, 8 }
}

# ---------- 识别 ----------
$found = [Collections.ArrayList]::new()
$why = ''
function Add([string]$note, [string]$show, [string]$copy = $show) {
    foreach ($f in $found) { if ($f[1] -ceq $show) { return } }
    if ($found.Count -lt 8) { [void]$found.Add(@($note, $show, $copy)) }
}
function Solve([string]$q) {
    # 全角换成半角，平方立方的上标换成 ^
    $s = $q -replace '²', '^2' -replace '³', '^3' -replace '×', '*' -replace '÷', '/' -replace '[−–—]', '-' -replace '、', ','
    try { $s = $s.Normalize('FormKC') } catch { $script:why = 'syntax'; return }
    $s = ($s -replace '[?=\s]+$' -replace '√', 'sqrt ' -replace 'π', 'pi' -replace '。', '.').Trim()
    if (!$s) { return }
    foreach ($f in 'Times', 'Bases', 'Units') { try { & $f $s } catch { if (!$script:why) { $script:why = "$($_.Exception.Message)" } } }
    if ($s -match '^[-+]?(\d+|0[xbo][0-9a-f]+)$' -and $found.Count) { return }
    try {
        $s = $s.ToLowerInvariant()
        $v = Calc $s
        $trig = $script:trig; $pct = $script:pct
        $name = L '算式' 'Math'
        Add $(if ($trig) { "$name · $(L '弧度' 'radians')" } elseif ($pct) { "$name · $(L '按前数的百分比' '% of the first number')" } else { $name }) (Num $v)
        if ($trig) { Add "$name · $(L '角度' 'degrees')" (Num (Calc $s $true)) }
        if ($pct) { Add "$name · $(L '% 当作除以 100' '% as divided by 100')" (Num (Calc $s $false $false)) }
    } catch {
        $e = "$($_.Exception.Message)"
        if (!$script:why -or $e -ne 'syntax') { $script:why = $e }
    }
}

# ---------- 记录与动作 ----------
# 每行一条，制表符分隔：Q 上次输入；R 说明 结果 复制的内容；H 输入 结果 复制的内容
$file = [IO.Path]::Combine("$env:DESKGLAZE_DATA", 'calc.txt')
$last = ''; $log = [Collections.ArrayList]::new(); $old = [Collections.ArrayList]::new()
try {
    if ([IO.File]::Exists($file) -and [IO.FileInfo]::new($file).Length -lt 65536) {
        foreach ($l in [IO.File]::ReadAllLines($file)) {
            $c = $l.Split("`t")
            if ($c[0] -ceq 'Q' -and $c.Count -eq 2) { $last = $c[1] }
            elseif ($c[0] -ceq 'R' -and $c.Count -eq 4 -and $old.Count -lt 8) { [void]$old.Add($c[1..3]) }
            elseif ($c[0] -ceq 'H' -and $c.Count -eq 4 -and $log.Count -lt 6) { [void]$log.Add($c[1..3]) }
        }
    }
} catch { }
$try = '(12.5+7)*4', '10 km to mi', '1.5 GB MB', 'now', '255 hex'
$act, $arg = "$env:DESKGLAZE_ACTION" -split ':', 2
$q = ''; $copied = $null; $save = $false; $fail = $false
switch ($act) {
    'calc' { $q = "$env:DESKGLAZE_TEXT".Replace("`t", ' ').Trim() }
    'try' { $i = 0; if ([int]::TryParse($arg, [ref]$i) -and $i -ge 0 -and $i -lt $try.Count) { $q = $try[$i] } }
    'clear' { $last = ''; $old.Clear(); $log.Clear(); $save = $true }
    'copy' { if ($arg) { try { Set-Clipboard -Value $arg -ErrorAction Stop; $copied = $arg } catch { $fail = $true } } }
}
if ($q) {
    if ($q.Length -gt 200) { $q = $q.Substring(0, 200) }
    Solve $q
    if ($found.Count) {
        $last = $q; $old = $found; $save = $true
        for ($i = $log.Count - 1; $i -ge 0; $i--) { if ($log[$i][0] -ceq $q) { $log.RemoveAt($i) } }
        $log.Insert(0, @($q, $found[0][1], $found[0][2]))
        if ($log.Count -gt 6) { $log.RemoveRange(6, $log.Count - 6) }
    }
}
if ($save) {
    try {
        $text = @("Q`t$last") + @($old | ForEach-Object { "R`t" + ($_ -join "`t") }) + @($log | ForEach-Object { "H`t" + ($_ -join "`t") })
        [IO.File]::WriteAllLines("$file.tmp", [string[]]$text)
        if ([IO.File]::Exists($file)) { [IO.File]::Replace("$file.tmp", $file, [NullString]::Value) } else { [IO.File]::Move("$file.tmp", $file) }
    } catch { }
}

# ---------- 面板 ----------
function Q([string]$s) { $s -replace '["|\r\n]' }
L '计算' 'Calc'
'==='
$tip = if ($copied) { L '已复制' 'Copied' } elseif ($fail) { L '剪贴板被占用，再点一次' 'Clipboard busy, click again' } else { L '点结果即可复制' 'Click a result to copy' }
"title $(L '万能输入框' 'Quick calc') | right=`"$tip`""
"input $(L '算式、单位、时间戳、进制，按回车' 'Math, units, timestamp or base') | act=calc"
'gap'
$bad = $q -and !$found.Count
if ($bad) {
    "text $q | bold"
    "text $(switch ($why) {
        'zero' { L '除数不能是 0' 'Cannot divide by zero' }
        'big' { L '数太大了，算不出来' 'The number is too large' }
        'nan' { L '这个算式没有实数结果' 'There is no real-number result' }
        'deep' { L '括号或正负号套得太深了' 'Nested too deeply' }
        'paren' { L '括号没有配对' 'The parentheses do not match' }
        'cold' { L '低于绝对零度了' 'That is below absolute zero' }
        default { L '没看懂，试试下面的写法' 'Not recognized, try one of these' }
    }) | color=#FF9F0A"
} elseif ($old.Count) {
    "text $last | dim"
    $mark = $copied
    for ($i = 0; $i -lt $old.Count; $i++) {
        $note, $show, $copy = $old[$i]
        $hit = $mark -and $mark -ceq $copy
        if ($hit) { $mark = $null; $note = L '已复制' 'Copied' }
        if ($i -eq 0 -and $show.Length -le 12) { "big $show | sub=`"$(Q $note)`" act=`"copy:$(Q $copy)`"" }
        else { "row $show | right=`"$(Q $note)`" act=`"copy:$(Q $copy)`"$(if ($i -eq 0) { ' bold' })" }
    }
}
if ($bad -or !$old.Count) {
    if ($bad) { 'gap' }
    $what = if ($zh) { '算式', '单位换算', '数据大小', '时间戳', '进制' } else { 'Math', 'Units', 'Data size', 'Timestamp', 'Number base' }
    for ($i = 0; $i -lt $try.Count; $i++) { "row $($what[$i]) | right=`"$($try[$i])`" act=try:$i" }
}
if ($log.Count) {
    "title $(L '最近' 'Recent') | right=`"$(L '清空' 'Clear')`" act=clear"
    foreach ($h in $log) { "row $($h[0]) | dim right=`"$(if ($copied -and $copied -ceq $h[2] -and $mark) { L '已复制' 'Copied' } else { Q $h[1] })`" act=`"copy:$(Q $h[2])`"" }
}
