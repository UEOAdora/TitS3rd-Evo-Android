#requires -Version 7.4
param([switch]$Zeiss,[switch]$District,[switch]$Zero)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
$tc="$PSScriptRoot/../../.toolchain"
$ndk="$tc/android-ndk-r21e"
Push-Location "$PSScriptRoot/.."
try {
    if($Zero){ & ./tools/build-zero.ps1 }
    if($District -or $Zeiss -or !$Zero){
        $root=if($District){"../unpacked/data/data_3rd"}else{""}
        & ./build.ps1 -DistrictRoot $root -Zeiss:$Zeiss -JavaHome "$tc/jdk-21.0.13.1+2" -NdkRoot $ndk -Tools "$tc/android-15" -Platform "$tc/android-35/android.jar"
        & "$ndk/toolchains/llvm/prebuilt/windows-x86_64/bin/x86_64-linux-android24-clang++.cmd" -std=c++17 -static-libstdc++ native/eval_test.cpp -o build/eval_test
    }
} finally { Pop-Location }
