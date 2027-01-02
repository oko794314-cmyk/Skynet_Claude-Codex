# Moves the song Windows is playing to the given second. Prints "ok" when the player agreed.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Op($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); if (-not $t.Wait(3000)) { throw 'timeout' }; $t.Result }
$Manager = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$mgr = Wait-Op ($Manager::RequestAsync()) $Manager
$s = $mgr.GetCurrentSession()
if (-not $s) { exit 1 }
$seconds = [double]::Parse($env:SKYNET_SEEK_TO, [System.Globalization.CultureInfo]::InvariantCulture)
$ticks = [long](($s.GetTimelineProperties().StartTime.TotalSeconds + $seconds) * 10000000)
if (Wait-Op ($s.TryChangePlaybackPositionAsync($ticks)) ([bool])) { 'ok' }
