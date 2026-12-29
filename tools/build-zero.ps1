param(
  [string]$Root="$PSScriptRoot/../../unpacked/data/data_3rd",
  [string]$JavaHome="$PSScriptRoot/../../.toolchain/jdk-21.0.13.1+2",
  [string]$Tools="$PSScriptRoot/../../.toolchain/android-15",
  [string]$Platform="$PSScriptRoot/../../.toolchain/android-35/android.jar"
)
# PowerShell 7.3+ with Android SDK build tools and the local signing key
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
$Root=(Resolve-Path $Root).Path
$jdk=(Resolve-Path $JavaHome).Path
$Tools=(Resolve-Path $Tools).Path
$Platform=(Resolve-Path $Platform).Path
Push-Location "$PSScriptRoot/.."
try {
  $dest='build/zero'
  & node --input-type=module -e "import {generate} from './tools/chapter-zero.mjs';generate(process.argv[1],'build/readable-assets/battle-database.json','build/zero/assets')" $Root
  & "$jdk/bin/javac.exe" --release 8 -Xlint:-options -encoding UTF-8 -cp $Platform -d $dest native/ChapterActivity.java native/ChapterState.java native/Walk.java
  & "$jdk/bin/javac.exe" --release 8 -Xlint:-options -encoding UTF-8 -d build/zero-tests native/ChapterTest.java native/ChapterState.java native/Walk.java
  & "$jdk/bin/java.exe" -ea -cp build/zero-tests org.local.brook.zero.ChapterTest "$dest/assets/story.tsv"
  $classes=Get-ChildItem "$dest/org/local/brook/zero/*.class" | ForEach-Object FullName
  & "$jdk/bin/java.exe" -cp "$Tools/lib/d8.jar" com.android.tools.r8.D8 --min-api 24 --lib $Platform --output $dest $classes
  & "$Tools/aapt2.exe" link -I $Platform --manifest native/ChapterManifest.xml -A "$dest/assets" -o "$dest/unsigned.apk"
  $zip=[IO.Compression.ZipFile]::Open("$PWD/$dest/unsigned.apk",[IO.Compression.ZipArchiveMode]::Update)
  try {
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,"$PWD/$dest/classes.dex","classes.dex")
  } finally { $zip.Dispose() }
  & "$Tools/zipalign.exe" -f -P 16 4 "$dest/unsigned.apk" "$dest/aligned.apk"
  if(!(Test-Path build/pad-debug.p12)){
    & "$jdk/bin/keytool.exe" -genkeypair -keystore build/pad-debug.p12 -storetype PKCS12 -storepass android -alias pad -dname 'CN=Local Pad Test' -keyalg RSA -keysize 2048 -validity 3650
  }
  & "$jdk/bin/java.exe" -jar "$Tools/lib/apksigner.jar" sign --ks build/pad-debug.p12 --ks-pass pass:android --out build/Brook-Zero.apk "$dest/aligned.apk"
  & "$jdk/bin/java.exe" -jar "$Tools/lib/apksigner.jar" verify --verbose build/Brook-Zero.apk
} finally { Pop-Location }
