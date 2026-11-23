# Offline fallback narration: Windows built-in en-IN voice (Heera) via WinRT.
# Usage: powershell -File _narrate_windows.ps1 <scenes.json> <outDir>
param([string]$ScenesJson, [string]$OutDir, [string]$Gender = "Male")
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait() | Out-Null; $task.Result }

$synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$voice = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.Language -eq 'en-IN' -and $_.Gender -eq $Gender } | Select-Object -First 1
if ($voice) { $synth.Voice = $voice }
$synth.Options.SpeakingRate = $(if ($Gender -eq 'Male') { 1.0 } else { 1.12 })

$scenes = Get-Content $ScenesJson -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($s in $scenes) {
  $stream = Await ($synth.SynthesizeTextToStreamAsync($s.text)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
  $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
  $size = [uint32]$stream.Size
  $null = Await ($reader.LoadAsync($size)) ([uint32])
  $bytes = New-Object byte[] $size
  $reader.ReadBytes($bytes)
  $path = Join-Path $OutDir ($s.id + ".wav")
  [IO.File]::WriteAllBytes($path, $bytes)
  Write-Output "wrote $path ($($synth.Voice.DisplayName))"
}
