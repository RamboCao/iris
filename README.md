# Iris

**Iris** 是一款面向风光与旅行摄影的跨端 **AI 辅助无损批量调色与延时合成暗房工作台**（Desktop 优先，共享色彩与 AI 核心支持后续独立 iOS 轻修图端）。

> 当前状态：**Stage 0 设计定稿与高保真原型已完成**，即将进入 Stage 1 桌面端暗房引擎开发。

## 核心亮点

- **专业格式与大批量零拷贝**：支持 Sony A7M4 `.ARW`、iPhone `.HEIC` / `ProRAW .DNG` 及主流 RAW/常规图片，零拷贝扫描原文件夹（不在素材目录写任何隐藏文件），流畅处理单次 300~500 张照片。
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

## 技术栈（规划）

- **Desktop**：Tauri v2 (Rust) + React 19 + TypeScript + Tailwind CSS
- **Color Engine**：共享 WebGL2 GLSL 线性色彩引擎（`packages/color-engine`）
- **Native Media**：`LibRaw`（RAW 解码）、`libheif`（HEIC）、`kamadak-exif`（EXIF）、`FFmpeg`（延时视频编码）
- **AI Orchestration**：BYOK OpenAI / Gemini Structured Outputs 增量配方引擎
