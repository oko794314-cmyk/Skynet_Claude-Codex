# One-time setup of Sky 1.0 «hands» on the PC (free: llama.cpp from GitHub, Qwen3.5-4B from Hugging Face, ~3.5 GB).
#  1. llama.cpp with CUDA into C:\AI\llama.cpp (skipped when it is already there)
#  2. start scripts into C:\AI (Skynet's setting sky_hands_start points to C:\AI\sky-hands-start.bat)
#  3. first start: downloads the model, waits for /health, asks one test question and prints the speed
# -Dir D:\AI puts llama.cpp, the model and the scripts there (then set sky_hands_start to D:\AI\sky-hands-start.bat).
param([string]$Dir = "C:\AI")
$ErrorActionPreference = "Stop"
$ai = $Dir
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
New-Item -ItemType Directory -Force $ai, (Join-Path $ai "logs") | Out-Null
$lc = Join-Path $ai "llama.cpp"
if (-not (Test-Path (Join-Path $lc "llama-server.exe"))) {
    Write-Host "1/3 Завантажую llama.cpp (CUDA) з GitHub..."
    $rel = Invoke-RestMethod "https://api.github.com/repos/ggml-org/llama.cpp/releases/latest" -Headers @{ "User-Agent" = "skynet-setup" }
    $bin = $rel.assets | Where-Object { $_.name -match "^llama-.*-bin-win-cuda-12\.\d+-x64\.zip$" } | Select-Object -First 1
    $rt = $rel.assets | Where-Object { $_.name -match "^cudart-llama-bin-win-cuda-12\.\d+-x64\.zip$" } | Select-Object -First 1
    if (-not $bin) { throw "У релізі $($rel.tag_name) немає збірки win-cuda-12" }
    New-Item -ItemType Directory -Force $lc | Out-Null
    foreach ($a in @($bin, $rt) | Where-Object { $_ }) {
        $zip = Join-Path $env:TEMP $a.name
        Invoke-WebRequest -UseBasicParsing $a.browser_download_url -OutFile $zip
        Expand-Archive -Force $zip $lc
        Remove-Item $zip
    }
    Write-Host "   llama.cpp $($rel.tag_name) у $lc"
} else { Write-Host "1/3 llama.cpp уже є: $lc" }

Write-Host "2/3 Копіюю скрипти в $ai"
Copy-Item -Force (Join-Path $here "sky-hands-start.ps1"), (Join-Path $here "sky-hands-start.bat"), (Join-Path $here "sky-hands-stop.bat") $ai

Write-Host "3/3 Перший запуск (качає модель ~3 ГБ, до 10 хв)..."
& (Join-Path $ai "sky-hands-start.ps1")
$ok = $false
for ($i = 0; $i -lt 300; $i++) {
    Start-Sleep 2
    try { if ((Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://127.0.0.1:8081/health").StatusCode -eq 200) { $ok = $true; break } } catch {}
}
if (-not $ok) { Write-Host "Не запустився за 10 хв. Дивись $ai\logs\sky-hands.log"; exit 1 }
$body = @{ model = "qwen3.5-4b"; messages = @(@{ role = "user"; content = "Скажи одним словом: столиця України?" });
           max_tokens = 20; chat_template_kwargs = @{ enable_thinking = $false } } | ConvertTo-Json -Depth 5
$t = Measure-Command { $r = Invoke-RestMethod -Method Post -ContentType "application/json; charset=utf-8" `
        -Body ([Text.Encoding]::UTF8.GetBytes($body)) "http://127.0.0.1:8081/v1/chat/completions" }
Write-Host ("Відповідь: " + $r.choices[0].message.content + "  (" + [math]::Round($t.TotalSeconds, 1) + " с, " `
    + [math]::Round($r.timings.predicted_per_second, 1) + " ток/с)")
Write-Host "Готово. У Скайнеті обери модель «Sky 1.0»."
