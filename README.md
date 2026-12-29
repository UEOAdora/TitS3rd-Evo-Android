# Brook 0.7 · Android 原生引擎与 Evolution 资源工具

仓库包含可独立运行的原创演示、C++17 / OpenGL ES 引擎、输入与剧情测试、标准 PSARC 读取和 V2 数据校验工具。默认 APK 运行溪谷演示。独立测试包可直接进入蔡斯市街区，完整游戏流程尚未接入。游戏包、导出目录、签名私钥和 SDK 均留在本地。

## 从本地换机包恢复

Windows x64 需安装 Git、PowerShell 7.4+、Node.js 24 和 npm。将本地换机包中的两个 tar 文件放在同一空目录。从该目录先克隆再解包。不要在已有开发目录覆盖解包。工具链包超过 4 GiB，移动硬盘请用 NTFS 或 exFAT。

```powershell
git clone https://github.com/UEOAdora/TitS3rd-Evo-Android.git
tar.exe -xf Brook-assets.tar
tar.exe -xf Brook-toolchain.tar
Set-Location TitS3rd-Evo-Android
npm ci --ignore-scripts
npm test
./tools/build-local.ps1 -Zero -District
```

输出为 `build/Brook-Zero.apk` 与 `build/Brook-Zeiss.apk`。只构建第零话时保留 -Zero 即可。资源包恢复仓库内的 `build/readable-assets` 和仓库旁的 `unpacked/data/data_3rd`。工具链包恢复仓库旁的 `.toolchain`。这两个包只在本地保存。当前构建无需 data0。模拟器与 adb 另装。若要覆盖原安装，请在首次构建前单独安全迁移仓库内的 `build/pad-debug.p12`。模拟器存档需另行迁移。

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

未提供本地资源时，相关集成测试会跳过。构建输出为 `build/Brook.apk`，包名 org.local.brook，arm64-v8a，最低 API 24。构建脚本自动验证 APK 签名。校验脚本对比默认演示包除 META-INF 外的 23 项 SHA-256。该清单保留 0.7 原始版本基准，修改原生 VM 后 libbrook.so 的哈希会变化。工具链版本变化也可能导致差异。每台电脑首次构建会生成独立调试签名，整包哈希会变化，覆盖安装需要相同签名。请妥善保存本地密钥。

可用 `./build.ps1 -SdkRoot D:\Android\Sdk -JavaHome D:\jdk-21` 指定路径。分开安装时另传 -NdkRoot、-Tools（含 aapt2.exe）和 -Platform（android.jar 文件）。雷电需支持 ARM64，按实际 adb 设备号执行以下示例。test-ridge.ps1 和 test-zeiss.ps1 支持 16:9 横屏，其余自动操作脚本要求 2560×1440，建议用独立测试实例。

```powershell
adb devices
adb -s emulator-5554 install -r build/Brook.apk
./tools/test-party7.ps1 -Serial emulator-5554
```

## 换机携带哪份数据

**单独校验 V2 时可使用完整的 build/readable-assets 文件夹**，根目录应有 runtime-manifest.json、ENGINE_HANDOFF_V2.md 和 test-scene 等。可放在任意位置。执行以下命令就地检查，输入目录保持只读。

```powershell
npm run resources -- "D:\GameData\readable-assets"
```

也可提供同版本、可直接读取的标准 PSARC 1.3/1.4 zlib 文件。将 data.psarc、data0.psarc 放入 resources 目录后执行 `npm run resources`，或传入包含两包的目录。工具按基础目录、P0、P1、Khronos 校验、P2 顺序生成数据，验证通过后移入 build/readable-assets。已有输出时请先将其移到别处，或直接传入该目录验证。仅接受 PSAR 文件头及可读内容，不支持受保护的原始安装包。此次验证使用已有 V2 输出和合成 PSARC 用例，尚未用一对完整的明文包从零重导。

本地资源齐全时还会运行街区模型与门口配对测试。校验器重新扫描 test-scene 下的 PNG 和 GLB，按相对路径排序，输出汇总 SHA-256。此版本基准为 `707b4087d1cf3eada480806b240d44fe5a9753a09cdf634dad2353a145933223`。JSON 使用关键字段断言，时间戳和绝对路径可能变化。22 个 GLB 中 20 个无错误，ch30900a.glb 和 ef_bird.glb 有已知蒙皮问题。校验通过表示与已知基线相符。

如需测试 V2 帧图集，在本机运行以下命令。它会重建并替换本地 Brook.apk，仅替换演示角色的帧数据。再次执行 ./build.ps1 可恢复默认演示。

```powershell
./build.ps1 -FrameSource "D:\GameData\readable-assets\test-scene\t3100\characters\ch00060"
```

## 第零话剧情试玩

独立包 `org.local.brook.zero` 使用本地已展开资源。构建需要 PowerShell 7.3+、Node 24、JDK、Android 构建工具及 V2 的 `build/readable-assets/battle-database.json`。默认路径见 `tools/build-zero.ps1`。从仓库根目录运行

```powershell
./tools/build-zero.ps1 -Root ../unpacked/data/data_3rd
adb -s emulator-5554 install -r build/Brook-Zero.apk
adb -s emulator-5554 shell am start -n org.local.brook.zero/.ChapterActivity
```

- 轻触推进对话。舞会上点地面移动，点宾客交谈，点右下角离开。专属房间中点问号走近调查，再点“是”操作开关。战斗中按回合选择攻击、战技、防御或回复药。战败可重试。
- 自动保存当前事件、机关和战斗数值。右上角可回顾、手动存读档、重新开始。重开会保留一个手动档。探索时的临时站位、宾客对话进度不保存。
- `tools/chapter-zero.mjs` 以本地 t0001_4 中第零话两段事件菜单为范围，人工编排 27 段，收录 631 条主线消息，结束于 u7004。部分说话人根据上下文补全。跳过分支、重复台词和绝大多数可选对话。地图使用 IT3 固定机位离线渲染，两个探索场景用手工划定的可行走范围。
- 此包用独立 Java 运行时验证流程。战斗取用脚本编号和数据库中的敌人生命值，阵容、技能、伤害与行动顺序为简化规则。尚未连接 C++ 实时地图、完整原作指令、队伍装备、过场动画、语音和音乐。第一话未开放。
- 构建时运行 `native/ChapterTest.java`，检查两张探索图、读档、陷阱、错误密码、战败重试和章节终点。用 `node --test tools/chapter-zero.test.mjs` 核对消息与战斗。含本地资源的 APK 仅供本机测试。

## 蔡斯市本地测试包

把已验证的 V2 数据放在 build/readable-assets，使用同一套 Android 构建环境。测试包使用独立包名 org.local.brook.zeiss 和独立存档，原 Brook.apk 保留。

```powershell
./build.ps1 -Zeiss
adb -s emulator-5554 install -r build/Brook-Zeiss.apk
./tools/test-zeiss.ps1 -Serial emulator-5554
```

启动后在科奇莫爷爷旁边。左下摇杆移动，右侧按钮对话或调查。左上“下一处”在 6 名居民和时钟铭牌之间循环定位。“返回”进入溪谷，点“蔡斯市”可再次进入。自动测试使用 16:9 横屏，会重启测试包并把截图及日志写到 build 下。

测试包以 ch00060 作为可控角色，采用 64 帧方向图集和 6 张居民静态站姿。tools/zeiss.mjs 读取 t3100 的主模型、地面、楼梯、墙体、角色及中文文本，仅在输出副本中消除模型根节点多余的 Y/Z 交换。地图使用 308 个可走三角面和 703 个墙面三角形，在角色脚上方 0.45 米处做墙体截面检测。局部遮挡通过前景裁切处理。

预览固定 system[66] = 26，按旗标 12165 已开启的条件提取函数 4 至 9 的初次与重复对话，以及函数 18 的铭牌文本。旗标 2 至 6 映射到演示存档变量 7 至 11。库诺和莫妮卡共享旗标 4。

### 市街设施与路口

- “扶梯”在上下行通道间切换。17 份物件 GLB 共实例化 25 件，包含门、招牌、两条扶梯。只播放扶梯的平移关键帧。参照函数 15，物件 14 正放，16 倒放。输送速度由每 40 帧平移 0.5 米、每秒 30 帧推算，未与原作实机比对。
- “城门”在南门与东门前定位。继续向南或向东走进触发区，分别执行函数 16 和 17 的文本分支，结束后向城内退回 1.5 米。两个门的访问标记分别保存在变量 12、13。
- “路口”轮流定位到 18 个入口附近，点“查看”显示目的地。提示文字由测试包生成。打包时检查 7 张相邻地图的入口索引、位置和回程标记。V2 的 t3100-neighbors 只有 JSON，缺少邻接地图的模型、碰撞与完整场景脚本，仅使用 V2 时不能进入。
- 运行 `./tools/test-zeiss.ps1 -FacilitiesOnly` 可单独复测以上三项，完整测试还会检查原有居民、铭牌与溪谷往返。

### 多地图测试包

在 V2 的基础上，指定本地已展开的 `data_3rd` 目录，可用同一包名构建多地图版本。下列命令从仓库根目录运行。

```powershell
./build.ps1 -DistrictRoot ../unpacked/data/data_3rd
adb -s emulator-5554 install -r build/Brook-Zeiss.apk
./tools/test-district.ps1
node --test tools/district.test.mjs
```

点“路口”选择入口，再点“进入”。市街区的 18 个入口连通 7 张地图（t3101、t3110、t3120、t3130 至 t3133）。部分地图含多个房间，界面按区域显示名称。“下一处”定位居民，“出口”定位回程门，“回市街”直接回到来时的入口。工房区扶梯的正常出口和快捷返回落点不同。

新增 23 名有对话的居民，按章节状态 26 筛选。存档保留入口和对话标记。设备测试覆盖 18 组往返。原生测试 `native/district_test.cpp` 从当前目录下的 `assets/game` 读取测试包数据，用独立测试存档检查场景释放后读档、返回和重复交谈。

尚未执行完整原作脚本，语音和大部分物件动画未接入。请仅在本地使用含资源的测试包。

## 交接注意事项

- t3100 地名采用 map-town-mapping.json 的 resolvedTownName。旧 scene-bundle.json 的 townId=1 仍对应错误地名。场景使用 Y 向上、米，脚本位置从毫米换算。
- 6 名真实 NPC 的落地数据已验证。剧情编译器和原生 VM 已支持 Attr、CharAttr、Global 读取。native/eval_test.cpp 用合成状态验证 system[66] = 26 的分支。蔡斯市预览已接入 6 名 NPC 的可见条件与对话标记。通用属性写入、完整剧情状态和跨场景持久化仍待实现。战斗公式、角色时序与音频解码仍有待验证项，详见本地 remaining-issues.json。
- 资源工具的部分说明与断言按当前中文版本编写，不能直接套用到其他地区或版本。仅在本地使用有权使用的资源，请勿提交含游戏内容的输出。
- third_party/cgltf.h 自带 MIT 声明。glTF 校验使用锁定版本的 Khronos gltf-validator。剧情指令布局参考 Calmare 的 themelios-gamedata，具体参考见工具源码注释。
