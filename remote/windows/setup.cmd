@echo off
rem Macaroonie Remote: setup for a Windows 10 or 11 PC (remote access from
rem Store tech). Download it from __MACAROONIE_API__/remote on the PC and
rem double-click it. Windows asks to allow changes (Yes); it then downloads
rem the installer (install.ps1) from __MACAROONIE_API__ and runs it: it shows
rem a code to type in Store tech, Remote access, Link a device. Run again, it
rem asks whether to keep it, link it again, or remove it. Without asking, in
rem a Command Prompt: macaroonie-remote-setup.cmd keep / relink / uninstall
setlocal
title Macaroonie Remote setup

rem Not running as administrator: start again as administrator (Windows asks).
fltmc >nul 2>&1
if errorlevel 1 (
  echo Asking Windows for permission to install Macaroonie Remote...
  set "MACAROONIE_SETUP_FILE=%~f0"
  set "MACAROONIE_SETUP_ARG=%~1"
  powershell -NoProfile -ExecutionPolicy Bypass -Command "try { if ($env:MACAROONIE_SETUP_ARG) { Start-Process -FilePath $env:MACAROONIE_SETUP_FILE -ArgumentList $env:MACAROONIE_SETUP_ARG -Verb RunAs } else { Start-Process -FilePath $env:MACAROONIE_SETUP_FILE -Verb RunAs } } catch { Write-Host 'Windows did not allow it. Open this file again and answer Yes.'; exit 1 }"
  if errorlevel 1 pause
  exit /b
)

if /i "%~1"=="uninstall" set "MACAROONIE_REMOTE_UNINSTALL=1"
if /i "%~1"=="keep" set "MACAROONIE_REMOTE_CHOICE=keep"
if /i "%~1"=="relink" set "MACAROONIE_REMOTE_CHOICE=relink"

powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $ProgressPreference = 'SilentlyContinue'; $f = Join-Path $env:TEMP 'macaroonie-remote-install.ps1'; try { Invoke-WebRequest -UseBasicParsing -Uri '__MACAROONIE_API__/remote-api/windows/install.ps1' -OutFile $f } catch { Write-Host ('Could not download the installer: ' + $_.Exception.Message) -ForegroundColor Red; exit 1 }; & $f; Remove-Item $f -ErrorAction SilentlyContinue; if ($global:MacaroonieRemoteFailed) { exit 1 }"
if errorlevel 1 (
  echo.
  echo Macaroonie Remote was not set up: see the message above, then open this file again.
  pause
  exit /b 1
)
echo.
pause
