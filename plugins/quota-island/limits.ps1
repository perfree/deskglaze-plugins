# Pure adapters. Only allow-listed quota data can cross into DeskGlaze.
function Get-Epoch {
    [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
}
function Convert-Reset($time) {
    if ($null -eq $time) { return $null }
    if ($time -is [DateTime]) { return ([DateTimeOffset]$time).ToUnixTimeSeconds() }
    if ("$time" -match '^\d{9,11}$') { return [long]$time }
    if ("$time" -match '^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$') {
        try { return [DateTimeOffset]::Parse($time, [Globalization.CultureInfo]::InvariantCulture).ToUnixTimeSeconds() } catch {}
    }
    return $null
}
function Test-Number($n) {
    ($n -is [int] -or $n -is [long] -or $n -is [double] -or $n -is [decimal]) -and ![double]::IsNaN($n) -and ![double]::IsInfinity($n)
}
function New-Limit($value, $reset, $kind) {
    $at = Convert-Reset $reset
    if ($null -ne $reset -and $null -eq $at) { return }
    if (!(Test-Number $value) -or $value -lt 0) { return }
    if ($kind -eq 'count') {
        if ($value -gt 999999999 -or $value -ne [math]::Floor($value)) { return }
        return @{count=$value; reset=$at}
    }
    if ($kind -eq 'used' -and $value -le 100) { $pct = 100.0 - $value }
    elseif ($kind -eq 'fraction' -and $value -le 1) { $pct = 100.0 * $value }
    else { return }
    @{pct=[math]::Round([double]$pct, 6); reset=$at}
}
function Convert-Claude($rates) {
    $limits = @{}
    foreach ($name in 'five_hour','seven_day') {
        $w = $rates.$name
        if ($null -eq $w) { continue }
        $key = if ($name -eq 'five_hour') { 'h' } else { 'w' }
        $v = New-Limit $w.used_percentage $w.resets_at 'used'
        if ($v) { $limits[$key] = $v }
    }
    if ($limits.Count) { $limits }
}
function Convert-Codex($result) {
    # The codex bucket has priority. Never substitute a different model or code-review pool.
    $pool = $result.rateLimitsByLimitId.codex
    if (!$pool) { $pool = $result.rateLimits }
    if (!$pool -or ($pool.limitId -and $pool.limitId -ne 'codex')) { return }
    $limits = @{}
    foreach ($w in @($pool.primary,$pool.secondary)) {
        if (!$w) { continue }
        if ($w.windowDurationMins -eq 300) { $key='h' }
        elseif ($w.windowDurationMins -eq 10080) { $key='w' }
        else { continue }
        $v = New-Limit $w.usedPercent $w.resetsAt 'used'
        if ($v) {
            if ($limits.ContainsKey($key)) { return }
            $limits[$key] = $v
        }
    }
    if ($limits.Count) { $limits }
}
function Convert-Gemini($report) {
    if ($report.command -and $report.command.name -ne 'usage') { return }
    $groups = if ($report.command) { $report.command.data.groups } else { $report.groups }
    $found = @()
    foreach ($g in $groups) {
        if ($g.disabled -or $g.name -match '(?i)claude|gpt') { continue }
        # Only the shared Gemini family. Never silently choose a specific-model allowance.
        $common = $g.name -match '^(?i:gemini(?: models?| 模型)?)$'
        if (!$common -and !($g.buckets | Where-Object { $_.id -match '^gemini-(weekly|5h)$' })) { continue }
        $limits = @{}
        foreach ($b in $g.buckets) {
            if ($b.disabled -or $b.id -match '^(3p|claude|gpt)-') { continue }
            $key = switch -Regex ($b.window) {
                '^(5h|five[_ -]?hour|5[_ -]?hour)$' { 'h' }
                '^(weekly|7d|seven[_ -]?day)$' { 'w' }
            }
            if (!$key) { continue }
            $fraction = $b.remaining_fraction
            if ($null -eq $fraction) { $fraction = $b.remainingFraction }
            if ($null -eq $fraction) { $fraction = $b.remaining.remainingFraction }
            $count = $b.remaining_amount
            if ($null -eq $count) { $count = $b.remainingAmount }
            $reset = $b.reset_time
            if ($null -eq $reset) { $reset = $b.resetTime }
            if ($null -ne $fraction) { $v = New-Limit $fraction $reset 'fraction' }
            else { $v = New-Limit $count $reset 'count' }
            if ($v) {
                if ($limits.ContainsKey($key)) { return }
                $limits[$key] = $v
            }
        }
        if ($limits.Count) { $found += $limits }
    }
    if ($found.Count -eq 1) { $found[0] }
}
function Get-FailureKind([string]$message) {
    if ($message -match 'api[ _-]?key|not supported|unavailable for') { return 'unsupported' }
    if ($message -match 'not logged|not signed|sign.?in|login|log.?in|unauthori[zs]ed|unauthenticated|authenticat|401|credentials') { return 'login' }
    if ($message -match '429|too many requests') { return 'limited' }
    if ($message -match 'timeout|timed out') { return 'timeout' }
    return 'error'
}
