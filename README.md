# faci-not-fancy

面向 Fab / Subfab 工程测点的振动数据对比工具。以 XLSX 图纸作为空间数据源，使用 Three.js 重建联动 CAD 视图，并在右侧同步展示 PSD（功率谱密度）与 1/3 倍频程 SVG 图表。支持按测点、时间和方向检索测试结果、叠加对比、图例样式调整、CSV 下载和命名场景保存。

Typescript（node）提供本地服务，Three.js 负责图纸交互，原生 SVG 展示频谱，原始 XLSX、SVG 和 CSV 保持只读。

## 功能概览

- **图纸定位**：读取 XLSX 内嵌背景图片、文本框、矩形、椭圆及其几何和样式属性，联动展示 Fab / Subfab。
- **频谱对比**：右键测点选择日期和 X / Y / Z 方向，成对叠加 PSD 与 1/3 倍频程 SVG。
- **场景管理**：左侧 ★ 打开已保存场景，右侧 ☆ 保存当前场景；以 XLSX 同名 JSON 持久化。
- **数据下载**：按当前测点、时间和方向重新检索 CSV。
- **自动更新**：检测 XLSX 内容变更并更新 CAD 数据，无需手动重启服务。

## 快速开始

在仓库根目录安装依赖：

```bash
npm install
```

或进入仓库根目录执行 `npm start` / `npm run dev`（Node.js 24）。开发入口使用 `assets/`，启动时在内存构建浏览器资源并打开 `/viewer/index.html?rev=...`。

### 独立发布版本（不需要 Node 运行时）

```text
dist/
├── FACInotFancy_osascript.js
├── FACInotFancy_cscript.js
├── WshHttpServer.dll       # Windows 独立原生产物
└── WshHttpServer.manifest  # Windows 独立原生产物
```

`npm run build` 在所有平台只生成两个独立 JS 文件，不调用 CMake 或 C++ 编译器。Windows DLL 和 Manifest 独立编译并发布到 `dist/`；`npm run build` 不读取、复制、嵌入或删除它们。每个文件内嵌 Three.js/GIF bundle、ZIP 解压、XML/几何、场景/备注和 HTTP 路由。不会在 dist 根目录生成 main.js、cad_viewer.js、index.html 或 package.json；HTML 唯一源码为 assets/index.html，Node 运行时读取文件，JXA 和 WSH 构建时均将其原始字节及 assets/PSD_base.svg、assets/1-3-Octave_base.svg 以 Base64 内嵌；浏览器内部 HTTP 路由仍叫 /viewer/cad_viewer.js，但它是内存资源而非磁盘文件。构建不再创建 dist/assets，也不复制或覆盖工程数据；旧 dist/assets 若存在则保留。

macOS：
```sh
osascript -l JavaScript dist/FACInotFancy_osascript.js
```

Windows：
```cmd
cscript //nologo //E:JScript dist\FACInotFancy_cscript.js --profile
```
原生发布：Windows 将 FACInotFancy_cscript.js 放在工程目录启动时自动搜索脚本所在目录中的第一个 `.manifest` 文件（DLL 必须与清单同目录）；也可将清单路径作为第一个参数显式指定；macOS 仍只需 FACInotFancy_osascript.js。脚本放在任意工程目录，与唯一 XLSX、机台数据文件夹同级。CSV 备注和 JSON 场景也写入该目录；不需要 assets 子目录或独立 index.html / PSD_base.svg / 1-3-Octave_base.svg。构建时从仓库根目录 assets 读取三份静态资源，Base64 内嵌并在运行时从内存返回原始字节。修改底图或 HTML 后须重新构建两个发布脚本；Node 仍直接读取文件。若构建时某张可选参考 SVG 缺失，会给出警告，该图不可用（不会读取运行目录的同名 SVG，也不会生成假底图）。工程 XLSX、测点 SVG/CSV 和备注/场景不会嵌入 JS。

```text
工程目录/
├── FACInotFancy_cscript.js  # 或 FACInotFancy_osascript.js
├── WshHttpServer.dll        # Windows；可与清单一起放在其他目录
├── WshHttpServer.manifest   # Windows
├── luoD.xlsx
├── luoD.csv              # 自动增量创建，无表头
├── luoD.json             # 首次保存场景创建
└── BODYv2/               # 实际测点 SVG / CSV
```

Windows 构建参考 Create.library-ms：先链接 TS 模块，再用 Babel IE6 目标及保留字插件降级，正则表达式转为 RegExp 构造器，浏览器 bundle 作为 Base64 数据内嵌，最终 ASCII + CRLF 输出并用 ES3 解析器检查。Windows CI 同时验证 System32 / SysWOW64 的 `--check`（只有 System32 x64 可以加载 COM DLL），并执行真实 RegFree COM HTTP.sys 测试和原生 CTest。也可使用 wscript.exe 并传入相同的清单参数。Windows 使用仓库内 `src/native/http-server/` 的 C++ HTTP.sys v2 COM 工程，通过 `Microsoft.Windows.ActCtx` + 清单进行免注册 DLL 加载，不调用 PowerShell、不运行子进程、不使用 WinHTTP IPC 或临时握手文件。原生 DLL 直接提供 HTTP.sys 请求队列；WSH 通过 `NextRequest` 调用既有 TypeScript HTTP handler，使用扩展 `SendBase64` 发送二进制内存资源和明确允许的安全响应头。`StaticRoot` 始终为空，工程数据由原本路由决定是否可访问。要求 64 位 System32 Cscript/Wscript，不使用 SysWOW64；HTTP.sys URL 前缀可能需要管理员运行或 URL ACL，例如 `netsh http add urlacl url=http://127.0.0.1:8888/ user=%USERNAME%`（管理员终端执行一次）。Windows HTTP 模式必须显式传入 Manifest 路径（第一个脚本参数）；先检查清单、相邻 DLL 及 x64 COM 身份，再交给系统激活。仅使用可信来源的原生组件；外部 DLL 的来源与完整性需由发布流程验证，不再与脚本中的内嵌副本比较。不会创建 LOCALAPPDATA 原生缓存，也不会运行时释放 DLL。 `--check` / `--sync-notes` 不需要清单或 DLL。
macOS JXA 通过 ObjC.bindFunction 直接调用系统 socket，不启动 HTTP 辅助进程；XML 使用 Foundation NSXMLDocument（禁用 DTD、外部实体和 XInclude），不再内嵌 xmldom。Node 仍使用 xmldom，Windows 仍使用 MSXML。若 Windows 企业策略禁用 COM/HTTP.sys 或未授予 URL 前缀绑定权限，该宿主不能运行。

均支持 --assets <目录>、--port <端口>（0 自动选端口）、--no-browser、--no-open、--check、--sync-notes、--profile。添加 --profile（或设置 FACI_PROFILE=1）可输出统一的启动阶段耗时；Node 输出浏览器 bundle 构建、XLSX 读取/ZIP 解压/XML 几何解析、备注同步及 HTTP 就绪耗时，JXA/WSH 额外在首次请求时报告内嵌 HTML、浏览器脚本和参考 SVG 的Base64 直通及 HTTP 响应耗时。工作簿 ZIP 解压完成后，profile 还会使用本次真实 XLSX 中所有已解压 ZIP 成员数据，对比原始 CRC32、Slicing-by-4、Slicing-by-8 和 Loop Unrolling-by-8；每种算法执行三轮、按耗时中位数输出。该基准仅用于诊断，不参与 ZIP 校验，也不计入 startup.total；生产 ZIP 校验使用 Slicing-by-8，profile 中的 baseline 保留原始逐字节算法作为对照。 WSH 的 `http.com.manifest`、`http.com.activation` 与 `http.http_sys.bind` 分别记录清单及原生文件检查、COM 激活和 HTTP.sys 绑定阶段；PowerShell 子进程相关阶段不再存在。默认只监听 127.0.0.1:8888；Node 使用根目录 assets，JXA 和 WSH 均直接使用脚本所在目录。Node 仅作为开发宿主，运行 node src/hosts/node.ts；不参与原生发布脚本运行。从旧 src/assets 迁移时，将本地工程数据手工移到根目录 assets；两个原生脚本均默认读取其所在目录；可用 --assets 指定其他工程数据目录。

### 独立更新 Windows 原生 HTTP DLL

首次发布或需要修改 C++ 实现时执行（Windows MinGW-w64、CMake）：

```cmd
src\native\wsh-http\scripts\build_mingw.bat "C:\path\to\mingw64\bin" build-mingw
npm run build
```

脚本保留原有 PATH 过滤和非 ASCII 路径的临时 subst 处理，编译完成后自动将 `WshHttpServer.dll` 和 `WshHttpServer.manifest` 复制到根目录 `dist/`。普通 `npm run build` 不需要本机 C++ 工具链，也不覆盖原生文件。Windows `npm test` 使用 CMake/MSVC 编译源码并运行原生 CTest，再将该对原生文件发布到 dist，由真实 Cscript/WScript 验证。CI 发布 Windows 三文件包。

### 浏览器与宿主生命周期

默认 Node、JXA、WSH 共用页面生命周期：首次启动等待页面注册 60 秒；每个页面拥有独立 session ID，每 5 秒发心跳，切换可见状态时也更新；pagehide 使用 sendBeacon 通知关闭。最后一个页面关闭后保留 3 秒宽限期，刷新或新页面注册会取消退出；丢失关闭通知时，120 秒无心跳自动退出。页面后台定时器长时间冻结仍可能造成超时退出。WSH 调用原生 COM `server.Stop()` 关闭 HTTP.sys 请求队列并释放端口；JXA 关闭 socket，Node 关闭 HTTP server。--no-browser 保持原来的常驻模式；--no-open 仅不自动打开浏览器，仍执行页面生命周期。不会自动终止占用端口的其他进程，也不实现重复启动复用。

### 分层

- src/hosts: node.ts, jxa.ts, wsh.ts
- src/ports: 文件、XML、HTTP 数据接口
- src/adapters: Node、Cocoa、ActiveX 文件及网络适配器（仅各宿主特有的代码）
- src/core: FACInotFancy 专有业务逻辑（XLSX、HTTP 路由、CAD 数据、频谱、场景、备注、宿主启动及页面会话管理）
- src/shared: 公共数据类型、几何、二进制、精确整数、ZIP/DEFLATE 与 HTTP 协议工具；browser/ 存放仅在浏览器执行的 CAD 渲染、UI、GIF 和页面心跳。

依赖方向：Core 和浏览器均可复用 Shared 基础模块；Shared 基础模块不反向依赖 Core 或 browser/。平台 API 仍仅由 hosts/、adapters/ 提供。

所有宿主使用同一个 TypeScript 几何核心；不用浮点近似代替原先 BigInt 的精确比例四舍六入五成双。ZIP 支持普通单磁盘 ZIP 的 stored/DEFLATE，生产 CRC32 使用 Slicing-by-8（IEEE CRC-32），保持 ZIP 标准校验值和长度语义，拒绝加密、ZIP64 和超出大小限制的成员。浏览器仍负责 WebGL 绘制（WSH 本身没有 WebGL）。

### 数据目录与输入约束

```text
assets/
├── luoD.xlsx              # 两个 Sheet 各有一张内嵌图片，直接作为左侧背景
├── luoD.json              # 可选：同名场景文件，首次保存时自动创建
├── luoD.csv               # 自动增量登记有效测试数据和手工备注
├── PSD_base.svg           # 右侧 PSD 参考底图
└── 1-3-Octave_base.svg    # 右侧倍频程参考底图
```

实际 XLSX 与 SVG 尚未提交到仓库，自动化测试使用临时样本。

**备注 CSV：** XLSX 唯一时，使用同名 CSV（例如 luoD.xlsx → luoD.csv）。UTF-8 BOM，无表头的三列（文本框、14 位时间、备注），文本框使用可见文字（即机台目录），时间为 14 位字符串。仅当同一测点、时间、方向存在唯一 PSD 与 1-3-Octave SVG 配对时登记；X/Y/Z 和同机台多个测点共享一条记录。启动、网页状态轮询（最多每 5 秒全量扫描一次）以及右键检索发现新配对时增量补空备注，按文本框、时间升序排列；不删除历史、不覆盖已有备注、不反复改写无变化文件。旧 `文本框,时间,备注` 表头可兼容读取，并在首次同步时移除；不改变已有备注。CSV 可独立编辑，重新打开时间菜单显示最新备注。非法/重复键或文件锁定时保留原 CSV，不用旧椭圆替换文字填充备注；矩形的 z 高度指令仍保留。Excel 编辑时将时间列设为文本，避免科学计数法。

**严格输入约束：**

- `assets/` 不存在 XLSX 时可启动空白 CAD 和 SVG 页面。
- 若存在 XLSX，则整个 `assets/` **只能存在一个有效 .xlsx**；忽略 `~$` 等 Excel 临时文件。
- 该 XLSX 必须包含**恰好两个 Sheet**：第一个为 Fab、第二个为 Subfab。
- **每个 Sheet 必须恰好包含一张 DrawingML 图片**；0 张或超过 1 张会停止启动并显示错误。
- 每个 Sheet 的单张 DrawingML 图片**作为左侧对应 CAD 分栏的真实背景**。服务端按需通过只读 `/viewer/cad-image/<层号>/<图片序号>` 提取该 PNG/JPG 等媒体，限制文件类型和解压后大小，客户端将解码后的图片作为纹理，显示尺寸以 XLSX 保存的绝对几何为准。该图片左上角仍是形状坐标原点；原始 XLSX 文件不通过 HTTP 暴露。无需额外准备与 Sheet 同名的 SVG 背景。若 XLSX 保留原始动画 GIF（`xl/media/*.gif`），前端通过 `gifuct-js` 按帧解码到 `CanvasTexture`，按 GIF 自带延迟、透明度、处置方式和循环次数播放；静态图片沿用 `TextureLoader`。GIF 播放不改变 XLSX 几何、相机或 SVG 图表。图纸替换时释放旧纹理及动画注册；超过 4096×4096、2000 帧或解码异常的 GIF 降级为静态图。Excel 若只保存 PNG 预览则无法恢复原动画。

## 使用方法与 CAD 联动

- **P0 背景图片双锚点归一化**：移除 `drawing_rect()` 与 `vertical_rect()`。X、宽、高由 `saved_horizontal_geometry()` 直接读取顶层 DrawingML 保存的 EMU；不读取列宽或估算字体。Y 由 `anchor_y()` 独立确定，不读取 `a:off@y`（即使缺失或非法也不影响）。两种 cell anchor 均使用 `from/row` + `from/rowOff`，累计显式行高（1pt=12700 EMU），计入隐藏行、自定义行高与 zeroHeight。末端跨度冲突不再回退到保存 Y；若跨度唯一明确匹配旋转外框，则取中心还原未旋转顶边。绝对锚点直接使用 `pos@y`。每 Sheet 在解析完成后使用唯一未旋转 twoCellAnchor 图片的起止行锚点 A0/A1 与保存高度 H，计算 k=H/(A1-A0)，将形状起始行 Y 映射为 pictureY+(Ai-A0)*k（整数 EMU，精确有理数计算）。仅校准位置，宽高、旋转、Three.js 比例尺不变；旋转外框识别使用校准后的跨度。
- X、宽、高必须为有效整数 EMU，宽高为正，合法零 X 不因 Y 或单元格标记被拒绝。缺失或无法解析必要的起始行标记/行高时停止并报告 Sheet 名称、对象名称及 drawing 路径，不猜测 Y。终端 `Y来源` 与 manifest `vertical_geometry` 记录锚点及解析 Y、来源和可用诊断。背景图及 cell-anchor 形状采用同一校准系数；absoluteAnchor 形状没有行锚点，使用保存的图片 Y 建立相对位置。若图片无有效独立双锚点、已旋转，或存在绝对锚点却缺少保存图片 Y，则整个 Sheet 保留原算法并输出未启用原因，避免混合校准。诊断包含保存 Y、行锚点 Y、校准后 Y、系数、图片上下锚点及 srcRect 四边裁剪原始值（仅诊断，不修改纹理）。组合图形仍只读取顶层外框。

`src/core/xlsx_spatial.ts` 仍返回以 A1 左上角为原点的 `bounds_emu` 和 `vertices_px`；`src/core/cad_service.ts` 再将**每个 Sheet 的底图左上角移到局部 (0,0)**，所有形状同步减去该 Sheet 图片的坐标偏移。这样 Fab 和 Subfab 通过各自的图纸原点使用统一的相机位置、朝向和缩放，不受原始单元格排版起点影响。

- 普通滚轮：CAD 两层同步缩放；按住鼠标左键滚轮：全页面 CSS 缩放（50%–200%，左右区一致）；Ctrl（macOS Command）+滚轮：交还浏览器默认行为。页面缩放与相机缩放独立，容器响应式重排可能调整相机适配比例。
- 右键拖动：两层同步平移。
- 左键拖动：两层同步旋转。
- 两个 CAD 区域各自使用**XLSX Sheet 内嵌图片**作为背景。图片像素只用于纹理，**显示宽高比以 XLSX 图片保存的几何为准**（不使用 Sheet 同名 SVG）。上下两栏保留共同世界坐标图片宽度，单层统一缩放系数 = 共同宽度 / XLSX 图片保存的宽度；图片、文本框、矩形、椭圆的 X/Y 坐标与尺寸均乘以这个相同系数，保持 Excel 原始宽高比、旋转角度及背景相对坐标。如果图片在 Excel 中已拉伸，则忠实复现其显示比例，不再恢复原始像素比例。两层各自的归一化比例可能不同，仍非严格相同的物理比例尺。
- 仅上方 Fab 左上角显示带圆角边框的鼠标提示「滚轮缩放·右键拖动平移·左键拖动旋转」；与右上 ↺ 同为白色背景、14px 字号、36px 高，顶部对齐。Fab 与 Subfab 中间添加 8px、与主分隔条同色的固定横线（不可拖动）。
- **文本框仅作为视觉与层级提示，不参与点击命中。** 矩形等普通形状使用左键短按选中；椭圆只允许右键短按选中；右键拖动依旧平移，不弹出菜单。
- 鼠标**悬停文本框、矩形或测点**，左下角按实际几何包含关系显示 `**BODYv2**·20260704_SCN_B1·测点名称`（第一项文本框加粗）。不再显示工作簿与 Sheet 名；移到空白隐藏。文本框仅参与悬停，不参与鼠标点击选中。
- 右键选中椭圆时，后台只扫描其**父级文本框文字同名的 assets 子目录**。若重建的圆完全处于某一矩形内部、部分相交或切触，则必须在**同一 SVG 文件名**中同时匹配该矩形的可见文字和 `_14位数字_` 时间戳；若椭圆处于矩形外部（但位于文本框内），则要求在同一文件名中同时匹配**父级文本框文字**与时间戳（legend 仍显示测点文字）。匹配后的时间去重、升序排列为一级菜单，不符合当前测点的文件不贡献日期。找不到匹配日期时显示「无可用测试结果」。点击日期后，二级 **X / Y / Z 纵向排列**，向右展开（空间不足时向左）。
- 点击方向后，按**当前矩形可见文字（完全包含、部分相交或切触）／父级文本框可见文字（完全分离） + 日期 + +X/+Y/+Z** 严格匹配成对 SVG。浮动 legend 的**默认可见名称**为 `文本框名称_Sheet名称_矩形名称或测点名称_+方向_YYYY/MM/DD_HH:mm:ss`，例如 `BODYv2_fab_20260704_SCN_B1_+Y_2026/11/28_16:14:22`；一级日期菜单显示 `2026/11/28 16:14:22`，内部搜索、图层去重键及 CSV 匹配继续使用原始14位时间戳。浏览器**只读请求一次原始 SVG 并缓存其内容**；每次新增 PSD 与 1-3-Octave 按七色调色板顺序轮播，默认实线、线宽 2；三项菜单末尾分别提供初始颜色、初始线型、初始线宽，独立恢复原始 SVG 对应属性。恢复初始颜色时，标记跟随各自图层的原色。两图原色相同时图例采用该色，否则图例使用深色。通过 DOMParser 在内存中修改显式 stroke/fill，再生成临时 Blob URL 供 <img> 使用；保留无填充、透明和渐变定义，不再修改/保存 `assets/` 中的 SVG，也**不再向 Typescript 服务发起写入请求**。legend 每项为 **14px 粗体同色文字，无图标**；重复项目不再加载。legend 右键显示「关闭 / 下载数据 / 重命名 / 线色 › / 线型 › / 线宽 ›」。重命名在原图例位置使用相同字体和颜色编辑，Enter 或失焦确认、Escape 取消，不改变资源选择键、SVG 或 CSV。颜色菜单为红色、橙色、黄色、绿色、蓝色、紫色、灰色；线型菜单仅包含实线、虚线、点划线、双点划线（默认实线，初始线型恢复原文件）；线宽默认 2，二级菜单显示 2/2.5/3/3.5/4 SVG 用户单位及初始线宽。倍频程图层单独对线条和填充型测点进行改色，包括圆、椭圆、闭合路径、polygon、use 等，保持无填充、无描边以及文字、背景和裁剪定义。每组独立保存三项样式，两张 SVG 同步更新；关闭后重新加载使用默认线宽 2，关闭仅关闭该项并释放资源。
- **↺：只恢复平面俯视方向**，保留当前缩放倍数与平移中心，不再自动重新展示全景。

### Excel 形状类型

`src/core/xlsx_spatial.ts` 优先根据 DrawingML 的 `prstGeom` / `txBox` 确定图形类型，必要时按 Excel 对象名称回退：

- **文本框（恢复文字显示）**：读取 XLSX DrawingML 的富文本段落（`a:p` / `a:r`），恢复每段文字的**字体、字号（百分之一磅）、颜色（含主题配色）、粗斜体**，及 `a:bodyPr` 的内边距、垂直锚点与 `a:pPr` 的水平对齐。用透明 `CanvasTexture` 把文字绘制在对应文本框平面上，随其**位置、尺寸及旋转角度**同步变化；画布沿用 XLSX 每层统一的 X/Y 坐标比例尺。文本框填充与边框颜色继续使用 XLSX 原始 `spPr` / `ln`，明确无边框时不额外绘制。文本框仍不参与点击选中，其文字也继续用于左下角悬停提示及 SVG 目录定位。
- **椭圆**：以保存的外框中心为椭圆中心，X/Y 半轴分别为原始宽度/高度的一半，保留旋转角度。填充、轮廓与拾取共用真实尺寸；使用解析几何判断旋转椭圆与矩形的关系：**完整包含 → Z=矩形顶面高度；与唯一矩形部分相交/外部相切 → Z=0.5×矩形高度；全部在外部 → Z=0**。如果一个椭圆碰到两个或以上矩形，启动时直接报错终止。
- **严格绘制层级**：左侧每个 CAD 层内按 `底图 → 文本框 → 矩形 → 椭圆` 的顺序合成，即使 XLSX 图元存储顺序不同也一致。通过 `cadShapeZOffset()` 将文本框放在 XY 下方，并为椭圆保留矩形顶面抬升高度；`cadShapeRenderOrder()` 对所有图元的透明材质排序，使旋转视角下仍保持椭圆在最上。文本框颜色与透明填充不变。
- **长方体实体与边线**：具有正高度的矩形使用 `THREE.BoxGeometry` 绘制实体面，**正常状态不透明度 93%、选中状态 100%**（非 `wireframe` 材质）；同时通过 `EdgesGeometry` 建立 12 条立体轮廓边线，颜色**直接读取矩形在 XLSX 中的轮廓色**。视角旋转时仍可以清晰辨认立体形态；长方体、平面矩形和椭圆分别生成独立 InstancedMesh 圆柱边界（不再使用 WebGL 线条），关闭视锥剔除并按相机缩放维护屏幕线宽；优先使用 XLSX 轮廓颜色及直接/主题线宽（限制为 2–5 屏幕像素），解析直接颜色、主题逻辑别名（tx1/bg1/tx2/bg2）、lnRef 样式矩阵及 phClr 占位色（含常见明暗变换）。有边框时严格使用 XLSX 边框 RGB；明确无边框时，长方体、平面矩形、椭圆使用原始填充 RGB 绘制边界；无法解析或无可用填充色时不猜测颜色、不绘制边界，未解析状态在 manifest 和浏览器控制台标识。取消深色回退与反差底边，实体与边界按层级排序，文本框的无边框设置仍保留。没有替换文字的平面矩形与椭圆共用闭合轮廓生成函数（矩形四角、椭圆72点），沿用 XLSX 颜色和线宽策略；独立边界组在全部矩形实体后、椭圆前绘制，不改变矩形实体位置或有效高度指令。轮廓不参与拾取，实体不透明度和椭圆高度不变。
- **矩形**：只解析 DrawingML 非可视属性 `cNvPr@descr`（替换文字；为空时回退 `title`），兼容 Excel 的 `_x000D_` 转义。写成 `z=0.5x` 时长方体高度 = X 宽度 × 0.5；`z=0.1y` 时高度 = Y 高度 × 0.1。可见文字 `B1_x0.5` 不再决定高度。替换文字不存在或无效则**不绘制长方体**，保留可见、可点击的平面图元。同一 Sheet 仍禁止面积重叠的矩形，允许仅共边/顶点。
- **统一几何转换**：文本框、矩形、椭圆及图片均通过同一 `worldRectFromEmu` 变换，不设最小宽高钳制；保留真实椭圆宽高、旋转和原有 Z 高度规则。后端碰撞验证与 SVG 目录共用矩形相交判断；矩形搜索只匹配其 XLSX 可见文字，不以自动图形名称或椭圆文字补齐空搜索标识。颜色、边框、文字排版、透明度、悬停层级及选中交互沿用 main 的行为。
- 其余对象保留原来的平面覆盖层。

**现在只有文本框在左侧 Three.js 画布上恢复绘制正文文字**，矩形和椭圆等非文本框仍不增加文字纹理。文本框文字样式既可用于视觉展示，也用于原有几何层级与 SVG 检索。字体取自 XLSX 的单段运行属性、段落默认属性或主题字体配置；缺失时回退系统字体。文字以纹理形式绘制并随形状的几何坐标与旋转同步；不依赖任何额外字体下载。对于 Excel 特殊竖排、复杂文字路径或文本自动缩放效果，仍需实际图纸视觉核对。`z=0.5x` 的长方体高度规则保持不变。

浏览器标签使用 XLSX 文件名但**不显示末尾 .xlsx 后缀**，例如 `luoD.xlsx` 显示为 `luoD`；其他带点字符的文件名部分保持不变。


## 曲线标记

给两张参考底图分别配上同名标定文件 `PSD_base.json` 和 `1-3-Octave_base.json`。Node 从工程目录读取，JXA 和 WSH 在构建时从 `assets/` 内嵌。标定文件缺失或无效时，该图仍可展示，已保存的标记会保留在场景数据中，但暂不显示。

- 悬停测量曲线预览 `Y值@X值单位`，例如 `6.25@12.5Hz`。单击曲线固定白底标记，单击标签或底部圆点删除该标记。
- 每个图层单独判断命中，以离指针最近的曲线为准。交点处优先选择最上层。底图参考线没有图例，不能添加标记。
- 同一图例的 PSD、倍频程曲线和标记共用 `key`。改色会同步更新它们，关闭图例会一起移除它们。重命名或使用相同颜色不影响归属。

## 场景保存与恢复

左侧 CAD 工具栏的 **★** 打开可拖动的场景列表；右侧展示栏的 **☆** 打开保存窗口。输入非空名称并确认即可追加场景，同名场景直接更新，保留原 ID 和创建时间。两个弹窗均无可见标题。

左上角提示框宽度随内容变化。载入或保存场景后显示场景名称；增删图例或标记、调整样式或重命名后恢复为「滚轮缩放·右键拖动平移·左键拖动旋转」。

每个 XLSX 使用**同目录、同文件名、仅扩展名改为 .json** 的独立场景文件。例如 assets/luoD.xlsx 对应 assets/luoD.json。场景列表读取不会创建文件；只有首次保存时才自动创建 JSON，后续保存以增量方式追加。不同 XLSX 的场景完全隔离。旧的全局 assets/scenes.json 不再使用。

**格式变更**　旧版 `style` 格式的场景文件不会载入或迁移。读取时保留原文件，首次保存新场景时将替换不符合格式的文件。如需保留旧场景，请先备份 XLSX 同名 JSON。

每个 `overlays[]` 项包含 `key`、`label`、`color`、`line` 和 `marker`。载入时按 `key` 重新查找 SVG 和 CSV 文件，沿用保存的图例文字。颜色、线宽和线型分别可用 `null` 表示采用原图属性。没有标记时写入 `marker: []`。

`marker[]` 中的 `type` 为 `psd` 或 `octave`，`x` 和 `y` 保存完整精度的数据值。显示时按对应底图的线性或对数坐标轴换算到 SVG 坐标，再随底图一起缩放。超出当前标定范围的点保留数据并暂时隐藏。

    {
      "scenes": [
        {
          "id": "自动生成的场景 ID",
          "created_at": "创建时间",
          "updated_at": "更新时间",
          "name": "现场巡检",
          "view": {
            "space": "picture-bounds-normalized-v1",
            "target": [0.1, -0.2, 0],
            "offset": [0, 0, 2.5],
            "quaternion": [0, 0, 0, 1],
            "up": [0, 1, 0],
            "zoom": 1.25
          },
          "overlays": [
            {
              "key": "{\"folder\":\"BODYv2\",\"match\":\"SCN_B1\",\"timestamp\":\"20260704101900\",\"axis\":\"Y\"}",
              "label": "BODYv2_FAB_SCN_B1_+Y_2026/07/04_10:19:00",
              "color": "#4DAF4A",
              "line": {
                "lineWidth": 3,
                "lineStyle": "8 5"
              },
              "marker": [
                {"type": "psd", "x": 12.5, "y": 0.00000032},
                {"type": "octave", "x": 12.5, "y": 6.25}
              ]
            }
          ]
        }
      ]
    }

场景视图不是屏幕像素坐标：相机目标点与图纸中心的偏移、相机相对目标点的位置向量均按图片边界的最大跨度归一化；另保存相机四元数、up 向量和相对于初始适配比例的缩放倍数。因此窗口大小、DPI、浏览器缩放和左右分栏比例变化时，平移、旋转/倾斜和缩放仍能按图纸比例恢复。Fab/Subfab 共用相机变换，只保存一份联动视图。

场景 API 由本地 Typescript 服务提供，服务端校验路径、文件后缀、样式值、向量和场景名称，并使用 revision 乐观并发检查及同目录临时文件 + 原子替换写入。原始 XLSX、CSV 和 SVG 文件始终只读。

## 页面可调分割

左侧 CAD 与右侧 SVG 之间的**竖向分割条**可拖动，两侧容器实时改变大小；右侧两幅 SVG 中间的**横向分割条**也可拖动，调整上下区域高度。均支持键盘方向键微调。

右侧默认 SVG 仍为 `PSD_base.svg` 与 `1-3-Octave_base.svg`，保留原图长宽比和中心对齐。初始左右水平分隔线同高度（1:1）。**右侧上下图片独立计算最大缩放**，用 `min(容器宽度, 容器高度 / SVG宽高比)` 获取每栏允许的最大图片宽度；若高度成为限制条件，以高度为准，反之以宽度为准。叠加 SVG 也参与本栏限幅，确保显示完整、不产生横向滚动条。

右侧浮动 legend 中的每条记录均保持 **14px 粗体、左对齐**；右键菜单的一级选项（“颜色”、“关闭”）也以统一宽度左对齐，不修改二级颜色列表的纵向排列。

## SVG 只读与内存改色

`/viewer/assets/` 仅用于**读取原始 SVG**；动态颜色只存在于浏览器当前页面的 Blob 图片中，关闭项目或重载页面后不会写回本地 SVG。为避免多次读取和重复解析，原始 SVG 文本按 URL 缓存在本页内存中；更换颜色、线型或线宽均从同一原始文本重新生成成对 SVG，并释放被替换的 Blob URL。优先识别有曲线/series/trace 等标记的带描边图元；无标记时仅尝试开放多段 path 或 polyline，排除已标识的轴、网格、图例和定义节点；支持常见直接属性、内联 CSS、CSS 类及继承描边。PSD 无法识别曲线时保留旧版仅改色回退；倍频程对全部可见线和点独立改色（含 CSS 填充与引用点符号），线型只针对曲线/线条；倍频程线宽调整同时按选定线宽 / 原始数据线宽中位数（无有效原始宽度则为 1）的倍数放大或缩小各点，围绕点自身中心缩放，保留坐标与引用定义，初始线宽恢复原始点大小。真实 SVG 的曲线标记和复杂 CSS 仍需视觉验证。CI 新增真实 Chromium/WebGL 合成图纸测试，检查两层多长方体、多平面矩形与圆形的俯视和旋转实际边界像素，以及倍频程三类测点大小、中心与恢复行为。`svg_styling.ts` 和服务端 `/viewer/cad-svg-style` 写入路由保持删除。

## CSV 下载

Legend 二级菜单按右侧展示栏实际边界自动向左/右展开，并允许向上移动及滚动。下载按该 legend 对应的父文本框目录、矩形可见文字（或外部测点对应文本框文字）、方向匹配 CSV（大小写后缀兼容），在文件名中正则查找独立14位数字，按真实日期时间比较，等于 SVG 时间或早于且差值严格小于60秒均匹配；精确时间优先，随后按时间差及文件名排序，逐一触发浏览器下载，保留文件名。实际下载目录遵循浏览器设置（通常为用户 Downloads），浏览器可能要求允许多文件下载；不修改 assets 文件。

CSV 附加保险：精确时间匹配的 CSV 全部保留；提前不足60秒的候选必须与精确匹配的 PSD CSV 去除独立14位时间数字后的文件名一致，仅允许独立 PSD 标记替换为 Time（大小写不敏感，其他文本不变）。无精确 PSD 参照则不下载提前文件；多个合格候选仅取时间最接近者，同时间差按文件名排序。先下载全部精确匹配，再下载至多一份提前 Time CSV。

## 开发与双轨验证

源代码位于 `src/`，开发数据位于根目录 `assets/`，根目录保留 `build.ts`、配置文件与 `tests/`。发布产物位于 `dist/`，HTTP 路由 `/viewer/` 不变。

主要模块：

| 文件 | 职责 |
| --- | --- |
| `src/hosts/node.ts`、`build.ts` | 开发入口、前后端完整打包 |
| `src/core/application.ts`、`src/hosts/node.ts` | HTTP / 工作簿 / 场景 API 及独立发布入口 |
| `src/core/xlsx_spatial.ts` | XLSX DrawingML 图元、图片及空间坐标解析 |
| `src/core/cad_service.ts`（校验由 XLSX 解析和共享几何模块负责） | CAD 数据组织与几何校验 |
| `src/core/cad_svg_catalog.ts` | 测点、时间、方向与 SVG / CSV 匹配 |
| `src/shared/browser/cad_viewer.ts` | Three.js 交互、图表叠加与场景恢复 |
| `src/shared/cad_geometry.ts`、`src/shared/browser/cad_ui.ts` | 几何、交互和 SVG 样式辅助逻辑 |
| `src/shared/browser/svg_markers.ts`、`src/shared/svg_calibration.ts` | 曲线拾取、SVG 标记与数据坐标双向换算 |
| `src/core/scene_store.ts` | 场景 JSON 校验及原子增量保存 |

运行 Typescript 测试并生成报告：

```bash
npm test
```

与 `.github/workflows/test.yml` 使用相同的 Node.js 测试组，分别由 Ubuntu 24.04、Windows 和 macOS / Node.js 24 运行（macOS 专测真实 JXA 及服务端，浏览器 WebGL 测试在 Windows/Ubuntu；Windows 真实 cscript）并验证 `cad_viewer.js` 的模块语法。新增 XLSX alt/title 属性测试、BODYv2 子目录时间戳与成对图片安全匹配测试、图像比例尺与分隔条限位测试。测试覆盖图纸解析、零点转换、图片唯一性、形状分类、矩形 X/Y 高度后缀、旋转矩形面积重叠校验、圆与矩形的完全包含/部分相交/完全分离及多矩形相交终止、网页静态资源、两处拖动布局和  HTTP 接口。另使用 `node --test tests/test_cad_geometry.ts tests/test_cad_ui.ts` 对实际浏览器共享的几何、层级选中与响应式 SVG 适配算法执行独立 JS 单元测试。新增独立发布验证：构建后把运行所需文件复制到仓库之外的临时目录，从另一个工作目录直接用原生 osascript 或 cscript 启动独立发布脚本（Windows 自动搜索脚本目录中的清单，也覆盖显式指定清单），验证 XLSX / GIF / SVG / CSV / 场景保存；同时验证重复构建不覆盖 dist/assets 中的工程数据。通过与失败都自动生成并上传 `test_report.md`。

**真实 XLSX 内嵌图片与图元的相对位置，以及右侧两张 SVG 的叠加效果仍需要 Windows 浏览器视觉验证**，CI 无法代替实际资源检查。

