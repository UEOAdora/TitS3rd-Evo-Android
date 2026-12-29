param(
  [string]$Tools="$PSScriptRoot\..\build\android-15",
  [string]$Platform="$PSScriptRoot\..\build\android-35\android.jar",
  [string]$FrameSource="", [switch]$Zeiss, [string]$DistrictRoot,
  [string]$JavaHome=$env:JAVA_HOME
)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
if($FrameSource){$FrameSource=(Resolve-Path -LiteralPath $FrameSource).Path}
Push-Location "$PSScriptRoot\..\build"
try {
  & node --input-type=module -e "import {generate} from '../tools/build-fixture.mjs';generate('fixture');import {generateRidge} from '../tools/compile-ridge.mjs';generateRidge('fixture');import {generateAtlas} from '../tools/atlas-plan.mjs';generateAtlas('fixture',process.argv[1])" "$FrameSource"
  if($LASTEXITCODE){throw 'Failed to build demo assets'}
  $manifest='../native/MapManifest.xml'
  $apk='Brook.apk'
  if($Zeiss){
    if($DistrictRoot){
      & node --input-type=module -e "import {zeiss} from '../tools/zeiss.mjs';import {district} from '../tools/district.mjs';zeiss('readable-assets/test-scene/t3100','zeiss',district(process.argv[1]))" $DistrictRoot
    }else{
    & node --input-type=module -e "import {zeiss} from '../tools/zeiss.mjs';zeiss('readable-assets/test-scene/t3100','zeiss')"
    }
    $apk='Brook-Zeiss.apk'
    $manifest='ZeissManifest.xml'
    (Get-Content ../native/MapManifest.xml -Raw).Replace('package="org.local.brook"','package="org.local.brook.zeiss"').Replace('android:name=".BrookActivity"','android:name="org.local.brook.BrookActivity"').Replace('溪谷漫游','蔡斯市测试') | Set-Content $manifest -Encoding utf8
  }
  $atlasDir=if($Zeiss){'zeiss'}else{'fixture'}
  & "$JavaHome\bin\javac.exe" --release 8 -Xlint:-options -encoding UTF-8 -cp "$Platform" -d . ../native/BrookActivity.java
  & "$JavaHome\bin\java.exe" -cp "$Tools\lib\d8.jar" com.android.tools.r8.D8 --min-api 24 --lib "$Platform" --output . org/local/brook/BrookActivity.class
  & "$Tools\aapt2.exe" link -I "$Platform" --manifest $manifest -o map-unsigned.apk
  & "$Tools\aapt.exe" add map-unsigned.apk classes.dex lib/arm64-v8a/libbrook.so
  $zip=[IO.Compression.ZipFile]::Open("$PWD/map-unsigned.apk",[IO.Compression.ZipArchiveMode]::Update)
  try {
    foreach($name in "meadow.map","lodge.map","bell.story","motion.cfg","beacon.obj","beacon.mtl","inlay.png","scenes.cfg","ridge.glb","ridge.map","ridge.story","ridge.txt"){
      $asset=if($Zeiss -and ($name -like 'ridge.*' -or $name -eq 'scenes.cfg')){"$PWD/zeiss/$name"}elseif($name -in 'bell.story','beacon.obj','ridge.glb','ridge.story','ridge.txt'){"$PWD/fixture/$name"}else{"$PSScriptRoot/../native/assets/game/$name"}
      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$asset,"assets/game/$name")
    }
    if($Zeiss){
      foreach($file in Get-Content zeiss/props.list){
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,"$PWD/zeiss/$file","assets/game/$file")
      }
    }
    foreach($file in 'atlas.motion','atlas.plan'){
      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,"$PWD/$atlasDir/$file","assets/game/$file")
    }
    $frames=Get-Content -LiteralPath "$atlasDir/atlas.plan" | ForEach-Object {($_ -split ' ')[0]} | Sort-Object -Unique
    foreach($file in $frames){
      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,"$PWD/$atlasDir/frames/$file","assets/frames/$file")
    }
    foreach($name in "battle.wav","strike.wav","voice.wav"){
      $path="$PSScriptRoot/../native/assets/audio/$name"
      if(Test-Path -LiteralPath $path){
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$path,"assets/audio/$name",[IO.Compression.CompressionLevel]::NoCompression)
      }
    }
    foreach($root in "demo"){
      $folder="$PSScriptRoot/../native/assets/$root"
      if(Test-Path -LiteralPath $folder){
        foreach($name in "actors.png","lines.txt"){
          [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,"$folder/$name","assets/$root/$name")
        }
      }
    }
  } finally { $zip.Dispose() }
  & "$Tools\zipalign.exe" -f -P 16 4 map-unsigned.apk map-aligned.apk
  if(!(Test-Path pad-debug.p12)){
    & "$JavaHome\bin\keytool.exe" -genkeypair -keystore pad-debug.p12 -storetype PKCS12 -storepass android -alias pad -dname 'CN=Local Pad Test' -keyalg RSA -keysize 2048 -validity 3650
  }
  & "$JavaHome\bin\java.exe" -jar "$Tools\lib\apksigner.jar" sign --ks pad-debug.p12 --ks-pass pass:android --out $apk map-aligned.apk
  & "$JavaHome\bin\java.exe" -jar "$Tools\lib\apksigner.jar" verify --verbose $apk
  & "$Tools\aapt.exe" dump badging $apk | Select-String 'package:|native-code|launchable-activity|sdkVersion'
} finally { Pop-Location }
