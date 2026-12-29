#requires -Version 7.4
param(
 [string]$SdkRoot=$env:ANDROID_SDK_ROOT,
 [string]$NdkRoot=$env:NDK_ROOT,
 [string]$JavaHome=$env:JAVA_HOME,
 [string]$Tools, [string]$Platform, [string]$FrameSource,[switch]$Zeiss,[string]$DistrictRoot
)
$ErrorActionPreference='Stop'
if(!$SdkRoot){$SdkRoot=$env:ANDROID_HOME}
if(!$SdkRoot){$SdkRoot="$env:LOCALAPPDATA\Android\Sdk"}
if(!$Tools){$Tools="$SdkRoot\build-tools\35.0.0"}
if(!$Platform){$Platform="$SdkRoot\platforms\android-35\android.jar"}
if(!$NdkRoot){$NdkRoot="$SdkRoot\ndk\21.4.7075529"}
foreach($f in "$JavaHome\bin\javac.exe","$Tools\aapt2.exe",$Platform,"$NdkRoot\toolchains\llvm\prebuilt\windows-x86_64\bin\aarch64-linux-android24-clang++.cmd"){
 if(!(Test-Path -LiteralPath $f)){throw "Missing prerequisite $f (see README.md)"}
}
$old=$env:NDK_ROOT
$env:NDK_ROOT=(Resolve-Path -LiteralPath $NdkRoot).Path
$JavaHome=(Resolve-Path -LiteralPath $JavaHome).Path
$Platform=(Resolve-Path -LiteralPath $Platform).Path
$Tools=(Resolve-Path -LiteralPath $Tools).Path
if($DistrictRoot){$Zeiss=$true;$DistrictRoot=(Resolve-Path -LiteralPath $DistrictRoot).Path}
if($FrameSource){$FrameSource=(Resolve-Path -LiteralPath $FrameSource).Path}
Push-Location $PSScriptRoot
try {
 & ./tools/build-map.ps1
 & ./tools/package-map.ps1 -JavaHome $JavaHome -Tools $Tools -Platform $Platform -FrameSource $FrameSource -Zeiss:$Zeiss -DistrictRoot $DistrictRoot
} finally { Pop-Location; $env:NDK_ROOT=$old }
