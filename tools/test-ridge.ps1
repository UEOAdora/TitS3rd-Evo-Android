param($Adb='adb',$Serial='emulator-5554')
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
function Invoke-RidgeDevice {
    if($args[0] -eq 'shell' -and $args[1] -eq 'input' -and $args[2] -in 'tap','swipe'){
        $last=if($args[2] -eq 'tap'){4}else{6}
        foreach($i in 3..$last){$args[$i]=[int][Math]::Round([double]$args[$i]*$scale)}
    }
    & $Adb -s $Serial @args
}
$dir=Join-Path $PSScriptRoot '../build'
function Read-RidgeLog {Invoke-RidgeDevice logcat -d "--pid=$proc" -s Brook:I AndroidRuntime:E}
function Move-RidgePlayer([double]$target,[switch]$Vertical){
    # Android 9 may coalesce touch events. Correct short moves using the last idle position.
    foreach($attempt in 1..6){
        Start-Sleep -Milliseconds 850
        $row=Read-RidgeLog | Select-String 'ridge pos=' | Select-Object -Last 1
        if($row.Line -notmatch 'ridge pos=([-\d.]+),([-\d.]+).*fault=0.*motion=0'){continue}
        $pos=if($Vertical){[double]$Matches[2]}else{[double]$Matches[1]}
        $delta=$target-$pos
        if([Math]::Abs($delta) -lt 0.18){return}
        $ms=[int]([Math]::Abs($delta)*1000/3.4)
        $x=280; $y=1123
        if($Vertical){$y+=160*[Math]::Sign($delta)}else{$x+=160*[Math]::Sign($delta)}
        Invoke-RidgeDevice shell input swipe $x $y $x $y $ms
    }
    throw "Could not reach $target from $row"
}
function Test-RidgeState($label,$pattern){
    Start-Sleep -Milliseconds 750
    foreach($poll in 1..7){
        $row=Read-RidgeLog | Select-String 'ridge pos=' | Select-Object -Last 1
        if($row -and $row.Line -match 'fault=1'){break}
        if($row -and $row.Line -match $pattern -and $row.Line -match 'fault=0'){
            Write-Output "PASS $label $row"
            return
        }
        Start-Sleep -Milliseconds 350
    }
    throw "$label expected $pattern got $row"
}
function Save-RidgeScreen($name){
    & $Adb -s $Serial exec-out screencap -p > "$dir/$name.png"
    Add-Type -AssemblyName System.Drawing
    $b=[Drawing.Bitmap]::FromFile("$dir/$name.png")
    try{$pic=$b.GetThumbnailImage(768,432,$null,[IntPtr]::Zero);$pic.Save("$dir/$name-small.png");$pic.Dispose()}finally{$b.Dispose()}
}
function Close-RidgeText {
    foreach($i in 1,2){Invoke-RidgeDevice shell input tap 1400 1080;Start-Sleep -Milliseconds 150}
}
if((Invoke-RidgeDevice shell wm size|Select-Object -Last 1) -notmatch '(\d+)x(\d+)' -or
   [int]$Matches[1]*9 -ne [int]$Matches[2]*16){throw 'Requires 16:9 landscape'}
$scale=[double]$Matches[2]/1440
Invoke-RidgeDevice shell am start -S -W -n org.local.brook/.BrookActivity | Out-Null
Start-Sleep -Seconds 1
$proc=(Invoke-RidgeDevice shell pidof org.local.brook).Trim()
Invoke-RidgeDevice shell input tap 190 447
Start-Sleep -Milliseconds 540
Test-RidgeState entry 'pos=-4.00,0.00 height=0.00'
Save-RidgeScreen ridge-start
Move-RidgePlayer 0
Test-RidgeState slope 'height=0.[5-9]'
Save-RidgeScreen ridge-bridge
Invoke-RidgeDevice shell input swipe 280 1283 280 1283 650
Test-RidgeState edge ',1\.(0[0-9]|1[01]) height=0\.'
Move-RidgePlayer 0 -Vertical
Move-RidgePlayer 3.74
Invoke-RidgeDevice shell input swipe 440 1123 440 1123 350
Test-RidgeState npc 'pos=3\.(6[6-9]|7[0-5]),.*height=1.40'
Save-RidgeScreen ridge-gate
Invoke-RidgeDevice shell input keyevent KEYCODE_BUTTON_B
Start-Sleep -Milliseconds 930
Test-RidgeState nested 'flag=0 depth=2 line=9'
Invoke-RidgeDevice shell input keyevent KEYCODE_HOME
Start-Sleep -Seconds 1
Invoke-RidgeDevice shell am start -W -n org.local.brook/.BrookActivity | Out-Null
Test-RidgeState resume 'flag=0 depth=2 line=9'
Save-RidgeScreen ridge-talk
Close-RidgeText
Test-RidgeState returned 'flag=1 depth=0 line=0 pc=-1'
Invoke-RidgeDevice shell input tap 2330 840
Test-RidgeState repeat 'flag=1 depth=1 line=8'
Close-RidgeText
Move-RidgePlayer -9.74
Invoke-RidgeDevice shell input swipe 120 1123 120 1123 350
Test-RidgeState dock 'pos=-9\.(6[6-9]|7[0-9]),.*height=0.00'
Save-RidgeScreen ridge-dock
Invoke-RidgeDevice shell input keyevent KEYCODE_BUTTON_B
Start-Sleep -Milliseconds 1400
$log=Read-RidgeLog
$log | Set-Content "$dir/ridge-device.log" -Encoding utf8
if(!($log -match 'terrain ready textures=3') -or !($log -match 'terrain released') -or ($log -match 'fault=1|FATAL EXCEPTION') -or ($log|Select-String 'x='|Select-Object -Last 1).Line -notmatch 'room=0 .*pc=-1 fault=0'){throw 'scene return or GPU lifecycle failed'}
Write-Output 'PASS meadow and GLB release'
