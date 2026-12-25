[Console]::OutputEncoding = [Text.Encoding]::UTF8
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
# 每行一条：第一个字符 0 未完成、1 已完成，后面是内容
$file = Join-Path $env:DESKGLAZE_DATA 'todo.txt'
$list = New-Object Collections.ArrayList
if (Test-Path $file) { foreach ($l in [IO.File]::ReadAllLines($file)) { if ($l.Length -gt 1) { [void]$list.Add($l) } } }

$act, $n = $env:DESKGLAZE_ACTION -split ':', 2
switch ($act) {
    'add' { $t = "$env:DESKGLAZE_TEXT".Trim(); if ($t -and $list.Count -lt 100) { $list.Insert(0, '0' + $t) } }
    'flip' { $i = [int]$n; if ($i -lt $list.Count) { $list[$i] = $(if ($list[$i][0] -eq '0') { '1' } else { '0' }) + $list[$i].Substring(1) } }
    'clear' { $list = [Collections.ArrayList]@($list | Where-Object { $_[0] -eq '0' }) }
}
if ($act) { [IO.File]::WriteAllLines($file, [string[]]@($list)) }

$left = @($list | Where-Object { $_[0] -eq '0' }).Count
$done = $list.Count - $left
if (!$zh) { if ($left) { "$left to do" } else { 'To-do' } } elseif ($left) { "$left 项待办" } else { '待办' }
'==='
"title $(if ($zh) { '待办清单' } else { 'To-do list' }) | right=`"$(if ($list.Count) { "$(if ($zh) { '已完成' } else { 'Done' }) $done / $($list.Count)" })`""
if ($zh) { 'input 写点什么，按回车添加 | act=add' } else { 'input Type something and press Enter | act=add' }
'gap'
if (!$list.Count) { if ($zh) { 'text 还没有待办，先记一条吧 | dim' } else { 'text Nothing here yet, add your first item | dim' } }
# 未完成的排在前面；内容放在竖线前，不会被当成选项
foreach ($want in '0', '1') {
    for ($i = 0; $i -lt $list.Count; $i++) {
        if ($list[$i][0] -ne $want) { continue }
        "row $($list[$i].Substring(1)) | check=$want act=flip:$i$(if ($want -eq '1') { ' dim' })"
    }
}
if ($done) { 'gap'; "button $(if ($zh) { '清除已完成' } else { 'Clear completed' }) | icon=E74D act=clear" }
