@echo off
rem .team\run.cmd precheck.py --allow Source
rem team\run.cmd -m unittest discover tests
setlocal
set "PYTHONDONTWRITEBYTECODE=1"
set "OK=import sys; sys.exit(sys.version_info < (3, 9))"
if "%~1"=="" (
  echo Name a script, like: .team\run.cmd usage.py
  exit /b 2
)
set "runner=py"
py -3 -c "%OK%" >nul 2>&1 && goto run
set "runner=python"
python -c "%OK%" >nul 2>&1 && goto run
for /d %%U in ("%USERPROFILE%\Epic Games\UE_*" "%ProgramFiles%\Epic Games\UE_*") do (
  for /d %%V in ("%%~U\Engine\Binaries\ThirdParty\Python3\*") do (
    for %%P in ("%%~V\python.exe" "%%~V\Win64\python.exe") do (
      if exist "%%~P" (
        set "runner=%%~P"
        "%%~P" -c "%OK%" >nul 2>&1 && goto run
      )
    )
  )
)
echo No Python 3.9 or newer was found on this PC.
exit /b 1

:run
set "opts="
if "%runner%"=="py" set "opts=-3"
set "base=%~dp0."
if "%~1"=="-m" goto module
"%runner%" %opts% "%base%/"%*
exit /b %errorlevel%
:module
"%runner%" %opts% %*
exit /b %errorlevel%
