# Iris — 产品需求与技术架构规格（PRODUCT.md · v1.0 定稿基线）

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

- **Stage 1–2（主力优先）**：桌面端跨平台（macOS Apple Silicon / Intel + Windows 10/11），承担几百张相机 RAW 与常规图片的高性能批量修图及延时摄影合成。
- **Stage 3（独立轻量端）**：独立 iOS 轻量修图工具（优先 PWA 零成本跑通，架构兼容 Capacitor / Tauri Mobile 原生打包），与桌面端共享同一套调色引擎、Recipe 配方协议与云端 AI 调度层。

## Stack

delegated: Monorepo（`pnpm` workspaces）+ **Tauri v2（Rust 后端）** + **React 19 / TypeScript / Tailwind CSS** + **WebGL2 GLSL 共享色彩引擎（`packages/color-engine`）** + **LibRaw / libheif / FFmpeg Sidecar**。

选型理由：
1. **性能与包体积**：Tauri + Rust 原生多线程解码几百张 Sony A7M4 RAW 与批量导出，内存占用远低于 Electron；
2. **跨端色彩一致**：前端 WebGL2 调色着色器在 macOS / Windows / iOS Safari(WKWebView) 上 100% 同源运行，彻底消除桌面端与手机端色差；
3. **零重复造轮子**：底层解码与视频编码全部复用工业级开源库。

---

## Users

- **核心用户**：日常旅行与风光摄影创作者（当前以自用为主，BYOK 自填 API Key）。
- **主力拍摄设备**：
  - **Sony 全系相机**（不限定具体型号，完整兼容无压缩 / 无损压缩 / 有损压缩 `.ARW` 14-bit RAW）
  - **iPhone**（10-bit Display P3 `.HEIC` / `.JPG` / `ProRAW .DNG`）
- **典型使用情境**：一趟旅行归来，SD 卡中有 200~500 张风光照片（含晴天雪山、森林阴影、日落逆光及一组三脚架延时序列），希望快速分组、用自然语言或参考图定下高级影调、先看 1~3 张代表图确认无误后一键统一整组风格，并导出无色偏成片或 4K 延时视频。

---

## Product Purpose

**Iris**（暂定名，取意希腊神话彩虹女神与相机光圈）是一款面向风光摄影的 **AI 辅助无损批量调色与延时合成工作台**。

它解决传统修图软件的两大痛点：
1. **调色门槛与耗时**：传统 Lightroom 面对几十个滑块需要反复试错，而 Iris 允许用自然语言描述、参考图或样片快速生成结构化无损配方，并支持多轮增量对话微调与随时滑块接管；
2. **大批量风格统一难**：简单拷贝参数会导致逆光欠曝、顺光过曝；Iris 通过「自动/手动场景分组 → 代表图预览确认 → 锁定风格层 + 本地光线自适应校准」闭环，实现几百张 RAW 既统一又自然，且可无缝衔接到 4K 延时摄影去闪烁合成。

---

## Positioning

> **不是生成式“毁原片”滤镜，也不是繁重的影楼人像精修软件——而是将 Lightroom 级无损暗房引擎、云端多模态自然语言调色、整组光线自适应批量同步与延时摄影工作流合而为一的个人风光摄影工作台。**

核心护城河组合：
1. **无损参数化 AI 调图**：云端 VLM 只输出可解释、可逆的结构化调色配方（Recipe JSON）与局部物理蒙版，本地 GPU 实时渲染，画质零损失、不破坏山脉/纹理细节；
2. **先看样片，再批量**：支持单图或 2~4 张代表图并排实时预览，满意后再一键同步整组；
3. **极低 Token 成本与全离线兜底**：几百张照片只发 1~3 张 1024px 轻量分析图给云端 API，批量自适应同步和导出全部本地完成，断网时仍可完整使用本地修图、预设与导出功能。

---

## Operating Context

### 端到端核心工作流（桌面端）

```text
[1. 零拷贝导入] 拖入混合文件夹（ARW / CR3 / NEF / DNG / HEIC / JPG / PNG / TIFF）
       │         → Rust 多线程秒读 EXIF & 内嵌预览，原文件夹 100% 纯净不写任何隐藏文件
       ▼
[2. 自动/手动分组 & 极速筛片]
       │         → 按拍摄时间间隔、亮度分布、色温自动聚类成组（支持手动建组/合并/拆分）
       │         → Lightroom 快捷键 P(保留) / X(剔除) / 1~5(星标)，导出与延时自动跳过 X 废片
       ▼
[3. 选样片定风格（三种方式全部支持）]
       │         ├─ ① 自然语言描述（如“雪山冷白通透、天空压暗出云层、富士胶片感”）
       │         ├─ ② 拖入参考图（自动提取参考图的影调、对比度、HSL 与暗部/高光色彩倾向）
       │         └─ ③ 精修样片 / 套用个人预设
       ▼
[4. 多轮微调 & 代表图确认]
       │         → 右侧显示本轮 AI 修改摘要（可一键撤回 / 重试），下方 Lightroom 滑块实时同步可接管
       │         → 可切换 2~4 张同组不同光线代表图并排预览，按住 Space 随时对比原片
       ▼
[5. 整组自适应批量同步]
       │         → 锁定「风格层」（曲线/HSL/色彩分级/去雾/颗粒）
       │         → 三档「光线自适应」：严格同参 | 智能微调 ±0.7EV(默认) | 强力对齐
       │         → 裁剪/旋转默认不同步（延时组可一键勾选同步统一 16:9 画幅）
       ▼
[6. 成果输出（图片 / 延时视频 / 预设）]
                 ├─ 原画质批量导出（JPEG/PNG/16-bit TIFF，sRGB/P3 ICC，可选 EXIF 白边水印，可选去 GPS）
                 ├─ 延时摄影合成（支持直接合成 & 修完再合，关键帧插值 + 自动去闪烁 + FFmpeg 4K 输出）
                 └─ 预设导出（.iris.json 跨 iOS 互通 / .cube 3D LUT / Lightroom .xmp）
```

---

## Capabilities and Constraints

### 一期（MVP）功能范围

| 模块 | 必须能力（Confirmed） | 约束与边界 |
| :--- | :--- | :--- |
| **文件导入与管理** | 零拷贝打开文件夹；支持 RAW（重点校准 **Sony 全系 `.ARW`**、iPhone `ProRAW .DNG`，兼容 CR3/NEF/RAF/ORF）与常规图（JPG/PNG/WebP/HEIC/TIFF）；单次流畅承载 300~500 张 | **不在原照片目录写入 `.iris/` 或任何 Sidecar 文件**；所有工程、分组、编辑历史统一存于本机应用数据目录 SQLite，缓存目录设 LRU 上限（默认 2GB）支持一键清理 |
| **分组与筛片** | 按时间/光线特征自动聚类分组；支持手动建组、重命名、拖拽移动；支持 `P` 保留 / `X` 剔除 / `1~5` 星标与筛选 | 一期不做 AI 自动挑废片 |
| **无损调色引擎** | 基础光效（曝光/对比度/高光/阴影/白色/黑色）、白平衡（色温/色调）、**四通道色调曲线（RGB 亮度 + R / G / B 独立曲线）**、**HSL 八色混色器与杂色净化（纯色彩维度，独立压制易发脏的互补色通道，与去雾解耦）**、**全局去雾与质感（Dehaze/清晰度/纹理/暗角/颗粒）**、**基础物理降噪与锐化（亮度降噪/色彩降噪/锐化，兼顾高 ISO 黄昏与夜景延时）**、**独立三原色校准（Calibration：阴影色调 + 红/绿/蓝三原色色相与饱和度）**、色彩分级（高光/中间调/阴影三分离）、高光柔和滚落（Sigmoid/Filmic）、裁剪与地平线拉直 | 内部在线性广色域计算；实时预览走 WebGL2；导出自动转换并嵌入标准 sRGB（可选 Display P3）ICC Profile |
| **通用多图层蒙版（Masking）** | 支持叠加多个独立蒙版图层，提供 4 种通用选区原语：**控制点（Control Point / U Point：点选采样颜色+亮度自动贴合轮廓，零本地大模型且天然适配 AI 坐标定位与 iOS 触控）**、**线性渐变**、**径向渐变**、**画笔**；支持 `O` 键红热区预览、反选与羽化/容差控制；**任意蒙版共用同一套通用局部调节滑块（`去雾 Dehaze` / 曝光 / 对比 / 高光 / 阴影 / 色温 / 饱和度）** | 一期不引入本地 AI 语义分割大模型（纯 GPU 色彩+亮度距离数学实时运行） |
| **云端 AI 调图（BYOK）** | 支持 **OpenAI（含自定义 Base URL）** 与 **Gemini**；支持**测试连接 & 动态拉取 `/models` 列表**（视觉模型置顶 + 允许手动输入）；采用 **Structured Outputs 严格 JSON Schema**，将 1024px 分析图 + 本地真实直方图统计 + 当前完整 `IrisRecipe` 发给模型，返回**增量 Delta Patch** 直接驱动单一状态源；**100% 透明同步至滑块/曲线/三原色/蒙版控制点**，展示改前→改后 Diff、轨道原位标尺、曲线改前虚线，支持单项还原、整轮撤回与「本轮 AI 前后对比」 | API Key 仅存于本机系统安全存储（macOS Keychain / Windows Credential Manager）；仅上传长边 ≤1024px 压缩分析图（~100KB） |
| **批量同步** | 1~4 张代表图并排预览；应用到选中 / 本组 / 全部；三档光线自适应（严格同参 / 智能微调 ±0.7EV / 强力对齐）；裁剪/拉直默认不同步（可勾选同步） | 批量同步全部在本地计算，不重复消耗云端 Token |
| **延时摄影合成（Timelapse）** | ① 直接合成（原图序列直出视频）；② 修完再合成（支持头/中/尾关键帧参数平滑插值 + 亮度曲线滑动平均去闪烁 Deflicker）；输出 1080p/4K MP4/MOV（24/30/60fps，16:9 / 9:16），自动跳过 `X` 剔除帧 | **一期不做慢门堆栈与星轨合成**；通过本地渲染帧管道直接喂给 FFmpeg，避免中间帧占满硬盘 |
| **导出与预设互通** | 多线程后台导出原画质 JPG/PNG/16-bit TIFF；支持长边限制、自定义命名、保留 EXIF/一键去 GPS；**可选开关式极简 EXIF 白边水印**；预设库支持导出 `.iris.json`、`.cube` 3D LUT、Lightroom `.xmp`；**支持导出队列暂停/取消与单张失败重试** | 导出队列后台静默执行，不阻塞继续编辑其他分组；所有编辑操作 500ms 自动防抖落盘至本机 SQLite，崩溃/关闭零丢失 |

### 明确延后至二期 / 三期的事项
- **二期候选**：生成式像素级消除（去路人/电线/杂物）、AI 自动连拍选片与对焦模糊检测、轻量端侧天空语义分割（~10MB ONNX）。
- **三期（Stage 3）**：独立 iOS 轻修图端（复用 `packages/color-engine` 与 `packages/ai-orchestrator`，专攻单手触控修手机照片与导入桌面 `.iris.json` 预设）。

---

## Open-Source Reuse Architecture（复用高光开源，绝不重复造轮子）

| 技术环节 | 选用 / 深度借鉴的开源项目 | 职责与落地方式 |
| :--- | :--- | :--- |
| **RAW 解码与色彩矩阵** | **`LibRaw`**（via Rust FFI / `libraw-rs`） | 工业级解码 **Sony 全系**各类 `.ARW` 及 iPhone `ProRAW .DNG`，提取原厂白平衡与色彩矩阵 |
| **HEIC 与 EXIF 元数据** | **`libheif`** + **`kamadak-exif`** | 解码 iPhone 10-bit HEIC；读取机身/镜头/焦段/光圈/快门/ISO/GPS |
| **桌面端高性能管线** | 借鉴 **`RapidRAW`** / **`Rawtonic`** | Tauri v2 + Rust 多线程缩略图池、内存 LRU、IPC 二进制帧零拷贝传输模式 |
| **专业暗房色彩数学** | 借鉴 **`darktable`** + **`OpenLight`** + **`ColorTheater`** | Sigmoid/Filmic 高光滚落、去雾 Dehaze、线性 RGB↔HSL 数学、WebGL2 Shader 管线与 `.cube` 3D LUT 生成 |
| **延时摄影编码** | **`FFmpeg`**（`ffmpeg-sidecar` 集成） | 接收本地渲染后的 RGB 帧流，直接硬件/软件编码 4K H.264/H.265/ProRes 延时视频 |

---

## Core Data Model（核心数据结构草图）

### 1. 无损调色配方（`IrisRecipe` — 桌面端、iOS 端与 AI 输出统一契约）

```json
{
  "schemaVersion": 1,
  "id": "rcp_20261202_01",
  "name": "川西雪山冷白胶片",
  "source": "ai_prompt",
  "basic": {
    "exposure": 0.25,
    "contrast": 12,
    "highlights": -42,
    "shadows": 34,
    "whites": 10,
    "blacks": -8,
    "toneRollOff": "sigmoid"
  },
  "whiteBalance": {
    "tempShift": -6,
    "tintShift": 3
  },
  "color": {
    "vibrance": 14,
    "saturation": -4,
    "hsl": {
      "red": { "h": 0, "s": 0, "l": 0 },
      "orange": { "h": 0, "s": 4, "l": 2 },
      "yellow": { "h": -10, "s": -18, "l": 0 },
      "green": { "h": 14, "s": -22, "l": -4 },
      "aqua": { "h": 8, "s": 6, "l": -6 },
      "blue": { "h": -8, "s": 10, "l": -18 },
      "purple": { "h": 0, "s": -35, "l": 0 },
      "magenta": { "h": 0, "s": -40, "l": 0 }
    },
    "colorCleanup": {
      "suppressChannels": ["yellow", "purple", "magenta"],
      "complementarySeparation": 24
    },
    "calibration": {
      "shadowTint": -4,
      "redPrimary": { "h": 6, "s": 8 },
      "greenPrimary": { "h": 10, "s": -6 },
      "bluePrimary": { "h": -14, "s": 16 }
    },
    "colorGrading": {
      "shadows": { "hue": 215, "sat": 12, "lum": -4 },
      "midtones": { "hue": 0, "sat": 0, "lum": 0 },
      "highlights": { "hue": 42, "sat": 8, "lum": 4 }
    },
    "toneCurve": {
      "rgb": [[0, 0], [0.25, 0.22], [0.75, 0.79], [1, 0.99]],
      "r": [[0, 0], [0.5, 0.5], [1, 1]],
      "g": [[0, 0], [0.5, 0.5], [1, 1]],
      "b": [[0, 0], [0.25, 0.27], [0.75, 0.74], [1, 1]]
    }
  },
  "presence": {
    "dehaze": 20,
    "clarity": 10,
    "texture": 6,
    "vignette": -12,
    "grain": { "amount": 10, "size": 25 },
    "detail": { "sharpening": 25, "lumaDenoise": 15, "colorDenoise": 20 }
  },
  "masks": [
    {
      "id": "msk_cp_1",
      "name": "控制点 1",
      "type": "control_point",
      "enabled": true,
      "invert": false,
      "geometry": { "x": 0.52, "y": 0.31, "radius": 0.24, "feather": 0.55 },
      "sensitivity": { "chromaTolerance": 0.35, "lumaTolerance": 0.40 },
      "adjustments": { "dehaze": 42, "exposure": -0.15, "contrast": 8, "tempShift": 0, "saturation": 4 }
    },
    {
      "id": "msk_grad_2",
      "name": "线性渐变 2",
      "type": "linear_gradient",
      "enabled": true,
      "invert": false,
      "geometry": { "startY": 0.0, "endY": 0.48, "angle": 0, "feather": 0.45 },
      "adjustments": { "dehaze": 15, "exposure": -0.55, "contrast": 0, "tempShift": -4, "saturation": 0 }
    }
  ],
  "geometry": {
    "straighten": 0.0,
    "aspectRatio": "original",
    "crop": [0, 0, 1, 1]
  }
}
```

### 2. 批量自适应同步策略（`BatchSyncOptions`）
- **锁定层（Style Layer）**：对比度、高光/阴影比例、曲线、HSL、色彩分级、去雾、清晰度、颗粒、暗角、局部蒙版；
- **校准层（Adaptive Layer）**：
  - `strict`（严格同参）：直接应用原样片全部调色参数；
  - `smart`（智能微调，默认）：基于目标照片与样片的直方图分位数（P5/P50/P95）计算相对曝光补偿（安全夹持在 `±0.7 EV`），防高光削波，同时保留原片日落/阴天氛围色温；
  - `normalize`（强力对齐）：较大幅度拉平曝光（`±1.5 EV`）与白平衡中性灰偏移；
- **几何层（Geometry）**：`syncGeometry: false`（默认关闭；延时组可开启）。

### 3. 延时摄影任务模型（`TimelapseJob`）
- `groupId`：关联的分组；自动剔除 `flag === 'reject'` 照片；按 EXIF 拍摄时间升序排序；
- `mode`：`direct`（原图直出）| `graded`（应用调色后合成）；
- `keyframes`：`[{ frameIndex, recipeId }]`（支持 1 个固定配方或 2~N 个关键帧做平滑三次样条插值）；
- `deflicker`：`{ enabled: true, windowSize: 7, strength: 0.75 }`（亮度移动平均去闪烁）；
- `output`：`{ fps: 30, resolution: "4k", aspect: "16:9", codec: "h264_mp4" | "h265_mp4" | "prores_mov" }`。

---

## Brand Commitments

- **暂定名称**：**Iris**
- **界面方向**：Lightroom 经典四区暗房布局 + 右侧直方图正下方常驻 **Iris AI** 交互卡片 + 底部「整组」标签栏与一键批量同步。
- **气质原则**：克制、专业、零视觉噪音、照片永远是唯一主角。

---

## Product Principles

1. **照片永远大于界面**：所有控件服务于色彩判断与出片效率，禁止任何干扰肉眼白平衡的高饱和装饰。
2. **AI 可解释、可撤回、可接管**：AI 不是黑盒滤镜，每次对话必同步更新可见滑块并留痕摘要，用户随时接管。
3. **先验证，再批量**：几百张照片的批量操作前，必经 1~N 张代表图预览确认，避免盲目等待与翻车。
4. **原片神圣不可侵犯**：零拷贝读取、不污染原文件夹、无损参数存储、导出另存目录。
5. **跨设备所见即所得**：同一套共享 Shader 与 ICC 色彩管理，保障 Mac、Windows 与 iPhone 之间风格和色彩一致。

---

## Phased Delivery Roadmap（分阶段研发路线）

| 阶段 | 目标与交付物 | 验收标准 |
| :--- | :--- | :--- |
| **Stage 0（当前）** | 完成 `PRODUCT.md`、`DESIGN.md` 与高保真交互原型，审阅定稿 | 用户确认界面、交互动线与功能边界无遗漏 |
| **Stage 1（桌面端引擎与暗房）** | 初始化 Monorepo（Tauri v2 + Rust + React + `packages/color-engine`）；集成 `LibRaw` + `libheif` 零拷贝导入（从开源 RAW 样本库 `raw.pixls.us` 获取 Sony `.ARW` 及 iPhone `.DNG`/`.HEIC` 测试样本验证）；实现自动/手动分组、`P/X/1-5` 筛片、500ms 自动落盘、WebGL2 线性无损调色（含 Sigmoid、四通道曲线、HSL、三原色校准、降噪锐化及控制点/渐变蒙版）与多视图对比 | 导入数百张 Sony RAW 秒级显示缩略图；滑块拖动 60fps 无卡顿；前后端色彩准确 |
| **Stage 2（AI 闭环 + 批量 + 延时 + 导出）** | 接入 OpenAI/Gemini BYOK（动态拉取 `/models`）；实现自然语言/参考图/多轮增量微调与护栏；实现三档光线自适应批量同步；集成 `FFmpeg` 延时合成（直接合成 + 关键帧插值 + 去闪烁）；完成原画质导出（sRGB/P3 ICC、可选 EXIF 白边水印）与 `.iris.json` / `.cube` / `.xmp` 预设导出 | 端到端跑通“300 张旅行照分组 → 自然语言调样片 → 批量同步 → 导出原图 & 4K 延时视频”全流程 |
| **Stage 3（独立 iOS 轻量端）** | 复用 `packages/color-engine` 与 `packages/ai-orchestrator`，构建单手触控优化的独立 iOS 轻量修图 PWA（并兼容原生打包），支持导入桌面 `.iris.json` 预设 | iPhone 浏览器打开/添加到主屏可流畅修手机图，套用桌面预设色彩 100% 一致 |
