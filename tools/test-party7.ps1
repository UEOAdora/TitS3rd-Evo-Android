param($Adb='adb',$Serial='emulator-5554')
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
$dir=Join-Path $PSScriptRoot '../build'
function Invoke-BrookParty {& $Adb -s $Serial @args}
function Save-PartyScreen($n){
    & $Adb -s $Serial exec-out screencap -p > "$dir/$n.png"
    Add-Type -AssemblyName System.Drawing
    $b=[Drawing.Bitmap]::FromFile("$dir/$n.png")
    try{$small=$b.GetThumbnailImage(768,432,$null,[IntPtr]::Zero);$small.Save("$dir/$n-small.png");$small.Dispose()}finally{$b.Dispose()}
}
if((Invoke-BrookParty shell wm size|Select-Object -Last 1) -notmatch '2560x1440'){throw 'Requires 2560x1440'}
Invoke-BrookParty shell am start -S -W -n org.local.brook/.BrookActivity|Out-Null
Start-Sleep -Seconds 1
$proc=(Invoke-BrookParty shell pidof org.local.brook).Trim()
Invoke-BrookParty shell input tap 190 447
Start-Sleep -Milliseconds 1300
Save-PartyScreen west7
Invoke-BrookParty shell input swipe 280 1283 280 1283 760
Invoke-BrookParty shell input swipe 440 1123 440 1123 1390
Invoke-BrookParty shell input swipe 280 963 280 963 745
Start-Sleep -Milliseconds 780
Save-PartyScreen lower7
Invoke-BrookParty shell input tap 190 447
Start-Sleep -Seconds 1
Invoke-BrookParty shell input keyevent KEYCODE_BUTTON_THUMBL
Start-Sleep -Seconds 1
Invoke-BrookParty shell input gamepad keycombination -t 970 KEYCODE_DPAD_RIGHT KEYCODE_BUTTON_A
Invoke-BrookParty shell input tap 190 447
Start-Sleep -Seconds 1
Invoke-BrookParty shell input tap 482 448
Start-Sleep -Milliseconds 2500
Invoke-BrookParty shell input keyevent KEYCODE_BUTTON_R1
Start-Sleep -Seconds 1
Save-PartyScreen party7
foreach($i in 1..3){
    Invoke-BrookParty shell input tap 1280 1190
    Start-Sleep -Milliseconds 3750
}
Save-PartyScreen finish7
Invoke-BrookParty shell input tap 1200 760
Start-Sleep -Milliseconds 1200
$log=Invoke-BrookParty logcat -d "--pid=$proc" -s Brook:I AndroidRuntime:E
$log | Set-Content "$dir/party7.log" -Encoding utf8
foreach($pattern in 'atlas frames=80','stream ready scene=2 .*rigs=1','pos=0\.\d+,[-]?0\.\d+ height=-1.14','motion=2','squad lock=12','squad lock=4','bow=18 heal=22 slow=2','phase=4 .*foe=0 .*other=0','beacon released'){
    if(!($log -match $pattern)){throw "Expected $pattern"}
    Write-Output "PASS $pattern"
}
if(($log -match 'terrain ready textures=3').Count -ne 2 -or ($log -match 'stream ready scene=').Count -ne 1 -or ($log -match 'fault=1|FATAL EXCEPTION|stream failed')){throw 'resource lifecycle failed'}
Write-Output 'PASS two GPU uploads, one background GLB load'
