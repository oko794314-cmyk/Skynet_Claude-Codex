@echo off
rem Sets PY / PYW to a real Python: "python" on this laptop is the Microsoft Store stub.
set "PY="
set "PYW="
if not exist "%LOCALAPPDATA%\Python\bin\python.exe" goto :launcher
set "PY=%LOCALAPPDATA%\Python\bin\python.exe"
set "PYW=%LOCALAPPDATA%\Python\bin\pythonw.exe"
goto :eof
:launcher
for /f "delims=" %%P in ('py -3 -c "import sys; print(sys.executable)" 2^>nul') do set "PY=%%P"
if not defined PY goto :plain
set "PYW=%PY:python.exe=pythonw.exe%"
goto :eof
:plain
set "PY=python"
set "PYW=pythonw"
