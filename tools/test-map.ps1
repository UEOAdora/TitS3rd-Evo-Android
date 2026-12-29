# PowerShell 7.4+, LDPlayer 14 landscape 2560x1440
param($Adb='adb',$Serial='emulator-5554')
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
$dir=Join-Path $PSScriptRoot '../build'
function Invoke-MapDevice {& $Adb -s $Serial @args}
function Test-MapPosition($label,$x,$z,$epsilon){
  Start-Sleep -Milliseconds 690
  $procId=(Invoke-MapDevice shell pidof org.local.brook).Trim()
  $line=Invoke-MapDevice logcat -d "--pid=$procId" -s Brook:I | Select-String 'x=([-0-9.]+) z=([-0-9.]+)' | Select-Object -Last 1
  if(!$line){throw 'Missing position log'}
  $a=[double]$line.Matches[0].Groups[1].Value
  $b=[double]$line.Matches[0].Groups[2].Value
  if([Math]::Abs($a-$x) -gt $epsilon -or [Math]::Abs($b-$z) -gt $epsilon){throw "$label unexpected $line"}
  Write-Output "PASS $label $line"
  & $Adb -s $Serial exec-out screencap -p > "$dir/$label.png"
}
function Reset-MapPosition {Invoke-MapDevice shell input swipe 2420 133 2420 133 200}
if((Invoke-MapDevice shell wm size | Select-Object -Last 1) -notmatch '2560x1440'){throw 'Requires 2560x1440'}
Invoke-MapDevice shell am start -W -n org.local.brook/.BrookActivity
Start-Sleep -Milliseconds 550
if(!((Invoke-MapDevice shell dumpsys window) -match 'mCurrentFocus=.*org.local.brook')){throw 'Map is not foreground'}
Reset-MapPosition
Test-MapPosition brook 0 0 .01
Invoke-MapDevice shell input swipe 440 1123 440 1123 1700
Test-MapPosition bridge 5.7 0 .65
Invoke-MapDevice shell input gamepad keycombination -t 1150 KEYCODE_DPAD_RIGHT KEYCODE_BUTTON_A
Test-MapPosition east 11 0 .15
Reset-MapPosition
Invoke-MapDevice shell input swipe 280 1283 280 1283 840
Invoke-MapDevice shell input swipe 440 1123 440 1123 1450
Test-MapPosition bank 3.15 2.82 .25
Reset-MapPosition
Invoke-MapDevice shell input swipe 280 1283 280 1283 2300
Test-MapPosition south 0 7 .15
Invoke-MapDevice shell input keyevent KEYCODE_HOME
Start-Sleep -Milliseconds 900
Invoke-MapDevice shell am start -W -n org.local.brook/.BrookActivity
Test-MapPosition resume 0 7 .15
Reset-MapPosition
Test-MapPosition reset 0 0 .01
