# Stops the provider: supervisor, key gateway, tunnel and the model. Starts again with provider-on.bat or at logon.
$AI = 'C:\AI'
$n = 0
Get-CimInstance Win32_Process | Where-Object {
    $_.CommandLine -like '*provider_run.py*' -or $_.CommandLine -like '*skynet_provider.py*' -or
    $_.CommandLine -like '*qwen-gateway.py*' -or ($_.ExecutablePath -like "$AI\*" -and $_.Name -eq 'cloudflared.exe')
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $n++ }
if (Test-Path "$AI\qwen-stop.ps1") { & "$AI\qwen-stop.ps1" | Out-Null }
Remove-Item "$AI\provider\public-url.txt", "$AI\tunnel-url.txt" -ErrorAction SilentlyContinue
Write-Output "Провайдер зупинено (процесів: $n). Ноут знову засинає як звичайно."
