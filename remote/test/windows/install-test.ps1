# remote/test/windows/install-test.ps1
#
# Runs Macaroonie Remote's real installer on a Windows machine (GitHub's
# windows-latest, as administrator) against the stand-in cloud (standin.mjs,
# started first on $Api), and checks it works:
#
#   1. install: links (the stand-in links any code), the MacaroonieRemote service
#      runs (automatic), the agent runs as SYSTEM in the session at the screen,
#      the folder is closed to everyone but SYSTEM and administrators
#   2. its live link: says hello with this PC's screens
#   3. a session without asking: allowed at once, pictures of the screen arrive
#      (real JPEGs, at most 1280 wide), the next only after the viewer drew the last
#   4. input: the mouse goes where the viewer pointed; text typed into Notepad,
#      then Ctrl+A, Ctrl+C put it on the clipboard
#   5. a session that asks first: the question window shows (and Allow is pressed
#      when Windows lets this test do it)
#   6. the agent is killed: the service starts it again and it reconnects
#   7. stopping the service leaves no agent; installing again (keep) keeps the link
#   8. uninstall: the cloud is told, service and folder gone
#
# Each check prints a TESTPLAT-CHECK line and the script ends with a
# TESTPLAT-RESULT line, for the test platform (docs/TESTING.md, C5).
#
#   powershell -File remote/test/windows/install-test.ps1 -Api http://127.0.0.1:8791

param([string]$Api = 'http://127.0.0.1:8791')

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$RemoteHome = Join-Path $env:ProgramData 'Macaroonie\Remote'
$ServiceName = 'MacaroonieRemote'
$script:failed = 0
Add-Type -AssemblyName System.Windows.Forms

$ResultScript = 'remote/test/windows/install-test.ps1'
# The test platform reads this run's checks from the log (docs/TESTING.md,
# Appendix C5): each Check also prints a TESTPLAT-CHECK line, and the script
# ends with one TESTPLAT-RESULT line of every check. When the script stops
# before its end, the TESTPLAT-CHECK lines printed so far are read instead.
$script:step = ''
$script:checks = New-Object System.Collections.Generic.List[object]
$ResultShell = if ($PSVersionTable.PSEdition -eq 'Core') { 'pwsh' } else { 'powershell' }

function Step($text) { $script:step = [string]$text; Write-Host ''; Write-Host "== $text" -ForegroundColor Cyan }
function Check($ok, $text) {
  $c = [ordered]@{ step = $script:step; text = [string]$text; ok = [bool]$ok; line = $MyInvocation.ScriptLineNumber }
  $script:checks.Add($c)
  if ($ok) { Write-Host "  ok   $text" -ForegroundColor Green }
  else { Write-Host "  FAIL $text" -ForegroundColor Red }
  Write-Host ('TESTPLAT-CHECK ' + (ConvertTo-Json -InputObject $c -Compress))
  if ($ok) { return }
  $script:failed++
  Show-Logs
}
function Write-Result {
  $r = [ordered]@{ kind = 'checks'; v = 1; script = $ResultScript; shell = $ResultShell; checks = $script:checks.ToArray() }
  Write-Host ''
  Write-Host ('TESTPLAT-RESULT ' + (ConvertTo-Json -InputObject $r -Compress -Depth 5))
}
function Note($text) { Write-Host "  note $text" -ForegroundColor Yellow }
function Wait-Until([scriptblock]$cond, [int]$seconds) {
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until) {
    $r = $null
    try { $r = & $cond } catch { $r = $null }
    if ($r) { return $r }
    Start-Sleep -Milliseconds 300
  }
  return $null
}
function Show-Logs {
  $log = Join-Path $RemoteHome 'remote.log'
  if (Test-Path $log) { Write-Host '  --- remote.log (last 25 lines)'; Get-Content $log -Tail 25 | ForEach-Object { Write-Host "  | $_" } }
}
function Cloud { Invoke-RestMethod "$Api/__state" }
function Post($path, $body) { Invoke-RestMethod -Method Post -Uri "$Api$path" -ContentType 'application/json' -Body ($body | ConvertTo-Json -Compress -Depth 5) | Out-Null }
# The agents: the program's processes other than the service's own (an
# administrator can't read a SYSTEM process's command line).
function Agents {
  $svcPid = (Get-CimInstance Win32_Service -Filter "Name = '$ServiceName'" -ErrorAction SilentlyContinue).ProcessId
  @(Get-CimInstance Win32_Process -Filter "Name = 'MacaroonieRemote.exe'" | Where-Object { $_.ProcessId -ne $svcPid })
}
function Install([hashtable]$envs) {
  foreach ($k in $envs.Keys) { Set-Item -Path "env:$k" -Value $envs[$k] }
  $env:MACAROONIE_API = $Api
  $f = Join-Path $env:TEMP 'remote-install.ps1'
  Invoke-WebRequest -UseBasicParsing "$Api/remote-api/windows/install.ps1" -OutFile $f
  $global:MacaroonieRemoteFailed = $false
  & $f
  foreach ($k in $envs.Keys) { Remove-Item -Path "env:$k" -ErrorAction SilentlyContinue }
  return -not $global:MacaroonieRemoteFailed
}

Write-Host "Session at the screen: $([System.Diagnostics.Process]::GetCurrentProcess().SessionId); PowerShell $($PSVersionTable.PSVersion)"

Step '1. Install and link'
Check (Install @{}) 'the installer finished'
$svc = Get-CimInstance Win32_Service -Filter "Name = '$ServiceName'"
Check ($svc -and $svc.State -eq 'Running' -and $svc.StartMode -eq 'Auto') 'the MacaroonieRemote service runs and starts with Windows'
Check ($svc.StartName -eq 'LocalSystem') 'as LocalSystem'
$agent = Wait-Until { $a = @(Agents); if ($a.Count -ge 1) { $a } } 20
Check ($agent) 'the agent runs'
if ($agent) {
  $owner = Invoke-CimMethod -InputObject $agent[0] -MethodName GetOwner
  Check ($owner.User -eq 'SYSTEM') "the agent runs as SYSTEM (is $($owner.Domain)\$($owner.User))"
  $here = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
  Check ($agent[0].SessionId -eq $here) "in the session at the screen ($($agent[0].SessionId), this test: $here)"
}
$acl = (Get-Acl $RemoteHome).Access | ForEach-Object { $_.IdentityReference.Value }
Check (-not ($acl | Where-Object { $_ -match 'Users|Everyone|Authenticated' })) "the folder is closed to users ($($acl -join ', '))"
Check ((Cloud).linked) 'linked by its code'

Step '2. Its live link'
$st = Wait-Until { $s = Cloud; if ($s.hello -and $s.device_open) { $s } } 30
Check ($st) 'connected and said hello'
if ($st) {
  Check ($st.hello.os -like 'Windows*') "says what it is ($($st.hello.os), $($st.hello.hostname))"
  Check (@($st.hello.screens).Count -ge 1 -and $st.hello.screens[0].w -gt 0) "lists its screens ($(@($st.hello.screens | ForEach-Object { "$($_.w)x$($_.h)" }) -join ', '))"
}

Step '3. A session without asking: pictures'
Post '/__session' @{ ask = $false }
Check (Wait-Until { (Cloud).accepted } 10) 'allowed at once'
$st = Wait-Until { $s = Cloud; if ($s.frames -ge 1) { $s } } 15
Check ($st) 'a picture of the screen arrived'
$primary = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
if ($st) {
  Check (-not $st.last.bad -and $st.last.w -gt 0) "a real JPEG ($($st.last.w)x$($st.last.h), $($st.last.bytes) bytes)"
  Check ($st.last.w -le 1280) 'at most 1280 wide'
  Check (@($st.screens).Count -ge 1) 'told the viewer the screen''s size'
}
Start-Sleep -Seconds 4
$before = (Cloud).frames
Check ($before -le 3) "no more pictures until the viewer drew the last ($before so far)"
Post '/__ack' @{}
Post '/__input' @{ e = @{ kind = 'pointer'; action = 'move'; x = 0.3; y = 0.3; button = 0 } }
Check (Wait-Until { (Cloud).frames -gt $before } 10) 'the next picture after the viewer drew it and the screen changed'

Step '4. Input'
$vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
Post '/__input' @{ e = @{ kind = 'pointer'; action = 'move'; x = 0.25; y = 0.5; button = 0 } }
Start-Sleep -Milliseconds 800
$pos = [System.Windows.Forms.Cursor]::Position
# The agent works in real pixels; this test may see scaled ones.
$scale = 1.0
try {
  Add-Type -Namespace Native -Name Dpi -MemberDefinition '[DllImport("user32.dll")] public static extern int GetDpiForSystem();'
  $scale = [Native.Dpi]::GetDpiForSystem() / 96.0
} catch { }
$wantX = $primary.X + 0.25 * ($primary.Width - 1)
$wantY = $primary.Y + 0.5 * ($primary.Height - 1)
Check ([Math]::Abs($pos.X - $wantX) -le 3 -and [Math]::Abs($pos.Y - $wantY) -le 3) "the mouse went where the viewer pointed (at $($pos.X),$($pos.Y), wanted $([int]$wantX),$([int]$wantY); scale $scale)"

$np = Start-Process notepad.exe -PassThru
Start-Sleep -Seconds 2
Add-Type -AssemblyName Microsoft.VisualBasic
try { [Microsoft.VisualBasic.Interaction]::AppActivate($np.Id) } catch { }
Start-Sleep -Milliseconds 500
Set-Clipboard -Value 'nothing yet'
Post '/__input' @{ e = @{ kind = 'text'; text = 'Macaroonie 123' } }
Start-Sleep -Milliseconds 800
foreach ($k in @(@{ action = 'down'; key = 'Control'; code = 'ControlLeft' }, @{ action = 'down'; key = 'a'; code = 'KeyA'; ctrl = $true }, @{ action = 'up'; key = 'a'; code = 'KeyA'; ctrl = $true },
                 @{ action = 'down'; key = 'c'; code = 'KeyC'; ctrl = $true }, @{ action = 'up'; key = 'c'; code = 'KeyC'; ctrl = $true }, @{ action = 'up'; key = 'Control'; code = 'ControlLeft' })) {
  $k.kind = 'key'
  Post '/__input' @{ e = $k }
  Start-Sleep -Milliseconds 150
}
$clip = Wait-Until { $c = Get-Clipboard -Raw; if ($c -and $c.Trim() -eq 'Macaroonie 123') { $c } } 5
Check ($clip) "typed into Notepad and copied with Ctrl+A, Ctrl+C (clipboard: $(Get-Clipboard -Raw))"
Stop-Process -Id $np.Id -Force -ErrorAction SilentlyContinue

Post '/__end' @{}
Check (Wait-Until { (Get-Content (Join-Path $RemoteHome 'remote.log') -Raw) -match 'Session ended' } 10) 'the session ends when the viewer ends it'

Step '5. A session that asks first'
Post '/__session' @{ ask = $true }
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$byName = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, 'Macaroonie remote support')
$win = Wait-Until { $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $byName) } 10
Check ($win) 'the question window shows at the screen'
if ($win) {
  $allow = $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants,
    (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, 'Allow')))
  Check ($allow) 'with its Allow button'
  # Windows won't let this test press a SYSTEM program's buttons, so: nobody answers.
  Check (Wait-Until { (Cloud).declined } 50) 'nobody answers: it closes by itself after 40 s and says no'
  Check (-not (Cloud).accepted) 'and the session never started'
  Check (-not $root.FindFirst([System.Windows.Automation.TreeScope]::Children, $byName)) 'the question window is gone'
}
Start-Sleep -Seconds 1

Step '6. The agent is killed: the service starts it again'
$connected = (Cloud).connected
Agents | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Check (Wait-Until { @(Agents).Count -ge 1 } 20) 'a new agent runs'
Check (Wait-Until { $s = Cloud; $s.connected -gt $connected -and $s.device_open } 30) 'and connects again'

Step '7. Stopping, installing again'
Stop-Service $ServiceName
Check (Wait-Until { @(Agents).Count -eq 0 } 10) 'stopping the service leaves no agent'
Check (Install @{ MACAROONIE_REMOTE_CHOICE = 'keep' }) 'installing again (keep)'
Check ((Get-Service $ServiceName).Status -eq 'Running') 'the service runs again'
Check (Wait-Until { (Cloud).device_open } 30) 'still linked and connected'

Step '8. Uninstall'
Check (Install @{ MACAROONIE_REMOTE_UNINSTALL = '1' }) 'the uninstall finished'
Check (-not (Get-Service $ServiceName -ErrorAction SilentlyContinue)) 'the service is gone'
Check (-not (Test-Path $RemoteHome)) 'the folder is gone'
Check (@(Agents).Count -eq 0) 'no agent left'
Check (-not (Cloud).linked) 'the cloud was told'

Write-Result
Write-Host ''
if ($script:failed) { Write-Host "$($script:failed) check(s) failed" -ForegroundColor Red; exit 1 }
Write-Host 'All checks passed' -ForegroundColor Green
exit 0
