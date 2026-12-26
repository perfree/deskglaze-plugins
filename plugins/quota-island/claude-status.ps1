# Optional Claude Code statusLine command. No credentials or transcript reads.
# With an existing status line, pipe a COPY of its JSON into this command -Quiet.
param([switch]$Quiet)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$tempFile = $null
try {
    . (Join-Path $PSScriptRoot 'limits.ps1')
    $raw = [Console]::In.ReadToEnd()
    if (!$raw -or $raw.Length -gt 1048576) { throw 'invalid status' }
    $inputRates = (ConvertFrom-Json -InputObject $raw).rate_limits
    $raw = $null
    $at = Get-Epoch
    $copy = @{}
    $parts = @()
    foreach ($name in 'five_hour','seven_day') {
        $w = $inputRates.$name
        if (!$w) { continue }
        $limit = New-Limit $w.used_percentage $w.resets_at 'used'
        if (!$limit -or ($limit.reset -and $limit.reset -le $at)) { continue }
        $copy[$name] = @{used_percentage=$w.used_percentage; resets_at=$limit.reset}
        $label = if ($name -eq 'five_hour') { '5h' } else { '7d' }
        $parts += "$label $([math]::Round($limit.pct,1))%"
    }
    $dir = Join-Path $env:APPDATA 'DeskGlaze\plugins-data\quota-island'
    $path = Join-Path $dir 'claude.json'
    [void][IO.Directory]::CreateDirectory($dir)
    if ((Get-Item -LiteralPath $dir).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'unsafe path' }
    $tempFile = Join-Path $dir ([IO.Path]::GetRandomFileName())
    $payload = ConvertTo-Json -InputObject @{schema=1; at=$at; rate_limits=$copy} -Depth 4 -Compress
    [IO.File]::WriteAllText($tempFile, $payload)
    if ([IO.File]::Exists($path)) { [IO.File]::Replace($tempFile,$path,[NullString]::Value) }
    else { [IO.File]::Move($tempFile,$path) }
    if (!$Quiet) {
        if ($parts.Count) { 'Claude  ' + ($parts -join '  ') + ' left' }
        else { 'Claude  --' }
    }
} catch {
    if (!$Quiet) { 'Claude  quota unavailable' }
} finally {
    if ($tempFile -and [IO.File]::Exists($tempFile)) { [IO.File]::Delete($tempFile) }
}
