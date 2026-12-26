param([Parameter(Mandatory=$true)][ValidateSet('codex','gemini','claude')][string]$Provider)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
. (Join-Path $PSScriptRoot 'limits.ps1')

# Stdio only. The host also places each command and its descendants in a
# separate, time-limited Windows job. No shell, login, prompt, or HTTP fallback.
function Start-Reader([string]$exe, [string]$arguments) {
    $si = New-Object System.Diagnostics.ProcessStartInfo
    $si.FileName = $exe
    $si.Arguments = $arguments
    $si.WorkingDirectory = $PSScriptRoot
    $si.UseShellExecute = $false
    $si.CreateNoWindow = $true
    $si.RedirectStandardError = $si.RedirectStandardOutput = $si.RedirectStandardInput = $true
    $si.StandardOutputEncoding = [Text.Encoding]::UTF8
    $si.EnvironmentVariables['AGY_CLI_DISABLE_AUTO_UPDATE'] = 'true'
    $si.EnvironmentVariables['NO_BROWSER'] = '1'
    $si.EnvironmentVariables['BROWSER'] = 'none'
    $si.EnvironmentVariables['CI'] = '1'
    $si.EnvironmentVariables['NO_COLOR'] = '1'
    $p = [Diagnostics.Process]::Start($si)
    $script:errText = $p.StandardError.ReadToEndAsync()
    $p
}
function Stop-Reader($p) {
    if (!$p) { return }
    try {
        try { $p.StandardInput.Close() } catch {}
        if (!$p.WaitForExit(350)) { $p.Kill(); [void]$p.WaitForExit(500) }
    } catch {} finally { $p.Dispose() }
}
function Get-Program($name, $relative) {
    $fixed = Join-Path $env:LOCALAPPDATA $relative
    if (Test-Path -LiteralPath $fixed -PathType Leaf) { return $fixed }
    $cmd = Get-Command -Name $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd -and [IO.Path]::GetDirectoryName($cmd.Source) -ne $PSScriptRoot) { $cmd.Source }
}
function Read-Reply($p, $id, $clock) {
    for ($i=0; $i -lt 64; $i++) {
        $remaining = 12500 - $clock.ElapsedMilliseconds
        if ($remaining -le 0) { throw 'timeout' }
        $read = $p.StandardOutput.ReadLineAsync()
        if (!$read.Wait([int]$remaining)) { throw 'timeout' }
        $line = $read.Result
        if ($null -eq $line) {
            if ($script:errText.IsCompleted) { throw (Get-FailureKind $script:errText.Result) }
            throw 'error'
        }
        if ($line.Length -gt 524288) { throw 'format' }
        if (!$line.StartsWith('{')) { continue }
        try { $answer = ConvertFrom-Json -InputObject $line } catch { continue }
        if ($answer.id -ne $id -or $answer.method) { continue }
        if ($answer.error) { throw (Get-FailureKind $answer.error.message) }
        return $answer.result
    }
    throw 'format'
}
function Read-Codex {
    $exe = Get-Program 'codex.exe' 'Programs\OpenAI\Codex\bin\codex.exe'
    if (!$exe) { throw 'missing' }
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $p = Start-Reader $exe 'app-server --listen stdio://'
    try {
        $p.StandardInput.AutoFlush = $true
        $p.StandardInput.WriteLine('{"id":1,"method":"initialize","params":{"clientInfo":{"name":"quota_island","title":"Quota Island","version":"0.3.0"},"capabilities":{}}}')
        $null = Read-Reply $p 1 $clock
        $p.StandardInput.WriteLine('{"method":"initialized"}')
        $p.StandardInput.WriteLine('{"id":2,"method":"account/rateLimits/read"}')
        $result = Read-Reply $p 2 $clock
        Convert-Codex $result
    } finally { Stop-Reader $p }
}
function Read-AgyText($exe,$arguments,$budget) {
    $p = Start-Reader $exe $arguments
    try {
        $p.StandardInput.Close()
        $out = $p.StandardOutput.ReadToEndAsync()
        if (!$p.WaitForExit($budget) -or !$out.Wait(500)) { throw 'timeout' }
        if ($p.ExitCode -ne 0) {
            $reason = if ($script:errText.IsCompleted) { $script:errText.Result } else { '' }
            throw (Get-FailureKind ($reason + $out.Result))
        }
        if ($out.Result.Length -gt 1048576) { throw 'format' }
        $out.Result
    } finally { Stop-Reader $p }
}
function Read-Gemini {
    $exe = Get-Program 'agy.exe' 'agy\bin\agy.exe'
    if (!$exe) { throw 'missing' }
    # Older clients may interpret an unknown command as a model prompt.
    $ver = Read-AgyText $exe '--version' 3200
    if ($ver -notmatch '(?<!\d)(\d+\.\d+\.\d+)' -or [version]$Matches[1] -lt [version]'1.5.22') { throw 'upgrade' }
    $out = Read-AgyText $exe 'usage --json' 14000
    try { $r = ConvertFrom-Json -InputObject $out } catch { throw (Get-FailureKind $out) }
    if ($r.error -or $r.status -match 'fail|error') { throw (Get-FailureKind $out) }
    Convert-Gemini $r
}
function Read-Quota {
    if ($Provider -eq 'claude') {
        $path = Join-Path $env:APPDATA 'DeskGlaze\plugins-data\quota-island\claude.json'
        if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw 'setup' }
        $item = Get-Item -LiteralPath $path
        if ($item.Length -gt 2048 -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'format' }
        $snapshot = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($path))
        if ($snapshot.schema -ne 1 -or !(Test-Number $snapshot.at)) { throw 'format' }
        $limits = Convert-Claude $snapshot.rate_limits
        if (!$limits) { throw 'waiting' }
        $at = [long]$snapshot.at
    } else {
        $limits = if ($Provider -eq 'codex') { Read-Codex } else { Read-Gemini }
        if (!$limits) { throw 'unavailable' }
        $at = Get-Epoch
    }
    @{status='ok'; at=$at; limits=$limits}
}
try { $answer = Read-Quota } catch {
    $code = $_.Exception.Message
    if ($code -notin 'error','timeout','login','missing','unsupported','upgrade','limited','format','setup','waiting','unavailable') {
        $code = Get-FailureKind $code
    }
    $answer = @{status=$code}
}
ConvertTo-Json -InputObject $answer -Depth 5 -Compress
