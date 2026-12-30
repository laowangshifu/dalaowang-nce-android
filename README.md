# 大老王新概念英语（第一册 / 第二册）离线学习 App —— 源码

> ## ⚠️ 来源与版权声明（请先读这一段）
>
> 本项目**不是原创内容项目**，只是把网络上现成的《新概念英语》学习资源整理、打包并**编译成 Android App 离线学习外壳**，方便自己在手机 / 平板上背单词、听课文、做练习。
>
> ### 参考与资源来源（两个主要项目）
>
> 1. **夸克英语（ncego.com）** —— 最主要的资源来源：课程目录、词汇、讲义笔记、学习指南、语法标注、部分课文数据等，均抓取自其《新概念英语》第一册 / 第二册公开页面：
>    - 第一册：<https://www.ncego.com/books/nce1>
>    - 第二册：<https://www.ncego.com/books/nce2>
> 2. **听页 Tingye（GitHub：`sonhandle235-ai/tingye`）** —— 第一册的逐句练习、剑桥练习、一课一练、语法专项、口语陪练等练习数据与交互逻辑，来自该公开 GitHub 仓库：
>    - 仓库地址：<https://github.com/sonhandle235-ai/tingye>
>
> 除此之外，双语课文 / 逐句字幕 / 音频还使用了网络公开流传的《新概念英语 1-4》课件 JSON 包（audio 地址指向 courseband.com）。
>
> **以上所有内容资源（课文、译文、逐句字幕、音频、讲义笔记、词汇、练习题、插图等）的版权均归原作者、原出版方（外语教学与研究出版社 / 培生教育等）及原资源整理者所有。本项目不是这些内容的原作者，也不拥有任何内容版权。**
>
> - 本仓库公开的只是 **App 外壳代码（Java + HTML/CSS/JS）、构建脚本与资源目录结构**，仅供个人学习、交流与技术参考，**不得用于任何商业用途**。
> - **如权利人或任何方认为本仓库内容不妥，请在 GitHub Issues 留言或通过 GitHub 联系仓库所有者（@laowangshifu），核实后会尽快删除相关内容 / 整个仓库。**
> - 音频文件（MP3）**未随仓库分发**（位于 `app/src/main/assets/audio/`，已被 `.gitignore` 排除）。如需自行构建完整 App，请把自己合法获得的音频放到对应目录。

## 仓库内容

| 目录 | 内容 | 包名 | 版本 |
| --- | --- | --- | --- |
| [`新概念英语第一册/`](新概念英语第一册/) | 新概念英语第一册 离线学习 App | `com.laowang.nce1` | v1.8 (versionCode 9) |
| [`新概念英语第二册/`](新概念英语第二册/) | 新概念英语第二册 离线学习 App | `com.laowang.nce2` | v1.2 (versionCode 3) |

两个 App 可同时安装（包名不同）。技术栈相同：Android WebView + `WebViewAssetLoader`（虚拟域名 `appassets.androidplatform.net`，全离线，无需联网），原生代码只有一个 `MainActivity.java`。

### 新概念英语第一册
- 72 课：课文 + 译文（默认隐藏）+ 逐句音频字幕 + 讲义笔记 + 1108 词汇
- 逐句听写 / 互译 / 单句循环 / 变速播放（0.5×–2×）
- 剑桥练习、一课一练、错题本
- 底部「练习」Tab：单词飞车（canvas 答题竞速）、语法专项（115 单元 / 2943 题，`assets/data/grammar.json`）、口语陪练指令（复制给豆包语音）、学习复盘（错题统计 + 复盘口令）
- 练习插图/题页：`assets/figures/`、`assets/workbook/`
- 原生桥含剪贴板复制
- v1.8 修复：资源编码与单双课起始课号错位（`lesson_id` 对应 `2*lesson_id-3`），此前第 4 单元起课文 / 字幕 / 音频整体错配一课，现已重建并逐课校验

### 新概念英语第二册
- 96 课：双语课文 + 逐句字幕 + 讲义笔记 + 复述 + 855 词
- 底部 5 Tab：课文目录、练习中心（单词飞车 / 口语陪练 / 学习复盘）、单词、搜索、我的
- 无 PDF、无剑桥练习 / 一课一练 / 语法专项（第一册独有）

## 目录结构（两个子项目相同）

```
新概念英语第一册/  (或 新概念英语第二册/)
├── app/
│   ├── build.gradle
│   └── src/main/
│       ├── AndroidManifest.xml
│       ├── java/com/laowang/nce1/MainActivity.java   # WebView + JS 桥 + Range 音频响应
│       ├── res/                                       # 图标/主题/名称
│       └── assets/
│           ├── index.html  app.css  app.js  practice.js  racing.js  extra.js
│           ├── data/        # 课程内容 JSON（index.json、lessons/、search.json 等）
│           ├── img/         # 界面图片
│           ├── audio/       # 音频（不在仓库内，需自行准备）
│           ├── figures/     # 第一册练习插图
│           └── workbook/    # 第一册一课一练题页
├── tools/                   # 资源整理/构建脚本（Python）
├── build.gradle  settings.gradle  gradle.properties  gradlew
└── gradle/wrapper/
```

## 构建

- 环境：JDK 17、Android SDK 34（`ANDROID_HOME`）、Gradle 8.9。
- `app/build.gradle` 的 `signingConfigs` 指向 `../nce1-release.jks`（个人签名密钥，**不在仓库中**）。自己构建时请改成自己的 keystore，或删掉 `signingConfigs` 用 debug 签名。
- 先把音频放进 `app/src/main/assets/audio/`，再执行：

```bash
export JAVA_HOME=/path/to/jdk17
export ANDROID_HOME=/path/to/android-sdk
./gradlew assembleRelease --offline   # 首次去掉 --offline 让 gradle 拉依赖
```

产物：`app/build/outputs/apk/release/app-release.apk`

## 许可

- **代码**（Java、HTML、CSS、JS、构建脚本）：MIT License，© 2026 大老王，见 [LICENSE](LICENSE)。
- **内容资源**（课文、译文、音频、讲义、词汇、习题、插图等）：版权归原权利人（夸克英语、听页 Tingye、外研社 / 培生等）所有，**不在 MIT 许可范围内**，见上方声明。
