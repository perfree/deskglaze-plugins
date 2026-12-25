param([string]$model = '', [string]$url = '', [string]$secs = '20', [string]$size = '400')
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
function L($a, $b) { if ($zh) { $a } else { $b } }
$begin = [Diagnostics.Process]::GetCurrentProcess().StartTime
$wait = 20; if (![int]::TryParse($secs, [ref]$wait) -or $wait -lt 10 -or $wait -gt 50) { $wait = 20 }
$limit = 400; if (![int]::TryParse($size, [ref]$limit) -or $limit -lt 50 -or $limit -gt 2000) { $limit = 400 }
function Left { [int]($wait * 1000 - ([datetime]::Now - $begin).TotalMilliseconds) }

# ---------- 地址 ----------
$model = $model.Trim(); $url = $url.Trim().TrimEnd('/', '\')
if (!$url) { $url = 'http://localhost:11434' }
if ($url -notmatch '^[a-z]+://') { $url = 'http://' + $url }
$u = $null; $base = ''; $place = ''; $local = $false
if ([Uri]::TryCreate($url, 'Absolute', [ref]$u) -and $u.Scheme -in 'http', 'https' -and $u.Host) {
    $local = $u.IsLoopback -or $u.Host -eq '0.0.0.0'
    # 本机固定用回环地址，省去先试 IPv6 的等待
    $name = if ($local -and $u.HostNameType -ne 'IPv6') { '127.0.0.1' } else { $u.Host }
    $base = "$($u.Scheme)://${name}:$($u.Port)"
    $place = "$($u.Host):$($u.Port)"
}

# ---------- 与 Ollama 通信 ----------
[Net.ServicePointManager]::Expect100Continue = $false
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
function Cause($e) { $e = $e.Exception; while ($e.InnerException) { $e = $e.InnerException }; $e }
# 不走代理、不跟随跳转：内容只会发到设置的地址
function Send([string]$path, [string]$body, [int]$ms) {
    $q = [Net.WebRequest]::CreateHttp($base + $path)
    $q.Proxy = $null; $q.AllowAutoRedirect = $false; $q.KeepAlive = $false
    $q.Timeout = $q.ReadWriteTimeout = [math]::Max(200, $ms)
    if ($body) {
        $b = [Text.Encoding]::UTF8.GetBytes($body)
        $q.Method = 'POST'; $q.ContentType = 'application/json'; $q.ContentLength = $b.Length
        $s = $q.GetRequestStream(); $s.Write($b, 0, $b.Length); $s.Close()
    }
    $q
    $q.GetResponse()
}
function Read-All($res) {
    $r = [IO.StreamReader]::new($res.GetResponseStream(), [Text.Encoding]::UTF8)
    try { $r.ReadToEnd() } finally { $r.Dispose() }
}
# 查已安装的模型并选一个；不行时把原因放进 $script:why
$why = ''; $link = ''; $use = ''
function Find-Model {
    if (!$base) { $script:why = L '设置里的 Ollama 地址写得不对，应该像 http://localhost:11434' 'The Ollama address in the settings is not valid. It should look like http://localhost:11434'; return }
    if ($local) {
        # 先敲门：没有运行时一秒内就能知道
        $t = [Net.Sockets.TcpClient]::new($(if ($u.HostNameType -eq 'IPv6') { 'InterNetworkV6' } else { 'InterNetwork' }))
        $up = try { $t.ConnectAsync($name.Trim('[', ']'), $u.Port).Wait(1000) } catch { $false }
        $t.Close()
        if (!$up) {
            $has = @("$env:LOCALAPPDATA\Programs\Ollama") + "$env:PATH".Split(';') | Where-Object { $_ } | Where-Object { try { [IO.File]::Exists([IO.Path]::Combine($_.Trim('"'), 'ollama.exe')) } catch { $false } }
            if ($has) { $script:why = L "Ollama 没有在 $place 运行。请从开始菜单打开 Ollama，再点「重试」" "Ollama is not running at $place. Open it from the Start menu, then click Retry" }
            else {
                $script:why = L '没有找到 Ollama。它是在自己电脑上运行 AI 模型的软件，请先到 ollama.com 下载安装并打开，再点「重试」' 'Ollama was not found. It runs AI models on your own PC. Install it from ollama.com, open it, then click Retry'
                $script:link = 'https://ollama.com/download'
            }
            return
        }
    }
    try {
        $null, $res = Send '/api/tags' '' 3000
        $all = (Read-All $res) | ConvertFrom-Json
        if ($all -isnot [pscustomobject] -or !$all.PSObject.Properties['models']) { throw 'other' }
    } catch {
        $e = Cause $_
        $script:why = if ($e -is [Net.WebException] -and $e.Status -eq 'Timeout') { L "$place 没有响应，请稍后再试" "$place is not responding, try again later" }
        elseif ($e -is [Net.WebException] -and $e.Status -ne 'ProtocolError' -or $e -is [Net.Sockets.SocketException]) { L "连不上 $place，请检查地址，并确认那边的 Ollama 正在运行" "Cannot reach $place. Check the address and that Ollama is running there" }
        else { L "$place 上的服务不是 Ollama，请检查设置里的地址" "The service at $place is not Ollama. Check the address in the settings" }
        return
    }
    # 云端模型会把问题转发到 ollama.com，不用；向量模型不能对话
    $all = @($all.models | Where-Object { $_.name -is [string] })
    $far = { param($m) $m.remote_host -or $m.remote_model -or $m.name -match '[:-]cloud$' }
    $can = @($all | Where-Object { !(& $far $_) -and $_.name -notmatch 'embed|bge-|minilm' -and "$($_.details.family)" -notmatch 'bert' })
    if ($model) {
        $hit = @($all | Where-Object { $_.name -eq $model }) + @($all | Where-Object { $_.name -eq "${model}:latest" }) + @($all | Where-Object { $_.name.StartsWith("${model}:", 'OrdinalIgnoreCase') })
        if (!$hit) {
            $names = @($can | Select-Object -First 5 | ForEach-Object { $_.name }) -join (L '、' ', ')
            $script:why = if ($names) { L "没有安装模型「$model」。已安装：$names" "The model `"$model`" is not installed. Installed: $names" } else { L "没有安装模型「$model」，可以在终端运行 ollama pull $model 下载" "The model `"$model`" is not installed. Run ollama pull $model in a terminal to get it" }
        }
        elseif (& $far $hit[0]) { $script:why = L "「$($hit[0].name)」是云端模型，问题会被转发到 ollama.com。这里只用本机的模型，请在设置里换一个" "`"$($hit[0].name)`" is a cloud model that forwards questions to ollama.com. Only local models are used here, pick another in the settings" }
        else { $script:use = $hit[0].name }
        return
    }
    if ($can) { $script:use = $can[0].name; return }
    $script:why = L 'Ollama 正在运行，但还没有能对话的模型。到 ollama.com/library 挑一个，在终端运行 ollama pull 模型名，下载完再点「重试」' 'Ollama is running but has no chat model yet. Pick one at ollama.com/library, run ollama pull <name> in a terminal, then click Retry'
    $script:link = 'https://ollama.com/library'
}

$most = 8000
# 流式提问，把结果写进 $it；$more 为真时接着上次没写完的往下写
function Ask($it, [bool]$more) {
    $old = if ($more) { $it.a } else { '' }
    $msgs = @(@{ role = 'system'; content = (L '用提问的语言简短回答，用纯文本，不要用 Markdown 标记。' 'Answer briefly in the language of the question, in plain text without Markdown.') }, @{ role = 'user'; content = $it.q })
    if ($more) { $msgs += @{ role = 'assistant'; content = $old }, @{ role = 'user'; content = (L '从刚才中断的地方接着写完，不要重复已经写过的内容。' 'Continue exactly where you stopped. Do not repeat what you already wrote.') } }
    $body = @{ model = $use; messages = $msgs; stream = $true; think = $false; options = @{ num_predict = $limit } }
    $it.model = $use; $it.info = ''; $it.state = 'load'
    if (!$more) { $it.a = '' }
    $text = [Text.StringBuilder]::new(); $req = $null; $thought = $false
    try {
        try { $req, $res = Send '/api/chat' ($body | ConvertTo-Json -Depth 5 -Compress) (Left) }
        catch {
            # 个别模型不接受关闭思考，去掉这一项再试
            $e = Cause $_
            if ($e -isnot [Net.WebException] -or !$e.Response) { throw }
            $code = [int]$e.Response.StatusCode
            $msg = try { "$((Read-All $e.Response | ConvertFrom-Json).error)" } catch { '' }
            if ($code -ne 400 -or $msg -notmatch 'think') { $it.state = 'error'; $it.info = if ($msg) { $msg } else { "HTTP $code" }; return }
            $body.Remove('think')
            $req, $res = Send '/api/chat' ($body | ConvertTo-Json -Depth 5 -Compress) (Left)
        }
        $s = $res.GetResponseStream()
        $buf = [byte[]]::new(8192); $line = [IO.MemoryStream]::new(); $it.state = 'cut'
        :read while ($true) {
            $ms = Left
            if ($ms -lt 50) { $it.state = 'part'; break }
            $s.ReadTimeout = $ms
            $n = try { $s.Read($buf, 0, $buf.Length) } catch { if ((Left) -lt 200) { $it.state = 'part' }; break }
            $at = 0
            while ($at -lt $n -or $n -eq 0) {
                # 凑满一整行才解码，中文被切在两次读取之间也不会乱码
                $end = if ($n) { [Array]::IndexOf($buf, [byte]10, $at, $n - $at) } else { -1 }
                $line.Write($buf, $at, $(if ($end -lt 0) { $n } else { $end }) - $at)
                if ($end -lt 0 -and $n) { if ($line.Length -gt 1MB) { break read }; break }
                $at = $end + 1
                $j = try { [Text.Encoding]::UTF8.GetString($line.ToArray()) | ConvertFrom-Json } catch { $null }
                $line.SetLength(0)
                if ($j.error) { $it.state = 'error'; $it.info = "$($j.error)"; break read }
                if ($j.message.thinking) { $thought = $true }
                [void]$text.Append("$($j.message.content)")
                if ($j.done) { $it.state = if ($j.done_reason -eq 'length') { 'length' } else { 'ok' }; break read }
                if ($text.Length + $old.Length -ge $most) { $it.state = 'length'; break read }
                if (!$n) { break read }
            }
        }
    } catch {
        $e = Cause $_
        if ($it.state -eq 'load' -and !($e -is [Net.WebException] -and $e.Status -in 'Timeout', 'RequestCanceled')) { $it.state = 'cut' }
    } finally {
        # 断开后 Ollama 会停止生成，不留后台任务
        if ($req) { $req.Abort() }
        $new = $text.ToString()
        # 旧版 Ollama 会把思考过程混在回答里
        if ($new -match '^\s*<think>') { $thought = $true; $new = $new -replace '(?s)^\s*<think>.*?(</think>\s*|$)' }
        if (!$more) { $new = $new.TrimStart() }
        $it.a = $old + $new
        if ($it.a.Length -gt $most) { $it.a = $it.a.Substring(0, $most) }
        if (!$new.Trim() -and $it.state -notin 'error', 'load', 'cut') { $it.state = if ($thought) { 'think' } else { 'empty' } }
    }
}

# ---------- 文字 ----------
# 去掉常见的 Markdown 标记；代码块里的内容原样保留
function Plain([string]$t) {
    $code = $false
    $out = foreach ($l in $t -split '\r\n|\r|\n') {
        if ($l -match '^\s*(```|~~~)') { $code = !$code; continue }
        if ($code) { $l; continue }
        if ($l -match '^\s*([-*_])(\s*\1){2,}\s*$' -or $l -match '^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-+:?\s*)*\|?\s*$') { continue }
        if ($l -match '^\s*\|(.+)\|\s*$') { $l = ($matches[1].Split('|') | ForEach-Object { $_.Trim() }) -join '  ' }
        $l = $l -replace '^\s{0,3}#{1,6}\s+' -replace '^(\s*>)+\s?' -replace '^(\s*)[-*+]\s+', '$1• '
        # 反引号里的是代码，不处理其中的星号
        $p = $l.Split('`')
        for ($i = 0; $i -lt $p.Count; $i += 2) {
            $p[$i] = $p[$i] -replace '!?\[([^\]]+)\]\((https?://[^)\s]+)[^)]*\)', '$1（$2）' -replace '(?<![A-Za-z0-9*])\*\*(?=\S)(.+?)(?<=\S)\*\*(?!\*)', '$1' -replace '(?<![A-Za-z0-9*])\*(?=[^\s*])([^*]+?)(?<=\S)\*(?![A-Za-z0-9*])', '$1' -replace '(?<!\w)__(?=\S)(.+?)(?<=\S)__(?!\w)', '$1'
        }
        $p -join ''
    }
    ($out -join "`n").Trim("`n")
}
# 按行、再按标点拆成 280 字以内的段，不拆开表情符号
function Split-Text([string]$t) {
    foreach ($l in $t -split '\n') {
        $l = $l -replace '\s+$'
        while ($l.Length -gt 280) {
            $n = $l.LastIndexOfAny([char[]]'。！？；，!?; ', 279, 140) + 1
            if ($n -le 0) { $n = 280; if ([char]::IsHighSurrogate($l[279])) { $n = 279 } }
            $l.Substring(0, $n); $l = $l.Substring($n)
        }
        if ($l.Trim()) { $l }
    }
}
function Safe([string]$s) { $s -replace '["|\r\n]' }

# ---------- 记录 ----------
$file = [IO.Path]::Combine("$env:DESKGLAZE_DATA", 'history.json')
$log = [Collections.ArrayList]::new()
try {
    if ([IO.File]::Exists($file) -and [IO.FileInfo]::new($file).Length -lt 1MB) {
        foreach ($x in ([IO.File]::ReadAllText($file) | ConvertFrom-Json).items) {
            if ($log.Count -lt 6 -and $x.q -is [string] -and "$($x.id)" -match '^\d{1,20}$') { [void]$log.Add([pscustomobject]@{ id = "$($x.id)"; q = $x.q; a = "$($x.a)"; model = "$($x.model)"; state = "$($x.state)"; info = "$($x.info)"; time = "$($x.time)" }) }
        }
    }
} catch { }
function Save {
    try {
        [IO.File]::WriteAllText("$file.tmp", (ConvertTo-Json -InputObject @{ items = @($log) } -Depth 4 -Compress))
        if ([IO.File]::Exists($file)) { [IO.File]::Replace("$file.tmp", $file, [NullString]::Value) } else { [IO.File]::Move("$file.tmp", $file) }
    } catch { }
}

# ---------- 动作 ----------
$act, $id = "$env:DESKGLAZE_ACTION" -split ':', 2
$ask = "$env:DESKGLAZE_TEXT".Trim()
$now = $null; $tip = ''
foreach ($x in $log) { if ($x.id -eq $id) { $now = $x } }
if ($act -eq 'ask' -and $ask) {
    $now = [pscustomobject]@{ id = [datetime]::UtcNow.Ticks.ToString(); q = $ask; a = ''; model = ''; state = 'wait'; info = ''; time = [datetime]::Now.ToString('MM-dd HH:mm', [Globalization.CultureInfo]::InvariantCulture) }
    $log.Insert(0, $now)
    if ($log.Count -gt 6) { $log.RemoveRange(6, $log.Count - 6) }
    Save
}
if ($act -eq 'clear') { $log.Clear(); $now = $null; Save }
elseif ($act -eq 'copy') {
    if ($now -and $now.a) { try { Set-Clipboard -Value ((Plain $now.a) -replace '\n', "`r`n") -ErrorAction Stop; $tip = L '已复制' 'Copied' } catch { $tip = L '剪贴板被占用，再点一次' 'Clipboard busy, try again' } }
}
elseif ($act -ne 'view') {
    Find-Model
    if ($now -and $act -in 'ask', 'again', 'more') {
        if ($use) { Ask $now ($act -eq 'more' -and $now.a) } else { $now.state = 'down'; $now.info = $why }
        Save
    }
}
if (!$now -and $log.Count) { $now = $log[0] }

# ---------- 面板 ----------
L 'AI 快问' 'Ask AI'
'==='
$head = if ($tip) { $tip } elseif ($use) { $use } elseif ($now) { $now.model } else { '' }
"title $(L 'AI 快问' 'Ask AI') | right=`"$(Safe $head)`""
"input $(L "问一句话，按回车，最多等 $wait 秒" "Ask and press Enter, up to $wait s") | act=ask"
if ($base -and !$local) { "text $(L "问题会发送到 $place，不是本机" "Questions are sent to $place, not this PC") | color=#FF9F0A" }
$asked = $act -in 'ask', 'again', 'more' -and $now
if ($why -and !$asked) {
    'gap'
    "text $why | color=#FF9F0A"
    "button $(L '重试' 'Retry') | icon=E72C act=check"
    if ($link) { "button $(L '打开网页' 'Open website') | icon=E774 open=$link" }
}
if ($now) {
    'gap'
    "text $($now.q) | bold"
    $all = @(Split-Text (Plain $now.a))
    # 自己写上选项，回答里的竖线就不会被当成选项
    foreach ($t in $all | Select-Object -First 120) { "text $t | size=12.5" }
    if ($all.Count -gt 120) { "text $(L '后面还有，点「复制回答」可以得到全文' 'There is more. Use Copy to get the full text') | dim" }
    $note = switch ($now.state) {
        'ok' { '' }
        'part' { L "到 $wait 秒了，回答还没写完" "Stopped at $wait s, the answer is unfinished" }
        'length' { L '到长度上限了，回答可能没写完' 'Length limit reached, the answer may be unfinished' }
        'cut' { L '连接中断了，回答不完整' 'The connection was lost, the answer is incomplete' }
        'think' { L '模型还在思考，没来得及回答。可以重试、换个不思考的模型，或在设置里多等一会儿' 'The model was still thinking. Retry, use a model that does not think, or wait longer in the settings' }
        'load' { L "等了 $wait 秒模型还没开始回答，多半是正在载入内存。再试一次通常会快些，也可以在设置里多等一会儿，或换小一点的模型" "No answer after $wait s, the model is probably still loading. Retrying is usually faster. You can also wait longer in the settings or use a smaller model" }
        'empty' { L '模型没有给出内容' 'The model returned nothing' }
        'error' { (L 'Ollama 报错：' 'Ollama error: ') + $now.info }
        { $_ -eq 'down' -and $asked } { $why }
        default { L '上次没有等到回答' 'No answer was received last time' }
    }
    if ($note) { "text $($note -replace '[\r\n]+', ' ') | color=#FF9F0A" }
    if ($now.a) { "button $(L '复制回答' 'Copy') | icon=E8C8 act=copy:$($now.id)" }
    if ($now.a) { if ($now.state -ne 'ok' -and $now.a.Length -lt $most) { "button $(L '接着写' 'Continue') | icon=E768 act=more:$($now.id)" } }
    elseif ($now.state -ne 'ok') { "button $(L '重试' 'Retry') | icon=E72C act=again:$($now.id)" }
    if ($asked -and $link) { "button $(L '打开网页' 'Open website') | icon=E774 open=$link" }
    "button $(L '清空' 'Clear') | icon=E74D act=clear"
    if ($log.Count -gt 1) {
        "title $(L '最近' 'Recent')"
        foreach ($x in $log) { if ($x -ne $now) { "row $($x.q) | dim right=`"$(Safe $x.time)`" act=view:$($x.id)" } }
    }
} elseif (!$why) {
    'gap'
    "text $(L '回答由模型生成，每次提问互不相关。模型可能出错，重要的事请自己核实。' 'Each question stands alone. Models make mistakes, so check anything important.') | dim"
}
