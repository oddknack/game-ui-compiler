# Game UI Compiler

[English](README.md) · [Agent 操作说明](AGENTS.md) · [持续集成](https://github.com/oddknack/game-ui-compiler/actions)

[v0.3.0](docs/releases/v0.3.0.md) · 使用 Bun 1.5.0+ 从源码构建。在相邻目录构建 [Game UI QA v0.7.0](https://github.com/oddknack/game-ui-qa/releases/tag/v0.7.0) 后，可运行[离线自动修复演示](#自动还原检测和修复)。

**先确定布局，再生成素材。** 通过一份页面 JSON 输出线框图、独立生图任务、可交互的离线 HTML、PNG 和 [Game UI QA](https://github.com/oddknack/game-ui-qa) 布局。除了可选的生图服务，工具在本机运行。

当前源码使用 Bun。已发布的历史压缩包请按对应版本内的说明运行。

## 快速开始

使用 Bun 1.5.0+。Linux 缺少系统依赖时，在浏览器安装命令中添加 `--with-deps`。

```sh
bun install --frozen-lockfile
bun --bun playwright install --only-shell chromium
bun run build
bun run demo
bun run verify
```

打开 `runs/demo/preview.html`，点击 Launch。宿主可通过 `document.addEventListener('ui-action', e => console.log(e.detail.id))` 监听动作。预览只发事件，游戏逻辑由宿主实现。

## 批量生成和还原页面

先确定页面布局和文字，再生成独立素材。最终 UI 图由这些素材和数据合成。[批量示例](examples/project.json) 无需生图服务即可体验两个状态。批量构建和解包都要使用新的目录，失败时保留诊断记录，只交付执行成功的版本。

```sh
bun run ui batch examples/project.json runs/plan-01 --plan-only
bun run ui batch examples/project.json runs/build-01
bun run ui unpack runs/build-01/launch/atlas/atlas.json runs/restore-01
bun run ui schema project > runs/project.schema.json
bun run ui schema atlas > runs/atlas.schema.json
```

1. 在 `screens` 中列出最多 100 个页面。`file` 是项目目录内的相对路径。每个页面的素材放在同级 `assets/`。同一页可以用新的 `id` 和 `text` 覆盖已有文字，批量验证不同进度和语言。
2. 先看 `generation.json` 和各页面 `source/` 里的线框图、Agent 数据与独立生图任务。写入同一文件且参数相同的任务会指定一个负责人，其余状态通过 `reuse` 引用。参数冲突会报错。缺图时用下文的生图适配器。批量命令本身不会提交付费任务。
3. 编译器把素材排入 PNG 图集，再按坐标切回独立 PNG，用实际切片渲染页面。打开 `index.html`，点击 **Inspect**，选择图层可查看数据、下载对应素材。**Play** 打开可点击预览。公开交付前核对素材和字体授权，避免把私有提示词和参考图一起公开。
4. 交接时只需复制整个 `atlas/`，包含清单、图集和可选的 WOFF2 字体。解包不需要原工程和生图服务。也可以直接把 `screen.json`、`assets/`、`agent.json`、`layout.json`、`qa.json` 和已审核参考图交给实现 Agent。重新编译时使用 `screen.json`。

| 文件               | 用途                                                                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agent.json`       | 包含绘制顺序、绝对坐标、父级内坐标、文字、动作、点击范围和素材引用。构建后，非九宫格素材还包含等比缩放后的 drawBox 和裁切前透明度 ≥ 8 的 alphaBox。 |
| `atlas/atlas.json` | 运行时页面、图集源像素坐标、各切片 ID 和 RGBA 校验值。                                                                                              |
| `slices.json`      | 实际切出的素材校验值。像素完整性和美术还原度分开验收。                                                                                              |
| `suite.json`       | 将输出目录在本机 127.0.0.1 的 4173 端口提供静态服务后，可用 Game UI QA 独立重拍预览。验收真实游戏需要替换为游戏路由、选择器、存档和独立定稿。       |

**坐标换算**　所有矩形采用 [左, 上, 宽, 高]。视口 W × H、设计稿 w × h，统一缩放系数 `s = min(W/w, H/h)`。位置乘以 s 后加上居中偏移 `[(W-w*s)/2, (H-h*s)/2]`。使用绝对坐标时不要再次叠加父级位置。cover 模式要按元素裁切，保留圆角和九宫格边距。文字和业务状态保持独立。

**外部图集**　先运行 `schema atlas` 查看结构。在运行时页面中为每个素材声明带尺寸的 `<id>.png`，移除提示词与参考图字段。每张 PNG 图集写明文件名、尺寸和互不重叠的整数切片框，ID 必须唯一。外部图集可选填 `rgbaSha256`，省略时无法验证切片和原件的像素一致性。字体与图集清单同级。单张上限 3200 万像素，每页共 1.28 亿像素。图集保留解码后的 sRGB RGBA，和浏览器直接解码原始 WebP 或 JPEG 可能有微小差异。单张扁平截图无法提供被遮挡的像素、分层特效和可编辑文字。

## 设计页面

把 [screen.json](examples/screen.json) 复制到独立项目目录。PNG、JPEG 或 WebP 放在 JSON 同级的 `assets/` 下，文件名不含路径。用 `bun run ui schema > screen.schema.json` 导出结构定义。规划阶段还会检查几何约束、标识和引用。

- 根字段包括 version（固定为 1）、id、designSize（宽、高）、background（六位或八位十六进制颜色）、assets 和 elements。可选 style 会加到每个生图提示词前面。
- 元素必须含 id、role 和 box。坐标按左、上、宽、高排列，单位为设计像素。parent 必须先声明，子元素相对父元素左上角定位。编译后层级展开，按全局 z 和声明顺序叠放，不继承裁剪或变换。标识以英文字母开头，其余可含数字、下划线和连字符。
- asset 引用素材 ID。fit 选择等比完整显示 contain 或等比裁剪 cover。九宫格使用 slice，依次填写上、右、下、左的边距，源像素与设计像素共用。circle 要求正方形并裁剪背景，不能证明素材内部轮廓为正圆。
- fill、radius、text、fontSize、color、stroke、strokeWidth 和 shadow 控制外观。文字为单行，字体取决于系统。点击区使用 button 角色和 action。按最小屏幕检查可点击面积。
- 舞台整体等比居中，剩余空间留边。安全区由宿主预留。截图回归需固定字体、系统、浏览器和视口。

```sh
bun run ui plan examples/screen.json runs/demo
bun run ui build examples/screen.json runs/demo
```

plan 输出 wireframe.svg、assets.json、jobs/images.json、参考图副本和绝对设计坐标 layout.json。build 重新规划，检查尺寸与透明边界，写入 inspection.json，再用 Chromium 生成 preview.html、preview.png 和 audit.json。验收检查位置和尺寸误差是否在 1 个设计像素内、文字是否溢出、按钮中心能否点击。退出码非零时，即使已有文件也应判失败。每个修订使用独立输出目录。下游验收应单独冻结已批准的参考图和布局。

## 验证渲染结果

参照[示例](examples/screen.json)，使用支持局部检查和字体校验的 Game UI QA 源码版。独立审核的参考图和已验收的契约应放在构建目录之外。运行 `bun run demo` 后，准备同尺寸的 `approved.png`。

```sh
bun ../game-ui-qa/dist/cli/index.js scan approved.png runs/demo/preview.png runs/check \
  runs/demo/qa.json --layout runs/demo/layout.json --dom runs/demo/dom.json
```

- 规划阶段输出 `qa.json` 和 `layout.json`。构建阶段还会把实测位置和浏览器计算出的字体属性写入 `dom.json`。命中区域和越界结果见 `audit.json`。验收真实游戏时要重新采集游戏自己的 DOM。
- 文字元素会在 QA 布局中输出 `"noOverflow":"both"`。`dom.json` 记录横纵方向超出的 CSS 像素数，允许 1 像素的舍入误差。
- `avoidOverlapWith` 填需避让的元素 ID，允许边缘接触。检查默认覆盖整个元素。`region` 是元素内部的 [左, 上, 宽, 高]，以设计像素计，编译器会累加父级偏移。可为像素、轮廓、可见字重、高光分别设百分比上限 `limit`，每页最多 256 项。
- 将有授权的 WOFF2 放入 `assets/`，在顶层声明 `"fonts":[{"id":"heading","file":"heading.woff2","weight":700}]`，文字元素设置 `"font":"heading"`。显式 `fontWeight` 必须与所选字体一致。字号与字距 `letterSpacing` 都使用设计像素。预览会嵌入字体，分享前请核对字符覆盖和再分发授权。
- 修改实现之前先固定验收契约。用同一张预览图自比不能证明还原了原稿。

## 接入 generate-image

参考 [art.json](examples/art.json)。需另备可信的、兼容任务清单接口的 generate.ts 和服务凭据。演示和规划无需生图服务。

```sh
bun run ui plan examples/art.json runs/art
bun run ui generate examples/art.json runs/art --provider ../generate-image/generate.ts --id moon
# Review the dry run before this paid request
bun run ui generate examples/art.json runs/art --provider ../generate-image/generate.ts --env ../generate-image/.env --id moon --submit
bun run ui build examples/art.json runs/art
```

待生成素材必须有 prompt，file 为 ID 加 .png，size 为宽高数组，每边 64–3840 且为 16 的倍数，最长边不超过短边三倍。transparent 为真时要求同时存在可见和透明像素。refs 填写 assets 目录内的参考图文件名。可用 --model 指定模型。默认只预演，付费提交需明确 --submit 和单个 --id。保留 .task.json 回执，续查时使用相同命令。换图须换 ID 和文件名，工具不自动重试付费提交。

当前版本接受已编写的 JSON，尚不支持截图反推设计、自动保证美术相似度或导出 Godot 场景。项目采用 MIT 许可。见[贡献指南](CONTRIBUTING.md)与[安全说明](SECURITY.md)。

## 从生图到游戏验收

1. 按 [slices.json 示例](examples/slices.json) 描述透明网格图，按从左到右、从上到下填写素材 ID。图片路径相对于清单，需自行提供。运行 `bun run ui slice slices.json cut-01`，检查独立 PNG 和 `cut-01/slices.json` 的切图坐标。工具在理想分界线左右各 35% 格宽或上下各 35% 格高内寻找透明间隙，默认将 Alpha 低于 8 的像素视为透明，允许单图指定 `alpha`。自动裁掉外围空白并按需等比缩小。请核对图标语义与槽位，程序仅按位置切分。
2. 把合格素材放入页面的 `assets/`。用 `slice` 按上、右、下、左填写源图切线宽度，`sliceScale` 表示每个源像素对应多少设计单位，默认 1。固定尺寸的面板可用 `bun run ui bake screen.json fixed-01` 预拼成独立的二倍图，减少浏览器分数缩放产生的接缝。项目清单指向 `fixed-01/screen.json`。只复制实际引用的素材，单独保留其他状态所需的素材。切图和预拼均需使用新目录。
3. 在工程里配置 [target 示例](examples/devices.json)，运行 `bun run ui batch project.json build-01`。工具只在本地渲染设计，按 DPR 1、等比居中方式生成每个视口的基准 PNG、布局坐标和局部检查区域。将 game-suite.json 和配套文件一起保存在实施目录之外。
4. 接入生成的 runtime.js、agent.json 和独立切片。参见[挂载示例](README.md#from-generated-sheets-to-live-ui)。仅加载可信的编译产物。容器需定位、无内边距、隐藏溢出，底色为 #090919。通过素材 ID 解析 URL，自定义字体按 `uiFont_<id>` 加载。游戏负责绑定真实存档、语言、焦点、无障碍名称和操作回调，退出时断开尺寸监听。
5. 启动真实游戏，用支持基准哈希校验的新版 QA 运行 `game-ui-qa suite build-01/game-suite.json report-01`。游戏验收按 data-layer 定位，suite.json 仅检查预览页。固定浏览器、字体和存档状态，逐一验证交互。整图平均可见色差默认门槛 1%，另看差异像素占比、最差区块、局部细节、触控尺寸和文字溢出。

含 target 的构建还会输出 `delivery/files.json`，按素材 ID 查找交付文件。全不透明图使用无损 WebP，带透明度的图保留基准 PNG 原始字节。透明边缘换格式后，即使解码得到相同颜色，浏览器合成时也可能产生舍入差异。

可用 `target.clicks` 按顺序填写从真实启动页进入目标屏幕的点击选择器，通过 `target.changedPct` 独立限制任意可见变化的像素占比，单位为百分比。两项均传给 Game UI QA 执行。清单内不要填写凭据或个人数据。

不同进度的画面可在 `target.storage` 中添加模拟存档，键值均为字符串。用 `target.timeoutMs` 配置等待时长。这些字段会写入游戏验收清单，禁止填入真实玩家存档或登录令牌。

## 自动还原、检测和修复

先用 Bun 构建两个工具。Game UI QA 需要支持逐场景定帧并在摘要返回参数。离线演示会启动本机服务，生成测试图标，合成图集后重新切出素材，编译设计稿并在独立页面挂载运行时。模拟宿主样式将图标左移 42 像素。适配器从布局失败项找到图层，按 agent.json 复位并复检。只有两种尺寸均先失败、修复后均通过，演示才会成功。每次使用新目录。

```sh
bun run build
QA=../game-ui-qa/dist/cli/index.js
mkdir -p runs
bun run demo:cycle "$QA" runs/first-cycle
bun run ui schema workflow
bun run ui cycle ../studio/workflow.json runs/first --qa "$QA" --adapter ../studio/adapter.js
```

最后一条命令用于接入自己的项目。参考[工作流示例](examples/workflow.json)。可配置 project（相对路径的批量清单）、pairs（动态状态）或二者。纯静态工程的每一项都要有 target。混合工程允许只交付素材的条目，仅统计明确指定的目标与动态对照。对照和游戏须使用不同本地源。对照页应从冻结的设计输入构建。共用绘制引擎或组件的两端可能同时包含相同缺陷。

- 不传适配器时只检测游戏。仅在命令行指定受信任的本地 Bun 程序，它们拥有当前用户权限。[示例适配器](scripts/example-adapter.ts)接收一个请求 JSON 文件路径，内容有阶段、轮次、目标列表、可选交付目录和上一轮摘要路径。restore 负责挂载与绑定，repair 按失败项修复，也可接项目自己的编码 Agent。遇到未知问题以非零退出。修复时不得改动参考、时钟、选择器和阈值。
- 有 project 时先列出缺图，用 `--provider PATH` 预演。缺图时停止交付。取得授权后用新目录，并追加 `--submit --id planet.moon,menu.coin`，只接受完整且准确的缺图归属列表。复用现有素材，修复阶段不重复付费生图。外部整张图集先运行 slice。独立素材自动打包再按坐标切出。
- 每次点击前推进 stepMs，设计端依据两端点击次数差补齐模拟时间。CSS 动画按最后一步后的时间采样。存档、浏览器、字体及事件顺序需要相符。不同尺寸和时刻逐行列出。
- 查看 frozen.json、suite.json、round-N/summary.json 和 cycle.json。要求退出码 0、状态 pass、全帧覆盖、目标齐全、审计通过、平均色差与变化像素占比均不高于 1%。失败重复、证据异常或达到 maxFixes（0 至 3 次）时停止。单张任意截图无法提供遮挡部分、交互逻辑和动画时间信息。

## 源码结构

分离布局校验、素材处理、编译、预览、导出与修复流程。文件操作和验收证据校验各自独立。
