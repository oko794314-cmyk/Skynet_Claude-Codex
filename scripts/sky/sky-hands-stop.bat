@echo off
rem Stops only the Sky hands server (llama-server on port 8081); the big Qwen on another port is not touched.
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 8081 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }; 'Sky hands зупинено'"
