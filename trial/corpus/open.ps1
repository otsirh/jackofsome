# What the Explorer of Windows makes of our archives: the same code answers here as behind "Extract all".
$out = $env:OUT; $sums = Get-Content "$out/sums.json" -Encoding utf8 | ConvertFrom-Json
$shell = New-Object -ComObject Shell.Application
foreach ($name in 'usual', 'large', 'many') {
  $zip = $shell.NameSpace((Resolve-Path "$out/$name.zip").Path)
  if (-not $zip) { "$name : the Explorer does not open it"; continue }
  $items = $zip.Items(); "$name : $($items.Count) files, the first is $($items.Item(0).Name), the last $($items.Item($items.Count - 1).Name), $($items.Item(0).Size) bytes in the first"
  if ($name -eq 'many') { continue }
  $into = New-Item -ItemType Directory "$out/explorer-$name"; $from = Get-Date
  $shell.NameSpace($into.FullName).CopyHere($items, 0x614)
  for ($i = 0; $i -lt 600; $i++) { $there = @(Get-ChildItem $into); $sum = ($there | Measure-Object Length -Sum).Sum; if ($there.Count -eq $items.Count -and $sum -eq $last) { break }; $last = $sum; Start-Sleep 2 }
  "  taken out in $([int]((Get-Date) - $from).TotalSeconds) s: $($there.Count) files, $sum bytes"
  foreach ($file in $there) { $own = (Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLower(); $want = $sums.($file.Name); "  $($file.Name) $($file.Length) $(if ($name -eq 'usual') { Get-Content $file.FullName } elseif ($own -eq $want) { 'the same' } else { "ANOTHER $own, not $want" })" }
  Remove-Item -Recurse -Force $into
}
foreach ($name in 'usual', 'large', 'many') {
  "--- $name with tar: $(@(tar -tf "$out/$name.zip").Count) files, exit $LASTEXITCODE"
  "--- $name with 7-Zip: $((7z t "$out/$name.zip" | Select-String 'Everything is Ok|Files:|ERROR|Warning') -join ' '), exit $LASTEXITCODE"
}
$into = "$out/net-large"; try { Expand-Archive "$out/large.zip" $into; foreach ($file in Get-ChildItem $into) { "--- .NET $($file.Name) $($file.Length) $((Get-FileHash $file.FullName).Hash.ToLower() -eq $sums.($file.Name))" } } catch { "--- .NET: $_" }
exit 0
