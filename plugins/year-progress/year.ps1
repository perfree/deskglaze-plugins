$d = Get-Date
$all = if ([DateTime]::IsLeapYear($d.Year)) { 366 } else { 365 }
"$($d.Year) $([Math]::Floor($d.DayOfYear * 100 / $all))%"
