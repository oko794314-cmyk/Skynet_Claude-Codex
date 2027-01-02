# Sky 1.0 «hands»: the small Qwen (Qwen3.5-4B, Apache 2.0) on this PC's GPU, OpenAI-compatible on 127.0.0.1:8081.
# Started by Skynet on demand (setting sky_hands_start) or by hand. Returns at once; the server runs hidden.
# GTX 1650 4 GB: Q4_K_M 2.7 GB + vision part on the GPU, 16K context (the model's DeltaNet layers keep the cache small).
# The folder is the one this script lies in (C:\AI or D:\AI); the model is cached in <folder>\models.
param([int]$Port = 8081, [string]$Model = "unsloth/Qwen3.5-4B-GGUF:Q4_K_M", [int]$Ctx = 16384)
$ErrorActionPreference = "Stop"
$ai = Split-Path -Parent $MyInvocation.MyCommand.Path
$env:LLAMA_CACHE = Join-Path $ai "models"
$exe = Join-Path $ai "llama.cpp\llama-server.exe"
if (-not (Test-Path $exe)) { Write-Host "Немає $exe. Спершу запусти sky-hands-setup.bat"; exit 1 }
try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://127.0.0.1:$Port/health"
    if ($r.StatusCode -eq 200) { Write-Host "Sky hands уже працює на :$Port"; exit 0 }
} catch {}
New-Item -ItemType Directory -Force (Join-Path $ai "logs") | Out-Null
$log = Join-Path $ai "logs\sky-hands.log"
$largs = @("-hf", $Model, "--host", "127.0.0.1", "--port", "$Port", "-ngl", "99", "-c", "$Ctx", "-np", "1",
          "--jinja", "--cache-reuse", "256", "--image-max-tokens", "1024", "-fa", "auto", "--no-webui")
Start-Process -FilePath $exe -ArgumentList $largs -WindowStyle Hidden -RedirectStandardError $log `
    -RedirectStandardOutput (Join-Path $ai "logs\sky-hands.out.log")
Write-Host "Sky hands запускається на :$Port (лог: $log)"
