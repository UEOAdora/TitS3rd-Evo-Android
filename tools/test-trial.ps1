param($Adb='adb',$Serial='emulator-5554')
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
function Invoke-TrialDevice {& $Adb -s $Serial @args}
function Test-TrialState($pattern){
    $last=Invoke-TrialDevice logcat -d "--pid=$proc" -s Brook:I | Select-String 'trial=' | Select-Object -Last 1
    if(!$last -or $last.Line -notmatch $pattern){throw "Expected $pattern / $last"}
    Write-Output "PASS $last"
}
if((Invoke-TrialDevice shell wm size|Select-Object -Last 1) -notmatch '2560x1440'){throw 'Requires 2560x1440'}
Invoke-TrialDevice shell am start -S -W -n org.local.brook/.BrookActivity | Out-Null
Start-Sleep -Milliseconds 950
$proc=(Invoke-TrialDevice shell pidof org.local.brook).Trim()
Invoke-TrialDevice shell input tap 190 310
Start-Sleep -Milliseconds 420
& $Adb -s $Serial exec-out screencap -p > "$PSScriptRoot/../build/intro.png"
Start-Sleep -Milliseconds 2200
Test-TrialState 'phase=1 hp=100 foe=84'
& $Adb -s $Serial exec-out screencap -p > "$PSScriptRoot/../build/arena.png"
Invoke-TrialDevice shell input keyevent KEYCODE_HOME
Start-Sleep -Milliseconds 950
Invoke-TrialDevice shell am start -W -n org.local.brook/.BrookActivity|Out-Null
Start-Sleep -Milliseconds 950
Invoke-TrialDevice shell input keyevent KEYCODE_BUTTON_B
Start-Sleep -Milliseconds 730
Test-TrialState 'phase=2'
Invoke-TrialDevice shell input tap 1280 680
Start-Sleep -Milliseconds 1680
Test-TrialState 'phase=1 .*player=10 enemy=11'
foreach($x in 1600,960,1280,1280){
    Invoke-TrialDevice shell input tap $x 1190
    Start-Sleep -Milliseconds 1690
}
Test-TrialState 'phase=4 hp=78 foe=0'
& $Adb -s $Serial exec-out screencap -p > "$PSScriptRoot/../build/victory.png"
Invoke-TrialDevice shell input tap 1200 800
Start-Sleep -Milliseconds 850
Invoke-TrialDevice shell input keyevent KEYCODE_BUTTON_R2
Start-Sleep -Milliseconds 2400
Test-TrialState 'phase=1 hp=100 foe=84'
Invoke-TrialDevice shell input tap 1920 1190
Start-Sleep -Milliseconds 1200
$lines=Invoke-TrialDevice logcat -d "--pid=$proc" -s Brook:I
$lines | Select-String 'beacon|model texture|audio |fault=1' | ForEach-Object Line
if(($lines|Select-String 'beacon released').Count -lt 2 -or !($lines -match 'model texture=[1-9]') -or !($lines -match 'audio strike playing=true') -or !($lines -match 'audio battle playing=true')){throw 'media checks failed'}
if(($lines|Select-String 'x='|Select-Object -Last 1).Line -notmatch 'pc=-1 fault=0'){throw 'return failed'}
Write-Output 'PASS retreat and resources'
