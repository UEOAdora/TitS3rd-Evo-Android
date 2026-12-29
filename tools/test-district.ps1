param([string]$Serial='emulator-5554')
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
function Invoke-DistrictAdb { & adb -s $Serial @args }
$pkg='org.local.brook.zeiss'
$dir=Join-Path $PSScriptRoot '../build'
if((Invoke-DistrictAdb shell wm size|Select-Object -Last 1) -notmatch '(\d+)x(\d+)' -or [int]$Matches[1]*9 -ne [int]$Matches[2]*16){throw 'Requires landscape 16:9'}
$scale=[double]$Matches[2]/540
function Send-DistrictTap($x,$y){
    Invoke-DistrictAdb shell input tap ([int]($x*$scale)) ([int]($y*$scale))
}
Invoke-DistrictAdb shell am start -S -W -n "$pkg/org.local.brook.BrookActivity" | Out-Null
Start-Sleep -Seconds 2
$proc=(Invoke-DistrictAdb shell pidof $pkg).Trim()
$log="$dir/district-device.log"
"Test PID $proc" | Set-Content $log
function Wait-District($pattern){
    foreach($i in 1..16){
        Start-Sleep -Milliseconds 220
        $rows=Invoke-DistrictAdb logcat -d "--pid=$proc" -s Brook:I AndroidRuntime:E
        $failure=$rows | Select-String 'stream failed|fault=1|FATAL EXCEPTION|swap failed' | Select-Object -Last 1
        if($failure){throw $failure}
        $row=$rows | Select-String 'district scene=' | Select-Object -Last 1
        if($row -and $row.Line -match $pattern -and $row.Line.Contains('pc=-1 fault=0')){
            Add-Content $log $row.Line
            return
        }
    }
    throw "Expected $pattern got $row"
}
Wait-District 'scene=2 via=0 '
foreach($k in @(2)+(4..20)){
    $scene=if($k -in 2,20){3}elseif($k -le 8){4}elseif($k -eq 9){6}elseif($k -le 13){5}elseif($k -le 16){7}elseif($k -eq 17){8}else{9}
    Send-DistrictTap 181 122
    Wait-District "scene=2 .*target=route$k "
    Send-DistrictTap 874 315
    Wait-District "scene=$scene via=$k "
    & adb -s $Serial exec-out screencap -p > "$dir/district-$k.png"
    if($scene -eq 3){Send-DistrictTap 74 174}else{
        Wait-District "target=back$k "
        Send-DistrictTap 874 315
    }
    Wait-District "scene=2 via=$k .*target=route$k "
    "PASS route $k scene $scene"
}
