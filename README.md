# Brook 0.7 · Android 原生引擎与 Evolution 资源工具

仓库包含可独立运行的原创演示、C++17 / OpenGL ES 引擎、输入与剧情测试、标准 PSARC 读取和 V2 数据校验工具。默认 APK 运行溪谷演示。蔡斯市数据用于离线验证，完整游戏流程尚未接入。游戏包、导出目录、签名私钥和 SDK 均留在本地。

## 在另一台电脑构建

本次基线使用 Windows x64、PowerShell 7.4+、Node.js 24.14.0、Microsoft OpenJDK 21.0.3、Android SDK Platform 35、Build Tools 35.0.0 和 NDK 21.4.7075529。通过 Android SDK Manager 安装对应版本，设置 JAVA_HOME 和 ANDROID_SDK_ROOT。NDK 默认从 SDK 的 ndk 子目录查找，也可以设置 NDK_ROOT。Git、Node 和 npm 需在 PATH 中。

```powershell
git clone https://github.com/UEOAdora/TitS3rd-Evo-Android.git
Set-Location TitS3rd-Evo-Android
npm ci --ignore-scripts
npm test
./build.ps1
./tools/verify-apk.ps1
```

无资源时 40 项通过，7 项需要 V2 数据的测试跳过。构建输出为 `build/Brook.apk`，包名 org.local.brook，arm64-v8a，最低 API 24。构建脚本自动验证 APK 签名。校验脚本对比默认演示包除 META-INF 外的 23 项 SHA-256。工具链版本变化可能导致差异。每台电脑首次构建会生成独立调试签名，整包哈希会变化，覆盖安装需要相同签名。请妥善保存本地密钥。

可用 `./build.ps1 -SdkRoot D:\Android\Sdk -JavaHome D:\jdk-21` 指定路径。分开安装时另传 -NdkRoot、-Tools（含 aapt2.exe）和 -Platform（android.jar 文件）。雷电需支持 ARM64，按实际 adb 设备号执行以下示例。自动操作脚本要求 2560×1440，建议用独立测试实例。

```powershell
adb devices
adb -s emulator-5554 install -r build/Brook.apk
./tools/test-party7.ps1 -Serial emulator-5554
```

## 换机携带哪份数据

**优先携带完整的 build/readable-assets 文件夹**，根目录应有 runtime-manifest.json、ENGINE_HANDOFF_V2.md 和 test-scene 等。可放在任意位置。执行以下命令就地检查，输入目录保持只读。

```powershell
npm run resources -- "D:\GameData\readable-assets"
```

也可提供同版本、可直接读取的标准 PSARC 1.3/1.4 zlib 文件。将 data.psarc、data0.psarc 放入 resources 目录后执行 `npm run resources`，或传入包含两包的目录。工具按基础目录、P0、P1、Khronos 校验、P2 顺序生成数据，验证通过后移入 build/readable-assets。已有输出时请先将其移到别处，或直接传入该目录验证。仅接受 PSAR 文件头及可读内容，不支持受保护的原始安装包。此次验证使用已有 V2 输出和合成 PSARC 用例，尚未用一对完整的明文包从零重导。

同一版本的预期结果为 47 项测试通过。校验器重新扫描 test-scene 下的 PNG 和 GLB，按相对路径排序，输出汇总 SHA-256。此版本基准为 `707b4087d1cf3eada480806b240d44fe5a9753a09cdf634dad2353a145933223`。JSON 使用关键字段断言，时间戳和绝对路径可能变化。22 个 GLB 中 20 个无错误，ch30900a.glb 和 ef_bird.glb 有已知蒙皮问题。校验通过表示与已知基线相符。

如需测试 V2 帧图集，在本机运行以下命令。它会重建并替换本地 Brook.apk，仅替换演示角色的帧数据。再次执行 ./build.ps1 可恢复默认演示。

```powershell
./build.ps1 -FrameSource "D:\GameData\readable-assets\test-scene\t3100\characters\ch00060"
```

## 交接注意事项

- t3100 地名采用 map-town-mapping.json 的 resolvedTownName。旧 scene-bundle.json 的 townId=1 仍对应错误地名。场景使用 Y 向上、米，脚本位置从毫米换算。
- 6 名真实 NPC 的落地数据已验证。进入剧情前还需补齐 Attr、CharAttr、Global 表达式，核对 system[66] = 26 的启动条件。战斗公式、角色时序与音频解码仍有待验证项，详见本地 remaining-issues.json。
- 资源工具的部分说明与断言按当前中文版本编写，不能直接套用到其他地区或版本。仅在本地使用有权使用的资源，请勿提交含游戏内容的输出。
- third_party/cgltf.h 自带 MIT 声明。glTF 校验使用锁定版本的 Khronos gltf-validator。剧情指令布局参考 Calmare 的 themelios-gamedata，具体参考见工具源码注释。
