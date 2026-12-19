# Installs the Skynet provider on the laptop: copies it to C:\AI\provider, starts it at logon (no admin needed),
# puts shortcuts on the desktop and points the old "Qwen phone" scripts at it. Existing keys and the old token stay.
param([ValidateSet('quick', 'tailscale', 'cloudflare', 'none', '')][string]$Tunnel = '')
$ErrorActionPreference = 'Stop'
$src = $PSScriptRoot
$AI = 'C:\AI'
$dst = "$AI\provider"
New-Item -ItemType Directory -Force $dst, "$AI\logs" | Out-Null

# The old gateway (qwen-gateway.py) holds port 8090: the new one takes its place. The tunnel keeps running,
# so its address and the old token keep working.
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*qwen-gateway.py*' -or $_.CommandLine -like '*provider_run.py*' -or $_.CommandLine -like '*skynet_provider.py*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Get-ChildItem $src -File | Where-Object { $_.Extension -in '.py', '.bat', '.ps1', '.md' -and $_.Name -ne 'install.ps1' } |
    Copy-Item -Destination $dst -Force

$cfgFile = "$dst\config.json"
$cfg = if (Test-Path $cfgFile) { Get-Content $cfgFile -Raw | ConvertFrom-Json } else { [pscustomobject]@{ tunnel = 'quick'; keep_awake = 'ac'; public_url = '' } }
if ($Tunnel) { $cfg.tunnel = $Tunnel }
[IO.File]::WriteAllText($cfgFile, ($cfg | ConvertTo-Json))

# "Qwen phone ON" now starts the provider; the old scripts are kept as *.old
if ((Test-Path "$AI\qwen-remote-on.bat") -and -not (Test-Path "$AI\qwen-remote-on.bat.old")) { Copy-Item "$AI\qwen-remote-on.bat" "$AI\qwen-remote-on.bat.old" }
[IO.File]::WriteAllText("$AI\qwen-remote-on.bat", "@echo off`r`ncall `"$dst\provider-on.bat`"`r`n")
if ((Test-Path "$AI\qwen-remote-off.bat") -and -not (Test-Path "$AI\qwen-remote-off.bat.old")) { Copy-Item "$AI\qwen-remote-off.bat" "$AI\qwen-remote-off.bat.old" }
[IO.File]::WriteAllText("$AI\qwen-remote-off.bat", "@echo off`r`ncall `"$dst\provider-off.bat`"`r`n")

# "python" can be the Microsoft Store stub (WindowsApps): prefer the real install.
$pyw = @("$env:LOCALAPPDATA\Python\bin\pythonw.exe") + @(Get-Command pythonw.exe -All -ErrorAction SilentlyContinue | ForEach-Object Source) |
    Where-Object { $_ -and (Test-Path $_) -and $_ -notlike '*WindowsApps*' } | Select-Object -First 1
if (-not $pyw) { throw 'pythonw.exe not found' }
$sh = New-Object -ComObject WScript.Shell
$startup = [Environment]::GetFolderPath('Startup')
$l = $sh.CreateShortcut("$startup\Skynet provider.lnk")
$l.TargetPath = $pyw
$l.Arguments = "-I `"$dst\provider_run.py`""
$l.WorkingDirectory = $dst
$l.WindowStyle = 7
$l.Save()

$desk = [Environment]::GetFolderPath('Desktop')
foreach ($p in @(@('Skynet - новий ключ', 'key-new.bat'), @('Skynet - ключі', 'keys-list.bat'), @('Skynet - відкликати ключ', 'key-revoke.bat'))) {
    $l = $sh.CreateShortcut("$desk\$($p[0]).lnk")
    $l.TargetPath = "$dst\$($p[1])"
    $l.WorkingDirectory = $dst
    $l.Save()
}

Start-Process $pyw -ArgumentList "-I `"$dst\provider_run.py`"" -WindowStyle Hidden
Start-Sleep 5
Write-Output "Провайдер встановлено в $dst (тунель: $($cfg.tunnel)). Автозапуск при вході в Windows увімкнено."
