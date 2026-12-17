# 热量日记 · Calorie Diary

用 **Tauri 2 + React + TypeScript + Rust + SQLite** 做的本地饮食热量记录 App，以 Android 为主目标，同时可以在 Windows 桌面上运行调试。

## 功能

- **今日记录**：按天、按餐次（早餐 / 午餐 / 晚餐 / 加餐）记录吃过的食材与克数，自动按「大卡 / 100 克」折算热量；进度环对照每日目标；可切换任意历史日期补记；点记录可改份量、餐次、日期或删除。
- **食材热量库**：内置 12 个分类、139 种常见食材（热量单位为 **大卡 / 100 克可食部**，参考《中国食物成分表》与 USDA，为常见参考值）。
  - 支持按名称或标签搜索、按分类筛选、按标签筛选；列表按你的使用频次排序。
  - 可新建 / 编辑 / 删除食材：名称、分类、热量、蛋白质 / 脂肪 / 碳水（选填）、标签、备注。
  - 标签自由增删，带已有标签快捷建议。
  - 分类管理：新增、重命名、删除（删除分类时食材移到「未分类」）。
  - 记录时搜不到食材可以直接「新建食材」，创建后立刻进入份量录入。
- **分析**：周 / 月 / 年切换与翻页。
  - 总摄入、记录日均、记录天数、达标天数（未超目标）、超标天数。
  - 柱状趋势图：点按 / 悬停柱子看当天（当月）明细；超出目标的柱子标红并带图例；虚线为目标参考线；可切换成表格「明细」。
  - **分类构成**、**标签构成**（按食材分类 / 标签统计热量与占比；多标签食材各标签都计入，故占比之和可能超过 100%；未打标签的会单列），以及**食材排行**（前 10）。
- **设置**：每日热量目标（预设或自定义）、恢复内置食材、数据说明。
- 自带浅色 / 深色主题（跟随系统）。
- 数据完全本地存储（SQLite），不联网、不上传。

## 技术架构

| 层 | 技术 |
|---|---|
| 前端 | React 19 + TypeScript + Vite 8 + lucide-react；图表为自绘 SVG / CSS，无图表库 |
| 后端 | Rust（Tauri 2）+ rusqlite（bundled SQLite）+ chrono |
| 存储 | `app_data_dir()/calorie.db`（Android 为应用私有目录） |

**设计要点**

- 业务逻辑集中在 Rust 命令层（`src-tauri/src/commands.rs`），命令为薄封装，核心函数带单元测试（`src-tauri/src/lib.rs`，`cargo test` 共 8 个用例覆盖种子数据、搜索转义、食材/分类/记录 CRUD、食材软删除、校验、周/月/年分析与分类/标签/未打标签统计、恢复内置食材）。
- 记录表保存食材快照（名称、当时热量）作为兜底；读取时优先按当前食材数据实时换算，所以**修正食材热量会同步修正历史记录**。
- 删除被记录过的食材采用软删除（`archived=1`）：食材库不再显示，但历史记录及分类 / 标签分析仍可统计；没被引用过的直接物理删除。「恢复内置食材」可把删除或归档的内置食材找回来。

数据库表：`categories`、`foods`（含 `archived`、`builtin`）、`food_tags`、`logs`、`settings`。

## 目录结构

```
calorie-diary/
├─ src/                       # React 前端
│  ├─ api.ts                  # Tauri command 类型与封装
│  ├─ pages/                  # 今日 / 食材库 / 分析 / 设置
│  ├─ components/             # Sheet、趋势图、构成条、食材/分类编辑等
│  ├─ lib/                    # 日期、数字格式化
│  └─ styles.css              # 设计变量（含深色主题）与全部样式
├─ src-tauri/
│  ├─ src/
│  │  ├─ lib.rs               # Tauri 入口、状态管理、单元测试
│  │  ├─ commands.rs          # 所有 command 与核心逻辑
│  │  ├─ db.rs                # 建表、种子数据、恢复内置食材
│  │  ├─ seed.rs              # 内置分类与 139 种食材数据
│  │  └─ models.rs            # 序列化结构
│  ├─ gen/android/            # Tauri 生成的 Android Studio 工程（已做少量定制）
│  ├─ tauri.conf.json
│  └─ Cargo.toml
├─ scripts/make_icon.py       # 生成应用图标
└─ README.md
```

## 开发与测试

```bash
npm install
npm run tauri dev          # 桌面端调试（热更新）
npm run build              # tsc + vite 构建前端

cd src-tauri
cargo test                 # Rust 后端单元测试
```

## Android 构建

前置环境（本机已装好，位置见下）：

- Rust Android 目标：`aarch64-linux-android`、`armv7-linux-androideabi`、`x86_64-linux-android`、`i686-linux-android`
- Android SDK：`platforms;android-37.0`、`build-tools;37.0.0`、`platform-tools`，以及 NDK `27.2.12479018`
- JDK 17（Gradle 需要；系统里的 Java 25 不适合）

本机环境变量参考：

```bash
export ANDROID_HOME="C:\\Users\\16ULTRA\\AppData\\Local\\Android\\Sdk"
export NDK_HOME="C:\\Users\\16ULTRA\\AppData\\Local\\Android\\Sdk\\ndk\\27.2.12479018"
export JAVA_HOME="C:\\Users\\16ULTRA\\Tools\\jdk-17"
export PATH="/c/Users/16ULTRA/Tools/jdk-17/bin:$PATH"
```

构建（aarch64，即主流 64 位安卓手机）：

```bash
npx tauri android build --apk --target aarch64
```

产物在：

```
src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk
```

已构建好的 v1.0.0 签名 APK 见 GitHub Releases 页面（附件 `CalorieDiary-v1.0.0-arm64.apk`）。

安装到手机（开启 USB 调试后）：`adb install -r <apk路径>`，或把 APK 发到手机上直接点击安装。

### Release 签名

- 本机已生成发布密钥 `src-tauri/gen/android/app/keystore/calorie-diary-release.jks`（alias：`calorie-diary`），
  密码等信息在同目录上一级的 `keystore.properties`（两者都已加入 `.gitignore`，请妥善保管，丢失后无法覆盖升级已安装的版本，只能卸载重装）。
- `app/build.gradle.kts` 检测到 `keystore.properties` 时会自动给 release 包签名；删掉该文件则输出未签名 APK。
- 只构建了 `aarch64`（主流 64 位手机）；如需兼容 32 位老机型，可加 `--target armv7`（或同时传多个 target）。

> 生成工程里的仓库配置加了阿里云 Maven 镜像（`gen/android/build.gradle.kts`、`buildSrc/build.gradle.kts`），国内下载依赖更稳；首次构建时 Gradle 发行包已放在 `~/.gradle/wrapper/dists` 缓存中。

### Android 工程定制点

- `app/src/main/AndroidManifest.xml`：`android:windowSoftInputMode="adjustResize"`，让软键盘弹出时缩小 WebView。
- `app/src/main/java/com/caloriediary/app/MainActivity.kt`：`enableEdgeToEdge()` 后按系统栏 + 输入法 insets 给根视图加 padding，避免全面屏手势/状态栏/键盘遮挡界面（Android WebView 对 CSS `env(safe-area-inset-*)` 支持不可靠）。
- `app/src/main/res/values/strings.xml`：应用名「热量日记」。

## 内置数据说明

内置食材热量与营养素为每 100 克可食部的常见参考值，用于日常估算，不构成医学或营养处方；可在食材库中随时修改或添加自己的数据。

## 后续可扩展

- 数据备份 / 导出导入（JSON / CSV）
- 份量常用单位（如「1 个鸡蛋 ≈ 50 克」）
- 营养素（蛋白 / 脂肪 / 碳水）目标与趋势
- 桌面端打包安装程序（`npx tauri build`）
