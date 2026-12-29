$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot\..
$bin="$env:NDK_ROOT\toolchains\llvm\prebuilt\windows-x86_64\bin"
$glue="$env:NDK_ROOT\sources\android\native_app_glue"
New-Item -ItemType Directory -Force build\lib\arm64-v8a | Out-Null
& "$bin\aarch64-linux-android24-clang.cmd" -fPIC -O2 -c "$glue\android_native_app_glue.c" -o build/glue.o
if($LASTEXITCODE){throw 'Glue compilation failed'}
& "$bin\aarch64-linux-android24-clang++.cmd" -std=c++17 -Wall -O2 -fPIC -shared -static-libstdc++ "-Wl,--no-undefined" "-Wl,-z,max-page-size=16384" "-I$glue" native/map.cpp -lEGL -lGLESv3 build/glue.o -landroid -llog -o build/lib/arm64-v8a/libbrook.so
if($LASTEXITCODE){throw 'Native compilation failed'}
