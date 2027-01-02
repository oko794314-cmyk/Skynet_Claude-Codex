# Reads what Windows itself shows as "now playing" and prints it as JSON lines: twice a second, and for two seconds
# after the bell rings, eight times a second. The only thing it changes is the position, when the file $Order says
# "seek <number> <seconds>". Exits when the process that started it is gone, or when its output pipe closes.
param([int]$ParentId = 0, [string]$Order = '', [string]$Bell = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Op($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); if (-not $t.Wait(3000)) { throw 'timeout' }; $t.Result }
$Manager = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$Props = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$Stream = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IInputStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asRead = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [type[]]@([Windows.Storage.Streams.IInputStream]))
$mgr = Wait-Op ($Manager::RequestAsync()) $Manager
$coverKey = ''; $coverTries = 0; $cover = ''; $sent = ''
$ring = $null
if ($Bell) { try { $ring = New-Object System.Threading.EventWaitHandle($false, [System.Threading.EventResetMode]::AutoReset, $Bell) } catch {} }
$often = [DateTime]::MinValue
function Move-Song($text) {
    if ($text -notmatch '^seek (\d+) ([\d.]+)$') { return }
    $n = [int]$Matches[1]; $to = [double]::Parse($Matches[2], [System.Globalization.CultureInfo]::InvariantCulture); $ok = $false
    try {
        $s = $mgr.GetCurrentSession()
        if ($s) {
            $ticks = [long](($s.GetTimelineProperties().StartTime.TotalSeconds + $to) * 10000000)
            $ok = [bool](Wait-Op ($s.TryChangePlaybackPositionAsync($ticks)) ([bool]))
        }
    } catch {}
    [Console]::Out.WriteLine((@{ seek = $n; ok = $ok } | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
}
while ($true) {
    if ($ParentId -and -not (Get-Process -Id $ParentId -ErrorAction SilentlyContinue)) { break }
    if ($Order -and [System.IO.File]::Exists($Order)) {
        $text = ''
        try { $text = [System.IO.File]::ReadAllText($Order); [System.IO.File]::Delete($Order) } catch {}
        Move-Song $text
        $often = [DateTime]::UtcNow.AddSeconds(2)
    }
    $out = 'null'
    try {
        $s = $mgr.GetCurrentSession()
        if ($s) {
            $p = Wait-Op ($s.TryGetMediaPropertiesAsync()) $Props
            if ($p.Title) {
                $playing = "$($s.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing'
                $tl = $s.GetTimelineProperties()
                $pos = $tl.Position.TotalSeconds
                if ($playing -and $tl.LastUpdatedTime.Year -gt 2000) { $pos += ([DateTimeOffset]::Now - $tl.LastUpdatedTime).TotalSeconds }
                $dur = $tl.EndTime.TotalSeconds
                if ($dur -gt 0 -and $pos -gt $dur) { $pos = $dur }
                $key = "$($p.Title)|$($p.Artist)"
                if ($key -ne $coverKey) { $coverKey = $key; $coverTries = 0; $cover = '' }
                # browsers hand the cover over late, so try a few times
                if (-not $cover -and $coverTries -lt 8 -and $p.Thumbnail) {
                    $coverTries++
                    try {
                        $st = Wait-Op ($p.Thumbnail.OpenReadAsync()) $Stream
                        $net = $asRead.Invoke($null, @($st))
                        $ms = New-Object System.IO.MemoryStream
                        $net.CopyTo($ms)
                        if ($ms.Length -gt 0 -and $ms.Length -lt 3MB) { $cover = [Convert]::ToBase64String($ms.ToArray()) }
                        $net.Dispose(); $ms.Dispose()
                    } catch {}
                }
                $now = @{ title = $p.Title; artist = $p.Artist; app = $s.SourceAppUserModelId; playing = $playing
                          position_s = [math]::Round($pos, 2); duration_s = [math]::Round($dur, 2) }
                # the picture is large: it goes once, when it is another one
                $which = "$key|$($cover.Length)"
                if ($which -ne $sent) { $now.cover = $cover; $sent = $which }
                $out = $now | ConvertTo-Json -Compress
            }
        }
    } catch {}
    if ($out -eq 'null') { $sent = '' }
    [Console]::Out.WriteLine($out)
    [Console]::Out.Flush()
    $pause = if ([DateTime]::UtcNow -lt $often) { 120 } else { 500 }
    if ($ring) { if ($ring.WaitOne($pause)) { $often = [DateTime]::UtcNow.AddSeconds(2) } } else { Start-Sleep -Milliseconds $pause }
}
