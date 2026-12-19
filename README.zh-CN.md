# Game UI Compiler

[English](README.md) · [Agent 操作说明](AGENTS.md) · [持续集成](https://github.com/oddknack/game-ui-compiler/actions)

**先确定布局，再生成素材。** 通过一份页面 JSON 输出线框图、独立生图任务、可交互的离线 HTML、PNG 和 [Game UI QA](https://github.com/oddknack/game-ui-qa) 布局。除了可选的生图服务，工具在本机运行。

## 快速开始

使用 Node 22.13+ 或 24 和 pnpm 11.5.1。Linux 缺少系统依赖时，在浏览器安装命令中添加 `--with-deps`。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install --only-shell chromium
pnpm build
pnpm demo
pnpm verify
```

打开 `runs/demo/preview.html`，点击 Launch。宿主可通过 `document.addEventListener('ui-action', e => console.log(e.detail.id))` 监听动作。预览只发事件，游戏逻辑由宿主实现。

## 设计页面

把 [screen.json](examples/screen.json) 复制到独立项目目录。PNG、JPEG 或 WebP 放在 JSON 同级的 `assets/` 下，文件名不含路径。用 `pnpm ui schema > screen.schema.json` 导出结构定义。规划阶段还会检查几何约束、标识和引用。

- 根字段包括 version（固定为 1）、id、designSize（宽、高）、background（六位或八位十六进制颜色）、assets 和 elements。可选 style 会加到每个生图提示词前面。
- 元素必须含 id、role 和 box。坐标按左、上、宽、高排列，单位为设计像素。parent 必须先声明，子元素相对父元素左上角定位。编译后层级展开，按全局 z 和声明顺序叠放，不继承裁剪或变换。标识以英文字母开头，其余可含数字、下划线和连字符。
- asset 引用素材 ID。fit 选择等比完整显示 contain 或等比裁剪 cover。九宫格使用 slice，依次填写上、右、下、左的边距，源像素与设计像素共用。circle 要求正方形并裁剪背景，不能证明素材内部轮廓为正圆。
- fill、radius、text、fontSize、color、stroke、strokeWidth 和 shadow 控制外观。文字为单行，字体取决于系统。点击区使用 button 角色和 action。按最小屏幕检查可点击面积。
- 舞台整体等比居中，剩余空间留边。安全区由宿主预留。截图回归需固定字体、系统、浏览器和视口。

```sh
pnpm ui plan examples/screen.json runs/demo
pnpm ui build examples/screen.json runs/demo
```

plan 输出 wireframe.svg、assets.json、jobs/images.json、参考图副本和绝对设计坐标 layout.json。build 重新规划，检查尺寸与透明边界，写入 inspection.json，再用 Chromium 生成 preview.html、preview.png 和 audit.json。验收检查位置和尺寸误差是否在 1 个设计像素内、文字是否溢出、按钮中心能否点击。退出码非零时，即使已有文件也应判失败。每个修订使用独立输出目录。下游验收应单独冻结已批准的参考图和布局。

## 验证渲染结果

参照[示例](examples/screen.json)，使用支持局部检查和字体校验的 Game UI QA 源码版。独立审核的参考图和已验收的契约应放在构建目录之外。运行 `pnpm demo` 后，准备同尺寸的 `approved.png`。

```sh
node ../game-ui-qa/dist/cli/index.js scan approved.png runs/demo/preview.png runs/check \
  runs/demo/qa.json --layout runs/demo/layout.json --dom runs/demo/dom.json
```

- 规划阶段输出 `qa.json` 和 `layout.json`。构建阶段还会把实测位置和浏览器计算出的字体属性写入 `dom.json`。命中区域和越界结果见 `audit.json`。验收真实游戏时要重新采集游戏自己的 DOM。
- 文字元素会在 QA 布局中输出 `"noOverflow":"both"`。`dom.json` 记录横纵方向超出的 CSS 像素数，允许 1 像素的舍入误差。
- `avoidOverlapWith` 填需避让的元素 ID，允许边缘接触。检查默认覆盖整个元素。`region` 是元素内部的 [左, 上, 宽, 高]，以设计像素计，编译器会累加父级偏移。可为像素、轮廓、可见字重、高光分别设百分比上限 `limit`，每页最多 256 项。
- 将有授权的 WOFF2 放入 `assets/`，在顶层声明 `"fonts":[{"id":"heading","file":"heading.woff2","weight":700}]`，文字元素设置 `"font":"heading"`。显式 `fontWeight` 必须与所选字体一致。字号与字距 `letterSpacing` 都使用设计像素。预览会嵌入字体，分享前请核对字符覆盖和再分发授权。
- 修改实现之前先固定验收契约。用同一张预览图自比不能证明还原了原稿。

## 接入 generate-image

参考 [art.json](examples/art.json)。需另备可信的、兼容任务清单接口的 generate.mjs 和服务凭据。演示和规划无需生图服务。

```sh
pnpm ui plan examples/art.json runs/art
pnpm ui generate examples/art.json runs/art --provider ../generate-image/generate.mjs --id moon
# Review the dry run before this paid request
pnpm ui generate examples/art.json runs/art --provider ../generate-image/generate.mjs --env ../generate-image/.env --id moon --submit
pnpm ui build examples/art.json runs/art
```

待生成素材必须有 prompt，file 为 ID 加 .png，size 为宽高数组，每边 64–3840 且为 16 的倍数，最长边不超过短边三倍。transparent 为真时要求同时存在可见和透明像素。refs 填写 assets 目录内的参考图文件名。可用 --model 指定模型。默认只预演，付费提交需明确 --submit 和单个 --id。保留 .task.json 回执，续查时使用相同命令。换图须换 ID 和文件名，工具不自动重试付费提交。

当前版本接受已编写的 JSON，尚不支持截图反推设计、自动保证美术相似度或导出 Godot 场景。项目采用 MIT 许可。见[贡献指南](CONTRIBUTING.md)与[安全说明](SECURITY.md)。
