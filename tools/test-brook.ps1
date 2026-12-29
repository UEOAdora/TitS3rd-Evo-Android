# PowerShell 7.4+, restarts only the installed Brook demo. Resets its in-memory quest.
param($Adb='adb',$Serial='emulator-5554')
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
function Invoke-BrookDevice { & $Adb -s $Serial @args }
function Start-BrookDemo {
    Invoke-BrookDevice shell am start -S -W -n org.local.brook/.BrookActivity | Out-Null
    Start-Sleep -Milliseconds 950
    if(!((Invoke-BrookDevice shell dumpsys window) -match 'mCurrentFocus=.*org.local.brook')){throw 'Demo not in foreground'}
}
function Test-BrookState($label,$pattern){
    Start-Sleep -Milliseconds 680
    $procId=(Invoke-BrookDevice shell pidof org.local.brook).Trim()
    $line=Invoke-BrookDevice logcat -d "--pid=$procId" -s Brook:I | Select-String 'x=.*line=' | Select-Object -Last 1
    if(!$line -or $line.Line -notmatch $pattern){throw "$label failed $line"}
    Write-Output "PASS $label $line"
}
function Invoke-BrookInteraction {
    Invoke-BrookDevice shell input tap 2330 840
}
function Close-BrookDialogue {
    Start-Sleep -Milliseconds 1450
    Invoke-BrookDevice shell input tap 1400 1120
}
if((Invoke-BrookDevice shell wm size | Select-Object -Last 1) -notmatch '2560x1440'){throw 'Requires 2560x1440'}
Start-BrookDemo
Invoke-BrookInteraction
Test-BrookState request 'line=1 room=0 chest=0 done=0'
Close-BrookDialogue
Invoke-BrookDevice shell input swipe 1926 133 1926 133 380
Invoke-BrookDevice shell input swipe 2240 133 2240 133 360
Test-BrookState camera 'yaw=0\.[4-8]\d zoom=1\.[2-5]\d'
Invoke-BrookDevice shell input tap 2420 133
Invoke-BrookDevice shell input gamepad keycombination -t 1700 KEYCODE_DPAD_RIGHT KEYCODE_BUTTON_A
Invoke-BrookDevice shell input keyevent KEYCODE_BUTTON_B
Test-BrookState reward 'line=2 room=0 chest=1'
Close-BrookDialogue
Invoke-BrookInteraction
Test-BrookState empty 'line=3 room=0 chest=1'
Close-BrookDialogue
Invoke-BrookDevice shell input tap 2420 133
Invoke-BrookDevice shell input swipe 118 1123 118 1123 1600
Invoke-BrookDevice shell input swipe 280 960 280 960 840
Invoke-BrookInteraction
Test-BrookState enter 'line=0 room=1 chest=1'
Invoke-BrookDevice shell input swipe 280 960 280 960 470
Invoke-BrookInteraction
Test-BrookState complete 'line=5 room=1 chest=1 done=1'
Close-BrookDialogue
Invoke-BrookDevice shell input swipe 280 1283 280 1283 1050
Invoke-BrookInteraction
Test-BrookState exit 'line=0 room=0 chest=1 done=1'
Start-BrookDemo
Test-BrookState fresh 'line=0 room=0 chest=0 done=0'
