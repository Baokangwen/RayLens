# RayLens — Pilatus 6M Web 端实时 CBF 衍射图像查看器开发文档

> **文档用途**：本规格书面向 AI Coding Agent，定义了系统目标、Pilatus 6M 领域规范、前后端架构、接口协议、WebGL2 渲染算法、UI 交互细节及验收标准。请严格按文档中的技术栈、数据约定与分阶段里程碑进行实现与自测。

---

## 1. 项目概述

为同步辐射蛋白质晶体学（MX）线站开发一套 Web 端实时 CBF 衍射图像查看系统，核心体验对标桌面软件 **ADXV**，并针对 **Dectris Pilatus 6M** 探测器的高速实时采集与远程浏览场景进行优化。

### 核心目标
1. **免登录、开箱即看（只读模式）**：**不需要任何账号密码登录、用户管理或数据库**。用户打开网页即直接进入主看图界面并默认连接 **Live 实时模式**，仅提供只读浏览能力（严禁提供删除、重命名或修改文件的接口）。
2. **实时监控（Live Mode）**：自动发现共享存储目录中新生成的 `.cbf` 文件并实时推送到前端显示（限流 2–5 FPS），支持暂停精看与一键回到最新帧。
3. **科研级图像渲染**：基于 **WebGL2** 实现客户端实时对比度/亮度、Linear/Log/Sqrt 映射、伪彩色/白底黑点反转、模块缝隙/坏点/过饱和点精准着色。
4. **晶体学分析工具**：分辨率环、冰环、实时光标读数（`(X, Y, I, d, 2θ)`）、局部放大镜（带原始像素值矩阵）、多帧 Sum/Max 叠加（Slab）、划线剖面（Line Profile）与 ROI 统计。
5. **高性能传输**：针对 Pilatus 6M 单帧 `2463 × 2527` (`int32`, ~25 MB) 的特点，采用 **2×2 Max-Pooling 降采样全览 + 按需 1:1 无损原图/ROI 加载**。

---

## 2. 技术栈与项目结构

### 2.1 强制技术栈
- **后端**：Python 3.10+、`FastAPI`、`Uvicorn`、`fabio`（CBF 解码）、`numpy`、`pydantic`、`websockets`
- **前端**：`React 18` + `TypeScript` + `Vite` + `Tailwind CSS` + `lucide-react`（图标）+ **原生 WebGL2**（主画布渲染，零重型 3D 依赖）+ **2D Canvas / SVG**（叠加层：分辨率环、十字准星、ROI、标尺）
- **状态管理**：`Zustand`（管理当前帧、显示参数、叠加层开关、Live 状态）

### 2.2 推荐目录结构
```text
RayLens/
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI 入口、静态文件挂载、CORS、lifespan
│   │   ├── config.py            # 环境变量配置（DATA_ROOT, DEFAULT_FPS 等）
│   │   ├── core/
│   │   │   ├── cbf_loader.py    # fabio 解码、miniCBF Header 解析、LRU 缓存
│   │   │   ├── image_ops.py     # 2x2 Max-Pooling、ROI 裁剪、多帧 Sum/Max、统计
│   │   │   └── watcher.py       # 目录监控（兼容 NFS 轮询 + 文件完整性校验）
│   │   ├── api/
│   │   │   ├── files.py         # 目录树、文件列表、Header 接口
│   │   │   ├── frames.py        # 图像数据（overview/full/roi/slab）与统计接口
│   │   │   └── ws.py            # WebSocket 实时推送 (/ws/live)
│   │   └── schemas.py           # Pydantic 数据模型
│   ├── scripts/
│   │   └── mock_pilatus.py      # 模拟 Pilatus 6M CBF 生成器（用于开发与端到端测试）
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── api/                 # REST & WebSocket 客户端封装
    │   ├── store/               # Zustand 状态管理
    │   ├── utils/
    │   │   ├── crystallography.ts  # 分辨率 d / 2θ / 冰环半径计算
    │   │   └── colormaps.ts        # 256×1 LUT 生成（Gray, InvGray, Viridis, Inferno）
    │   ├── components/
    │   │   ├── Viewer/
    │   │   │   ├── DiffractionCanvas.tsx  # WebGL2 主渲染组件 + 平移缩放交互
    │   │   │   ├── shaders.ts             # Vertex & Fragment Shader 源码
    │   │   │   ├── OverlayLayer.tsx       # SVG/2D Canvas 叠加层（分辨率环/冰环/中心/ROI）
    │   │   │   └── Magnifier.tsx          # 局部放大镜（含像素强度数值网格）
    │   │   ├── Sidebar/
    │   │   │   └── FileBrowser.tsx        # 目录树与数据集浏览器
    │   │   ├── ControlPanel/
    │   │   │   ├── DisplayControls.tsx    # Contrast/Log/Colormap/AutoScale
    │   │   │   ├── OverlayControls.tsx    # 分辨率环/冰环/中心微调/Slab
    │   │   │   ├── HeaderPanel.tsx        # miniCBF 摘要与原始文本弹窗
    │   │   │   └── AnalysisPanel.tsx      # Line Profile 折线图与 ROI 统计
    │   │   └── PlaybackBar.tsx            # 帧序列控制条、Live 开关、状态栏读数
    │   └── App.tsx
    ├── package.json
    └── vite.config.ts
```

---

## 3. Pilatus 6M 领域规范与核心算法

> **重要**：以下物理与数据规范是 Pilatus 6M 正确显示的关键，严禁简化或替换。

### 3.1 探测器几何与像素值定义
- **原始尺寸**：`width = 2463`, `height = 2527`（60 个模块，5 列 × 12 行；模块间水平缝宽 17 px，垂直缝宽 7 px）
- **像素物理尺寸**：默认 `0.172 mm × 0.172 mm`（优先从 CBF Header 读取）
- **数据类型**：`int32`（有符号 32 位整型）
- **特殊像素值**：
  - **`value == -1`**：模块物理缝隙（Inactive Gap）
  - **`value == -2`**：坏像素 / 屏蔽像素（Bad / Masked Pixel）
  - **`value >= count_cutoff`**：过饱和像素（Overload，从 Header 的 `Count_cutoff` 获取，缺省值 `1048574`）
- **统计与自动缩放规则**：计算 `Min / Max / Mean / Percentile` 时，**必须过滤掉 `< 0` 的像素**；计算自动对比度上限（Auto-scale）时，建议排除过饱和像素或取有效像素的 `99.5%` 分位数。

### 3.2 Max-Pooling 降采样规则（严禁使用均值/双线性降采样）
衍射点通常只有 1–3 个像素宽，均值降采样会直接抹平弱衍射点。后端生成 `2×2` 全览图（Overview）时，必须使用 **有效值优先的 Max-Pooling**：
- 对输入 `(H, W)` 数组（如 `2527 × 2463`），在底部和右侧各 pad 1 行/列（填 `-1`）使其成为偶数 `(2528, 2464)`，再 reshape 为 `(1264, 2, 1232, 2)`。
- 在每个 `2×2` 块内：
  - 若存在 `>= 0` 的有效像素，取有效像素的最大值（`np.max` 直接满足，因为非负值必然大于 `-1/-2`）。
  - 若 4 个像素全是负值，取最大值（`-1` 优先于 `-2`，或保留 `-1` 表示缝隙）。
- 输出维度：`1232 × 1264`（`int32`），传输时需返回 `binning: 2` 及原始尺寸 `orig_width: 2463, orig_height: 2527`，前端据此将显示坐标自动映射回原始像素坐标。

### 3.3 miniCBF Header 解析规范
使用 `fabio.open(filepath)` 读取后，解析 `img.header.get("_array_data.header_contents", "")`（按行读取 `# ` 开头文本），通过正则提取以下字段（缺失时返回 `null`）：

| 字段名 | miniCBF 文本示例 | 提取类型与单位 |
| :--- | :--- | :--- |
| `pixel_size_x`, `pixel_size_y` | `Pixel_size 172e-6 m x 172e-6 m` | `float` (m) |
| `exposure_time` | `Exposure_time 0.1000000 s` | `float` (s) |
| `exposure_period` | `Exposure_period 0.1050000 s` | `float` (s) |
| `count_cutoff` | `Count_cutoff 1048574 counts` | `int` |
| `wavelength` | `Wavelength 0.97918 A` | `float` (Å) |
| `detector_distance` | `Detector_distance 0.25000 m` | `float` (m) |
| `beam_x`, `beam_y` | `Beam_xy (1231.50, 1263.20) pixels` | `float` (px) |
| `start_angle` | `Start_angle 0.0000 deg.` | `float` (deg) |
| `angle_increment` | `Angle_increment 0.1000 deg.` | `float` (deg) |
| `filter_transmission` | `Filter_transmission 0.5000` | `float` |
| `flux` | `Flux 1.2e+12 ph/s` | `float` |

### 3.4 晶体学几何计算公式（前端实现）
给定像素坐标 $(x, y)$、光束中心 $(x_0, y_0)$、像素尺寸 $p$ (m)、探测器距离 $D$ (m)、波长 $\lambda$ (Å)：

1. **像素到光束中心物理距离**：
   $$r = \sqrt{((x - x_0) \cdot p_x)^2 + ((y - y_0) \cdot p_y)^2}$$
2. **散射角 $2\theta$（度）与分辨率 $d$（Å）**：
   $$2\theta = \arctan\left(\frac{r}{D}\right), \quad d = \frac{\lambda}{2 \sin(\theta)}$$
3. **反算给定分辨率 $d$ 对应的圆环像素半径 $R_{\text{px}}$**（用于绘制分辨率环与冰环）：
   $$\theta = \arcsin\left(\frac{\lambda}{2d}\right), \quad R_{\text{px}} = \frac{D \cdot \tan(2\theta)}{p}$$
   （若 $\frac{\lambda}{2d} \ge 1$ 则该分辨率环超出物理极限，不绘制）
4. **标准冰环 $d$-spacing 列表（Å）**：
   `[3.897, 3.669, 3.441, 2.671, 2.249, 2.072, 1.948, 1.918, 1.883]`

---

## 4. 后端设计规范

### 4.1 安全性、配置与缓存
- **免登录 & 严格只读**：不实现任何认证/登录逻辑；后端仅暴露只读查询与 WebSocket 推送接口。
- **路径安全与默认监控目录**：通过环境变量 `DATA_ROOT` 指定根目录、`DEFAULT_WATCH_DIR` 指定启动后默认监听的实时采集目录（默认指向 `DATA_ROOT`）。所有接口接收相对路径 `path`，后端做 `Path.resolve()` 校验，禁止访问 `DATA_ROOT` 之外的文件（防止 Path Traversal）。
- **LRU 缓存**：在内存中缓存最近读取的 `N` 帧（默认 `N=8`）原始 `int32` 数组与解析后的 Header，避免同一帧做 ROI 裁剪、放大、Line Profile 或多帧 Slab 叠加时重复磁盘 I/O 与 CBF 解码。
- **NFS 写入完整性保护**：读取刚生成的新 `.cbf` 文件时，若 `fabio.open` 抛出截断/解析异常，自动等待 `50ms` 重试最多 3 次。

### 4.2 REST API 协议

#### 1. 浏览目录与文件
- `GET /api/files?dir=<rel_dir>`
- **返回 JSON**：
```json
{
  "current_dir": "user01/lysozyme_01",
  "parent_dir": "user01",
  "directories": ["sub_dir_1"],
  "files": [
    { "name": "lyso_0001.cbf", "path": "user01/lysozyme_01/lyso_0001.cbf", "size": 6423100, "mtime": 1734240000.5 }
  ]
}
```
> 仅列出 `.cbf` 文件，按文件名自然排序（Natural Sort，确保 `_2.cbf` 在 `_10.cbf` 之前）。

#### 2. 获取帧元数据与统计
- `GET /api/frame/header?path=<rel_path>`
- **返回 JSON**：
```json
{
  "path": "user01/lysozyme_01/lyso_0001.cbf",
  "orig_width": 2463,
  "orig_height": 2527,
  "metadata": {
    "pixel_size_x": 0.000172,
    "pixel_size_y": 0.000172,
    "exposure_time": 0.1,
    "count_cutoff": 1048574,
    "wavelength": 0.97918,
    "detector_distance": 0.25,
    "beam_x": 1231.5,
    "beam_y": 1263.2,
    "start_angle": 0.0,
    "angle_increment": 0.1,
    "filter_transmission": 0.5
  },
  "stats": {
    "min_valid": 0,
    "max_valid": 45230,
    "p99": 42,
    "p995": 85,
    "overload_count": 3
  },
  "raw_header": "# Detector: PILATUS 6M..."
}
```

#### 3. 获取图像二进制数据（核心接口）
- `GET /api/frame/data?path=<rel_path>&mode=<overview|full>&binning=<2|1>`
- **响应格式**：`Content-Type: application/octet-stream`，启用 `gzip` 压缩（FastAPI `GZipMiddleware` 或手动压缩，因为 Pilatus 稀疏 `int32` 数组 gzip 后压缩率极高）。
- **自定义响应头（Response Headers）**：
  - `X-Image-Width`: 实际返回宽度（如 `1232` 或 `2463`）
  - `X-Image-Height`: 实际返回高度（如 `1264` 或 `2527`）
  - `X-Orig-Width`: `2463`
  - `X-Orig-Height`: `2527`
  - `X-Binning`: `2` 或 `1`
  - `X-Dtype`: `int32`
- **Body**：Row-major 排列的 Little-Endian `Int32Array` 原始字节流。

#### 4. 获取 1:1 局部区域（用于放大镜 & 像素数值矩阵 & ROI 统计）
- `GET /api/frame/roi?path=<rel_path>&x=<int>&y=<int>&w=<int>&h=<int>`
- **返回 JSON**（适用于小区域如放大镜 `21×21` 或 ROI 统计）：
```json
{
  "x": 1200, "y": 1250, "w": 21, "h": 21,
  "data": [0, 1, 5, ...],
  "stats": { "sum": 1520, "mean": 3.45, "max": 412, "min": 0, "std": 18.2, "valid_pixels": 441 }
}
```

#### 5. 多帧叠加（Slab：Sum / Max Projection）
- `POST /api/frame/slab`
- **Request Body**：
```json
{
  "paths": ["dir/img_0001.cbf", "dir/img_0002.cbf", "dir/img_0003.cbf"],
  "op": "max",
  "binning": 2
}
```
- **规则**：对 `paths`（限制最多 50 帧）执行逐像素 `sum` 或 `max`（保持 `-1/-2` 掩膜不被破坏），返回同 `/api/frame/data` 格式的二进制 `int32` 流。

### 4.3 WebSocket 实时推送协议 (`/ws/live`)
- 客户端连接后发送订阅指令：
  ```json
  { "action": "watch", "dir": "user01/lysozyme_01", "max_fps": 3 }
  ```
- 后端 `watcher.py` 以 `200ms` 间隔扫描目标目录（兼容 NFS/GPFS），发现最新 `.cbf`（按 `mtime` + 文件名判断）且距离上次推送超过 `1 / max_fps` 秒时，发送通知：
  ```json
  {
    "type": "new_frame",
    "path": "user01/lysozyme_01/lyso_0125.cbf",
    "name": "lyso_0125.cbf",
    "index": 124,
    "total": 125,
    "mtime": 1734240120.2
  }
  ```
- 前端收到 `new_frame` 后，若当前处于 `Live` 且未 `Paused` 状态，立即拉取该帧的 `overview` 数据和 `header`（前端需维护请求序号/AbortController，避免网络慢时旧帧覆盖新帧）。

---

## 5. 前端 WebGL2 渲染与交互规范

### 5.1 WebGL2 渲染管线（核心要求）
- **纹理格式**：使用 WebGL2 原生浮点纹理 `R32F`（或 `R32I` + `isampler2D`）。推荐将接收的 `Int32Array` 转为 `Float32Array` 上传至 `gl.R32F`（配合 `gl.NEAREST` 过滤，避免插值污染 `-1/-2` 掩膜值！）。
- **Fragment Shader 逻辑**：
  1. 采样当前像素原始值 `val`。
  2. **特殊像素判定（优先级最高）**：
     - `val < -1.5` (`-2` Bad Pixel) → 输出坏点颜色（如 `#00bcd4` 青色，可开关）。
     - `val < -0.5` (`-1` Gap) → 输出缝隙颜色（如白底模式下 `#e2e8f0` 浅灰，黑底模式下 `#1e293b` 深灰）。
     - `val >= u_countCutoff` → 输出过饱和预警色（`#ef4444` 鲜红色，可开关）。
  3. **动态范围归一化**：
     - 根据 `u_scaleMode`（`0=Linear`, `1=Log`, `2=Sqrt`）：
       - `Linear`: `t = (val - u_min) / max(u_max - u_min, 1e-5)`
       - `Log`: `t = log(max(val - u_min, 0.0) + 1.0) / log(max(u_max - u_min, 1.0) + 1.0)`
       - `Sqrt`: `t = sqrt(max(val - u_min, 0.0)) / sqrt(max(u_max - u_min, 1e-5))`
     - `t = clamp(t, 0.0, 1.0)`
  4. **色表查找**：从 256×1 的 1D LUT 纹理采样颜色（支持 `Inverted Gray` 默认、`Gray`、`Viridis`、`Inferno`）。
- **坐标变换**：使用 2D 仿射变换矩阵 `u_transform` 控制平移与缩放，**拖动对比度/色表/缩放平移完全在 GPU 完成，确保 60 FPS 无卡顿**。
- **自动清晰度切换**：当用户放大倍率 `zoom >= 2.5` 且当前加载的是 `binning=2` 时，前端自动在后台请求 `mode=full&binning=1` 的无损原图并无缝替换纹理。

### 5.2 UI 布局规范（深色科研工作台风格）
采用无滚动条的全屏四区布局：
1. **顶部工具栏（Header Bar）**：
   - 当前文件名 & 路径面包屑、Live 状态指示灯（绿点闪烁 `LIVE` / 橙色 `PAUSED` / 灰色 `OFFLINE`）、`Pause / Jump to Latest` 按钮、导出 PNG 按钮（合成 WebGL 画布 + Overlay）。
2. **左侧折叠栏（File Browser，宽 240px）**：
   - 目录导航、搜索过滤、`.cbf` 文件列表（高亮当前帧）。
3. **中央主视口（Main Viewport）**：
   - 底层：WebGL2 `DiffractionCanvas`（滚轮以光标为中心缩放，左键拖拽平移，双击或按 `R` 适应窗口）。
   - 顶层：透明 `OverlayLayer`（SVG/2D Canvas），随主视口同步变换，绘制：
     - 分辨率环（带 Å 数值标签）
     - 冰环（虚线样式，独立开关）
     - 光束中心十字标
     - 交互绘制的 Line Profile 线段 / ROI 矩形框
   - **底部悬浮读数条**：实时跟随光标显示 `X: 1231 | Y: 1263 | I: 452 | d: 2.14 Å | 2θ: 26.4°`。
4. **右侧控制面板（Control Panel，宽 300px，Tab 或手风琴分区）**：
   - **Display**：Scale（Linear / Log / Sqrt）、Min/Max 滑块与输入框、Auto-Scale 按钮（99% / 99.5%）、Colormap 选择（默认 **Inv Gray 白底黑点**）、Overload 红点高亮开关、Gap/Bad 像素开关。
   - **Magnifier（局部放大镜）**：实时显示光标周围 `15×15` 区域的放大画面；当放大到单像素清晰可见时，在每个格子内叠加显示原始整数强度值（模拟 ADXV 像素网格）。
   - **Overlays & Slab**：分辨率环开关、冰环开关、光束中心 `(X, Y)` 微调、坐标系翻转（`Flip Y`）；Slab 多帧叠加（帧数 `N=5/10`、`Sum / Max` 模式、应用/还原按钮）。
   - **Analysis**：切换工具模式（Pan / Line Profile / Box ROI），下方用轻量 SVG 折线图展示 1D 强度剖面或显示 ROI 统计指标。
   - **Header**：结构化展示关键参数（含过饱和像素数警告），提供“查看完整 Header”弹窗按钮。
5. **底部播放控制栏（Playback Bar）**：
   - 上一帧（`←`）、播放/暂停 Movie（`Space`）、下一帧（`→`）、帧号输入框（如 `12 / 1800`）、进度条拖动。

---

## 6. Mock 数据生成器（开发自测必备）

由于开发环境可能没有真实 Pilatus 6M 数据，**必须在开发第一阶段先实现 `backend/scripts/mock_pilatus.py`**，使用 `fabio.cbfimage.CbfImage` 生成完全符合 Pilatus 6M 规范的测试 `.cbf` 文件：
1. 生成 `2527 × 2463` 的 `int32` 数组，包含：
   - 低强度泊松背景（均值 ~2–5 counts）+ 中心漫散射光晕（水环）；
   - 500+ 个模拟布拉格衍射点（2D 高斯斑点，宽度 1.5–3 px，强度 20–50000，随帧号旋转微微移动）；
   - 1–2 个微弱的冰环（按 `3.669 Å` 和 `2.249 Å` 半径绘制）；
   - 3–5 个故意设置的过饱和点（值 `1048575`）；
   - 真实的 **Pilatus 6M 模块缝隙（`-1`）**：5 列 × 12 行（每模块 `487 × 195`，垂直缝 `7 px`，水平缝 `17 px`）；
   - 随机 200 个坏像素（`-2`）。
2. 写入完整的标准 miniCBF Header（含 `Pixel_size`, `Count_cutoff`, `Wavelength`, `Detector_distance`, `Beam_xy`, `Start_angle`, `Angle_increment`, `Exposure_time`）。
3. 支持两种运行模式：
   - `--batch 20`：一次性生成 20 帧序列到指定目录；
   - `--live --fps 2`：每隔 0.5 秒持续写入新 `.cbf` 文件（先写临时文件再原子 rename 或直接写入），用于测试 WebSocket Live 实时刷新与抽帧逻辑。

---

## 7. 分阶段实施计划与验收标准

请按以下顺序推进，每个 Milestone 完成后必须运行验证并通过验收标准再进入下一阶段：

### Milestone 1：Mock 数据与后端核心 API
- [ ] 完成 `mock_pilatus.py`，生成 20 帧逼真的 Pilatus 6M `.cbf` 测试集。
- [ ] 完成 `cbf_loader.py`、`image_ops.py`（Max-Pooling + ROI + Slab）、`files.py`、`frames.py`。
- [ ] **验收**：通过 `curl` 或 pytest 验证 `/api/files`、`/api/frame/header`、`/api/frame/data?mode=overview`（返回 `1232×1264` 且包含正确的 `-1/-2` 缝隙与正衍射点最大值）、`/api/frame/data?mode=full`（`2463×2527`）及 `/api/frame/roi` 均正常响应且无内存泄漏。

### Milestone 2：前端 WebGL2 主画布与基础控制（MVP）
- [ ] 搭建 Vite + React + TypeScript + Tailwind 工程，实现 `DiffractionCanvas.tsx`（WebGL2 `R32F` 纹理 + Fragment Shader）。
- [ ] 实现缩放（以鼠标为中心）、拖拽、Contrast/Min-Max、Linear/Log/Sqrt、Inv Gray/Gray/Viridis/Inferno、`-1/-2` 掩膜与过饱和红色高亮。
- [ ] 实现左侧文件浏览与底部切帧播放条。
- [ ] **验收**：浏览器打开 Mock CBF，能清晰看到 `5×12` 模块缝隙、白底黑点衍射斑、红色过饱和点；拖动对比度和滚轮缩放流畅无卡顿；放大超过 `2.5x` 时自动切换为 1:1 无损原图。

### Milestone 3：晶体学叠加层、放大镜与分析工具
- [ ] 实现 `OverlayLayer.tsx`：分辨率环、冰环、光束中心十字标，随缩放平移精确贴合。
- [ ] 实现实时光标读数（`X, Y, I, d, 2θ`）与右侧 `Magnifier.tsx`（含像素整数矩阵）。
- [ ] 实现 Line Profile 划线剖面、Box ROI 统计、多帧 Slab（Sum/Max）叠加与 PNG 导出。
- [ ] **验收**：光标移至模拟冰环上时，读数栏 `d` 值与冰环理论值误差 `< 0.02 Å`；放大镜能准确显示鼠标所在像素的原始 `int32` 数值。

### Milestone 4：WebSocket Live 实时监控模式
- [ ] 完成 `watcher.py` 与 `/ws/live`，前端接入 Live 自动刷新、Pause 冻结、Jump to Latest 回跳。
- [ ] **验收**：运行 `python mock_pilatus.py --live --fps 3`，前端开启 Live 后图像持续平滑更新，内存占用稳定不增长；点击 Pause 后画面冻结且可自由缩放检查，点击 Jump to Latest 立即切回最新帧。
