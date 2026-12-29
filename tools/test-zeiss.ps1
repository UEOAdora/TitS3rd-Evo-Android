param($Serial='emulator-5554',[switch]$FacilitiesOnly)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
function Invoke-ZeissAdb { & adb -s $Serial @args }
$dir=Join-Path $PSScriptRoot '../build'
$pkg='org.local.brook.zeiss'
if((Invoke-ZeissAdb shell wm size|Select-Object -Last 1) -notmatch '(\d+)x(\d+)' -or
   [int]$Matches[1]*9 -ne [int]$Matches[2]*16){throw 'Requires landscape 16:9'}
$scale=[double]$Matches[2]/540
function Send-ZeissTap($x,$y){
    Invoke-ZeissAdb shell input tap ([int]($x*$scale)) ([int]($y*$scale))
}
Invoke-ZeissAdb shell am start -S -W -n "$pkg/org.local.brook.BrookActivity" | Out-Null
Start-Sleep -Seconds 2
$proc=(Invoke-ZeissAdb shell pidof $pkg).Trim()
function Read-ZeissLog { Invoke-ZeissAdb logcat -d "--pid=$proc" -s Brook:I AndroidRuntime:E }
$history=[Collections.Generic.List[string]]::new()
function Save-ZeissLog {
    $rows=Read-ZeissLog
    $last=if($history.Count){[array]::LastIndexOf($rows,$history[$history.Count-1])}else{-1}
    for($i=$last+1;$i -lt $rows.Count;$i++){$history.Add($rows[$i])}
}
Save-ZeissLog
function Assert-ZeissState($name,$line){
    foreach($i in 1..10){
        Start-Sleep -Milliseconds 250
        $row=Read-ZeissLog | Select-String 'zeiss episode=' | Select-Object -Last 1
        if($row -and $row.Line.Contains("episode=26 target=$name line=$line fault=0")){return}
    }
    throw "Expected $name line $line, got $row"
}
function Test-ZeissTalk($name,$first,$last){
    Assert-ZeissState $name 0
    Send-ZeissTap 874 315
    foreach($n in $first..$last){
        Assert-ZeissState $name $n
        if($n -eq $first){
            Start-Sleep -Milliseconds 1200
            & adb -s $Serial exec-out screencap -p > "$dir/zeiss-$name-$first.png"
        }
        # Two taps can skip a line that has already finished rendering. Observe the VM first.
        foreach($tap in 1..3){
            Send-ZeissTap 470 445
            Start-Sleep -Milliseconds 650
            $row=Read-ZeissLog | Select-String 'zeiss episode=' | Select-Object -Last 1
            if($row.Line -notmatch " line=$n "){break}
        }
    }
    Assert-ZeissState $name 0
    Save-ZeissLog
    "PASS $name $first..$last"
}
if(!$FacilitiesOnly){
Test-ZeissTalk talk24 35 38
Test-ZeissTalk talk24 39 40
foreach($case in @(@('talk25',41,43),@('plaque',46,46),@('talk20',8,11),@('talk21',15,18),@('talk22',21,25),@('talk23',33,34))){
    Send-ZeissTap 74 122
    Test-ZeissTalk @case
}
Send-ZeissTap 74 174
Start-Sleep -Seconds 2
if(!(Read-ZeissLog -match 'terrain released')){throw 'Scene not released'}
Send-ZeissTap 74 174
Start-Sleep -Seconds 2
Assert-ZeissState talk24 0
Test-ZeissTalk talk24 39 40
Invoke-ZeissAdb shell input swipe ([int](165*$scale)) ([int](421*$scale)) ([int](165*$scale)) ([int](421*$scale)) 650
Start-Sleep -Seconds 1
Save-ZeissLog
$log=$history.ToArray()
$log | Set-Content "$dir/zeiss-device.log"
$motion=$log | Select-String 'x=([\d.-]+) z=([\d.-]+) dist=([\d.]+) fps=' | Select-Object -Last 1
if(!$motion -or [double]$motion.Matches[0].Groups[3].Value -le 0 -or
   [double]$motion.Matches[0].Groups[1].Value -le 36.68){throw 'No eastward movement detected'}
if($log -match 'fault=1|FATAL EXCEPTION|stream failed|missing dialogue' -or !($log -match 'triangles=31962 surfaces=308 textures=50')){throw 'Scene regression'}
'PASS round trip and retained dialogue flags'
}

function Read-ZeissPosition {
    $sample=Read-ZeissLog | Select-String 'ridge pos=([-\d.]+),([-\d.]+) height=([-\d.]+)' | Select-Object -Last 1
    if(!$sample){throw 'Missing player position'}
    $g=$sample.Matches[0].Groups
    return [pscustomobject]@{x=[double]$g[1].Value;z=[double]$g[2].Value;y=[double]$g[3].Value}
}
if(!($history -match 'city props=25 routes=18 gates=2 animated=74')){throw 'Missing city data'}
foreach($direction in 1,-1){
    Send-ZeissTap 181 174
    Start-Sleep -Milliseconds 1100
    $before=Read-ZeissPosition
    Start-Sleep -Milliseconds 2200
    $after=Read-ZeissPosition
    if(($before.x-$after.x)*$direction -le .1 -or ($after.y-$before.y)*$direction -le .05){
        throw "Escalator $direction did not carry the player: $before -> $after"
    }
    "PASS escalator $direction $before -> $after"
    & adb -s $Serial exec-out screencap -p > "$dir/zeiss-escalator-$direction.png"
}
Save-ZeissLog
foreach($gate in 0,1){
    Send-ZeissTap 287 122
    Start-Sleep -Milliseconds 900
    $axis=if($gate){'x'}else{'z'}
    $u=[int]($scale*(105+60*$gate))
    $v=[int]($scale*(481-60*$gate))
    foreach($repeat in 0,1){
        Invoke-ZeissAdb shell input swipe $u $v $u $v 1350
        $line=47+2*$gate+$repeat
        Assert-ZeissState none $line
        $before=Read-ZeissPosition
        Start-Sleep -Seconds 2
        & adb -s $Serial exec-out screencap -p > "$dir/zeiss-gate-$line.png"
        Send-ZeissTap 470 445
        Start-Sleep -Milliseconds 1500
        Assert-ZeissState none 0
        $after=Read-ZeissPosition
        if([Math]::Abs(($before.$axis-$after.$axis)-1.5) -gt .05){throw "Retreat $before -> $after"}
        "PASS gate $gate line $line $before -> $after"
    }
    Save-ZeissLog
}
foreach($id in @(2)+(4..20)){
    Send-ZeissTap 181 122
    Assert-ZeissState "route$id" 0
    if($id -eq 4 -and !($history -match 'content maps=10 ')){
        Test-ZeissTalk route4 52 52
    }
    "PASS route$id"
}
Save-ZeissLog
$history | Set-Content "$dir/zeiss-facilities.log"
if($history -match 'fault=1|FATAL EXCEPTION|stream failed|missing dialogue'){throw 'Facility regression'}
'PASS city facilities'
