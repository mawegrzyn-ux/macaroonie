# Macaroonie Remote: remote access to this Windows PC from Store tech ->
# Remote access (Windows 10 or 11). In PowerShell opened as administrator,
# with the internet on:
#
#   irm __MACAROONIE_API__/remote-api/windows/install.ps1 | iex
#
# It compiles Macaroonie Remote from the source at the end of this file with
# the C# compiler Windows comes with (nothing else is downloaded, and there is
# nothing to sign), puts it in C:\ProgramData\Macaroonie\Remote (only SYSTEM
# and administrators can open that folder: it holds the link's secret), shows
# a six-letter code to type in Store tech -> Remote access -> Link a device,
# and runs it as the Windows service "Macaroonie remote" (MacaroonieRemote):
# it starts with the computer, and Windows starts it again if it stops.
#
# Someone in Store tech can then see and control this screen. Each session
# is recorded; this computer asks the person at it first unless Store tech
# says otherwise, and shows who is connected, with a Stop button, at the top
# of the screen. It also lets the service press Ctrl+Alt+Del for a session
# (the Windows setting SoftwareSASGeneration; $env:MACAROONIE_REMOTE_SAS =
# 'leave' doesn't change it).
#
# Run again on a computer that already has it: keep it (and update it), link
# it again (a new code), or remove it.
# Without asking: $env:MACAROONIE_REMOTE_CHOICE = 'keep' | 'relink' | 'remove'.
#
# To remove it:
#   $env:MACAROONIE_REMOTE_UNINSTALL = '1'; irm __MACAROONIE_API__/remote-api/windows/install.ps1 | iex
#
# (Everything is in a function: an error or the end returns to the prompt
# instead of closing the window. Plain ASCII only: Windows PowerShell reads a
# file without a byte-order mark as ANSI.)

function Install-MacaroonieRemote {
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Api = if ($env:MACAROONIE_API) { $env:MACAROONIE_API } else { '__MACAROONIE_API__' }
$RemoteHome = if ($env:MACAROONIE_REMOTE_HOME) { $env:MACAROONIE_REMOTE_HOME } else { Join-Path $env:ProgramData 'Macaroonie\Remote' }
$ServiceName = 'MacaroonieRemote'
$Exe = Join-Path $RemoteHome 'MacaroonieRemote.exe'
$Log = Join-Path $RemoteHome 'remote.log'

function Fail($message) { throw "Install stopped: $message" }

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Fail 'open PowerShell as administrator (right-click, Run as administrator) and run this again' }
$canAsk = [Environment]::UserInteractive -and -not [Console]::IsInputRedirected

# A native program's messages must not stop the install (Windows PowerShell
# turns them into errors when $ErrorActionPreference is Stop).
function Run-Exe([string[]]$arguments) {
  $ErrorActionPreference = 'Continue'
  & $Exe @arguments | Out-Host
  return $LASTEXITCODE
}
function Status-Of {
  $ErrorActionPreference = 'Continue'
  try { return ((& $Exe --status --home $RemoteHome 2>$null | Select-Object -Last 1) | ConvertFrom-Json) } catch { return $null }
}

function Stop-Remote {
  if (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue) {
    Stop-Service -Name $ServiceName -Force -ErrorAction SilentlyContinue
  }
  Get-CimInstance Win32_Process -Filter "Name = 'MacaroonieRemote.exe'" -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 1
}

function Remove-Remote {
  if (Test-Path $Exe) { $null = Run-Exe @('--unlink', '--home', $RemoteHome) }
  Stop-Remote
  if (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue) {
    $ErrorActionPreference = 'Continue'
    $null = & sc.exe delete $ServiceName
    for ($i = 0; $i -lt 10 -and (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 500 }
  }
  for ($i = 0; $i -lt 5 -and (Test-Path $RemoteHome); $i++) {
    Remove-Item -Recurse -Force $RemoteHome -ErrorAction SilentlyContinue
    if (Test-Path $RemoteHome) { Start-Sleep -Seconds 1 }
  }
  if (Test-Path $RemoteHome) { Write-Host "  Couldn't delete everything in ${RemoteHome}: delete it after a restart." -ForegroundColor Yellow }
}

if ($env:MACAROONIE_REMOTE_UNINSTALL -eq '1') {
  Remove-Remote
  $global:MacaroonieRemoteRemoved = $true
  Write-Host 'Removed Macaroonie Remote from this computer.'
  return
}

Write-Host "Setting up Macaroonie Remote (from $Api)..."
Stop-Remote
New-Item -ItemType Directory -Force -Path $RemoteHome | Out-Null
# Only SYSTEM and administrators: the folder holds the link's secret.
$ErrorActionPreference = 'Continue'
$null = & icacls.exe $RemoteHome /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' 2>&1
$ErrorActionPreference = 'Stop'

# Compile the program from the source at the end of this file.
$source = $global:MacaroonieRemoteSource
if (-not $source -or $source -notmatch 'class RemoteService') {
  $beside = if ($PSScriptRoot) { Join-Path $PSScriptRoot 'MacaroonieRemote.cs' } else { $null }
  if ($beside -and (Test-Path $beside)) { $source = Get-Content -Raw $beside }
  else { Fail 'this copy of the installer has no program in it' }
}
$csc = @('Framework64', 'FrameworkArm64', 'Framework') |
  ForEach-Object { Join-Path $env:WINDIR "Microsoft.NET\$_\v4.0.30319\csc.exe" } |
  Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $csc) { Fail "Windows' C# compiler (.NET Framework 4) isn't on this computer" }
$cs = Join-Path $RemoteHome 'MacaroonieRemote.cs'
[IO.File]::WriteAllText($cs, $source, (New-Object Text.UTF8Encoding $false))
Remove-Item -Force $Exe -ErrorAction SilentlyContinue
$ErrorActionPreference = 'Continue'
$out = & $csc /nologo /target:exe /optimize+ "/out:$Exe" /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.ServiceProcess.dll /r:System.Web.Extensions.dll $cs 2>&1
$ErrorActionPreference = 'Stop'
if (-not (Test-Path $Exe)) { Fail ("Macaroonie Remote didn't compile: " + (($out | Out-String).Trim())) }

# Already linked: keep it, link it again, or remove it.
$status = Status-Of
$needLink = $true
if ($status -and $status.linked -and $status.name) {
  $what = $status.name + ' at ' + $status.venue_name + ' (' + $status.tenant_name + ')'
  $choice = "$env:MACAROONIE_REMOTE_CHOICE".ToLower()
  if (-not $choice) {
    Write-Host ''
    Write-Host "  This computer is already linked as $what." -ForegroundColor Cyan
    Write-Host ''
    Write-Host '    1  Keep it and update Macaroonie Remote'
    Write-Host '    2  Link it again (a new code)'
    Write-Host '    3  Remove Macaroonie Remote from this computer'
    Write-Host ''
    if ($canAsk) {
      for (;;) {
        $answer = (Read-Host '  Type 1, 2 or 3 and press Enter (Enter alone keeps it)').Trim()
        if ($answer -in @('', '1')) { $choice = 'keep'; break }
        if ($answer -eq '2') { $choice = 'relink'; break }
        if ($answer -eq '3') { $choice = 'remove'; break }
      }
    } else {
      $choice = 'keep'
      Write-Host "  Kept (no one to ask). To change it: `$env:MACAROONIE_REMOTE_CHOICE = 'relink' or 'remove', then run this again."
    }
  }
  if ($choice -notin @('keep', 'relink', 'remove')) { Fail 'MACAROONIE_REMOTE_CHOICE must be keep, relink or remove' }
  if ($choice -eq 'remove') {
    Remove-Remote
    $global:MacaroonieRemoteRemoved = $true
    Write-Host 'Removed Macaroonie Remote from this computer.'
    return
  }
  if ($choice -eq 'keep') { $needLink = $false }
  else { $null = Run-Exe @('--unlink', '--home', $RemoteHome) }
}

if ($needLink) {
  $code = Run-Exe @('--link', '--api', $Api, '--home', $RemoteHome)
  if ($code -ne 0) { Fail 'this computer is not linked yet' }
}

# Let the service press Ctrl+Alt+Del for a session (1 = services may).
if ($env:MACAROONIE_REMOTE_SAS -ne 'leave') {
  try {
    $policy = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'
    $now = (Get-ItemProperty -Path $policy -Name SoftwareSASGeneration -ErrorAction SilentlyContinue).SoftwareSASGeneration
    if (-not $now) { New-ItemProperty -Path $policy -Name SoftwareSASGeneration -PropertyType DWord -Value 1 -Force | Out-Null }
  } catch { Write-Host "  (Ctrl+Alt+Del from a session won't work: $($_.Exception.Message))" -ForegroundColor Yellow }
}

# The service: starts with the computer as LocalSystem; Windows starts it again if it fails.
$binPath = '"' + $Exe + '" --service'
$existing = Get-CimInstance Win32_Service -Filter "Name = '$ServiceName'" -ErrorAction SilentlyContinue
if ($existing) {
  if ($existing.PathName -ne $binPath -or $existing.StartMode -ne 'Auto') {
    $r = Invoke-CimMethod -InputObject $existing -MethodName Change -Arguments @{ PathName = $binPath; StartMode = 'Automatic' } -ErrorAction Stop
    if ($r.ReturnValue -ne 0) { Fail "Windows didn't update the service (error $($r.ReturnValue))" }
  }
} else {
  New-Service -Name $ServiceName -BinaryPathName $binPath -DisplayName 'Macaroonie remote' -StartupType Automatic `
    -Description 'Macaroonie Remote: lets Store tech see and control this screen, asking first unless set otherwise' -ErrorAction Stop | Out-Null
}
$ErrorActionPreference = 'Continue'
$null = & sc.exe failure $ServiceName reset= 86400 actions= restart/5000/restart/10000/restart/30000
$null = & sc.exe failureflag $ServiceName 1
$ErrorActionPreference = 'Stop'
Start-Service -Name $ServiceName -ErrorAction Stop
(Get-Service -Name $ServiceName).WaitForStatus('Running', (New-TimeSpan -Seconds 20))

$status = Status-Of
Write-Host ''
if ($status -and $status.linked) {
  Write-Host ('  Macaroonie Remote is running, linked as ' + $status.name + ' at ' + $status.venue_name + '.') -ForegroundColor Green
} else {
  Write-Host '  Macaroonie Remote is running.' -ForegroundColor Green
}
Write-Host "  It runs as the Windows service 'Macaroonie remote' (in Services), starting with the computer."
Write-Host "  Its log: $Log"
Write-Host ''
}

# Macaroonie Remote's program (remote/windows/MacaroonieRemote.cs), compiled
# here. The API puts the file in when it serves this installer.
$global:MacaroonieRemoteSource = @'
__MACAROONIE_REMOTE_CS__
'@

# $MacaroonieRemoteFailed and $MacaroonieRemoteRemoved tell
# macaroonie-remote-setup.cmd whether it worked.
$global:MacaroonieRemoteFailed = $false
$global:MacaroonieRemoteRemoved = $false
try { Install-MacaroonieRemote } catch { $global:MacaroonieRemoteFailed = $true; Write-Host $_.Exception.Message -ForegroundColor Red }
