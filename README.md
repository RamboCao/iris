# Iris

**Iris** 是一款面向风光与旅行摄影的跨端 **AI 辅助无损批量调色与延时合成暗房工作台**（Desktop 优先，共享色彩与 AI 核心支持后续独立 iOS 轻修图端）。

> 当前状态：**Stage 2 已完成**（已接入真实 OpenAI / Google Gemini BYOK 多模态调色与动态 `/models` 拉取、参考图提色、直方图分位数自适应批量同步、FFmpeg 延时摄影关键帧插值与去闪烁合成，以及含 16-bit TIFF / sRGB & Display P3 / 极简 EXIF 白边水印的完整导出队列）；下一阶段为 Stage 3（独立 iOS 轻量修图端）。

## 核心亮点

- **专业格式与大批量零拷贝**：支持 Sony 全系 `.ARW`、iPhone `.HEIC` / `ProRAW .DNG` 及主流 RAW/常规图片，零拷贝扫描原文件夹（不在素材目录写任何隐藏文件），流畅处理单次 300~500 张照片。
- **Lightroom 融合暗房工作台**：右侧 `AI` / `调色（光影·曲线·色彩·校准）` / `通用多图层蒙版` / `裁剪` 四大零堆叠工作区 Tab，配合 `Cmd/Ctrl + K` 全局快捷 AI 指令条与经典 Lightroom 快捷键。
- **100% 透明的 AI 结构化调图（BYOK）**：支持 OpenAI（含自定义 Base URL）与 Google Gemini，自动拉取 `/models` 列表；支持自然语言、参考图、多轮增量微调，所有改动 1:1 映射至面板滑块、四通道曲线（带改前虚线对比）、轨道改前标尺与单项还原。
- **通用多图层蒙版（含控制点 U Point）**：支持控制点（颜色+亮度自动吸附轮廓）、线性渐变、径向渐变与画笔，所有蒙版共用同一套通用局部调节（去雾 Dehaze / 曝光 / 对比 / 色彩 / 羽化）。
- **先看代表图，再自适应批量同步**：支持 1~4 张跨光线代表图并排预览，锁定风格层的同时按三档光线自适应策略本地同步整组。
- **延时摄影合成（Timelapse）**：支持原图直出与修完再合成（关键帧平滑插值 + 亮度滑动平均去闪烁 + FFmpeg 4K 输出）。
- **跨设备色彩一致与预设互通**：内部线性广色域计算，导出支持 sRGB / Display P3 ICC、可选极简 EXIF 白边水印、一键去 GPS，并可导出 `.iris.json` / `.cube` 3D LUT / Lightroom `.xmp`。

## 文档与原型

- [PRODUCT.md](./PRODUCT.md) — 完整产品需求、数据结构、开源复用架构与 Stage 1–3 研发路线图
- [DESIGN.md](./DESIGN.md) — Operate 模式暗房视觉体系、布局解剖与快捷键规范
- [docs/prototype.html](./docs/prototype.html) — 可直接在浏览器打开体验的高保真交互原型

## 快速开始（Stage 2）

```bash
npm install
npm run dev        # 启动桌面端 WebGL2 暗房工作台 (http://localhost:1420)
npm run test       # 运行 @iris/color-engine 与 @iris/ai-orchestrator 单元测试
npm run build      # 类型检查并构建 color-engine、ai-orchestrator 与 desktop 产物
```

- **BYOK AI 调色**：点击右上角 `API 设置` 填入你自己的 OpenAI（支持自定义 Base URL）或 Google Gemini API Key，点击 `拉取模型列表 (/models)` 即可启用自然语言调色与参考图提色（Key 仅保存在本机，绝不上传第三方服务器）。
- **零拷贝 RAW/HEIC 解码与延时合成**：在 macOS 上运行 `npm run dev` 时，开发中间件会自动调用系统 `/usr/bin/sips` 解码 Sony 全系 `.ARW`、`.DNG`、iPhone `.HEIC` 到临时缓存，并调用本机 `ffmpeg` 完成 1080p / 4K 延时视频编码（绝不污染原图文件夹）。
- 如需打包原生桌面端二进制（Tauri v2 Rust 后端已位于 `apps/desktop/src-tauri`），安装 Rust 工具链后运行：

```bash
npm run tauri:dev --workspace=@iris/desktop
```

## 技术栈

- **Desktop**：Tauri v2 (Rust) + React 19 + TypeScript + Tailwind CSS v4
- **Color Engine**：共享 WebGL2 GLSL ES 3.00 线性色彩引擎（`packages/color-engine`）
- **Native Media**：`LibRaw` / macOS `sips`（RAW & HEIC 解码）、`kamadak-exif` / `exifr`（EXIF）、`FFmpeg`（延时视频编码）
- **AI Orchestration**：BYOK OpenAI / Gemini Structured Outputs 增量配方引擎（Stage 2）
