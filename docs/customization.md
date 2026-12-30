# 定制 LoadCalc

先选一个预设运行。下面的命令在仓库根目录执行，需要 Node.js 18 或更高版本。

```sh
npm run check:profile -- lite
npm run build:profile -- lite
```

第一条命令校验配置和资源路径，列出最终流程、功能、插件和裁剪文件。第二条命令打印新建的目录。在这个目录中执行 `node server.cjs`，打开 [本地站点](http://127.0.0.1:4173/)。如果已有服务占用端口，先设置 `PORT`。也可将生成的 `dist/` 整体部署到静态站点。修改功能后回到源码重新生成。

| 预设 | 适用任务 | 主要差异 |
| --- | --- | --- |
| `full` | 综合负载计算 | 默认开启全部内置功能 |
| `lite` | 快速估算 | 项目、清单、基础结果、本机项目管理、帮助 |
| `electrical` | 配电设计 | 配电、启动、复核与报告，关闭时序和实测 |
| `generator` | 候选容量初筛 | 在电气设计版基础上增加手填 kVA 比较 |
| `energy` | 能耗分析 | 保留时序和实测，关闭启动顺序编辑 |

容量插件没有发电机数据库。它以运行视在功率除以目标负载率，只比较稳态规划值。另行复核启动、保护、环境降额和厂家限值。

## 改成自己的工具

在源码的 [dist/config](../dist/config/) 中修改所需文件，运行 `npm start` 刷新预览。源站按 `app.js` 的配置启动。构建时可省略预设参数，命令行给出的预设只作用于本次输出。

| 文件 | 修改内容 |
| --- | --- |
| [app.js](../dist/config/app.js) | `profile`、品牌 `name`、本地图标 `logo`、初始语言 `language`、存储前缀 `storagePrefix` |
| [profiles.js](../dist/config/profiles.js) | 新增预设。每项以完整功能为基础，写出差异 |
| [features.js](../dist/config/features.js) | 覆盖当前预设的开关。缺省值跟随预设 |
| [workflow.js](../dist/config/workflow.js) | 先 `project`、`loads`，之后可调整 `sequence`、`results`、`report` 的顺序。启用的步骤须各出现一次 |
| [defaults.js](../dist/config/defaults.js) | 新项目供电、新增负载的设备参数、启动方式及需要系数。范围取自 `engine.fields` |
| [theme.css](../dist/config/theme.css) | 主按钮、选中状态、品牌色、字体及背景 |
| [report.js](../dist/config/report.js) | 默认 `standard` 或 `full`、章节和签署人。章节只改打印内容 |
| [plugins.js](../dist/config/plugins.js) | 工具入口和附加报告表格 |
| [methods.js](../dist/config/methods.js) | 页面、试算和时序 Worker 共用的计算规则 |

### 只为一个版本增加打印功能

在 `dist/config/profiles.js` 末尾追加下面两行，复用精简版的开关。其余预设保持原样。

```js
const profiles = globalThis.LoadCalcSettings.profiles;
profiles['lite-print'] = { ...profiles.lite, reporting: true };
```

```sh
npm run check:profile -- lite-print
npm run build:profile -- lite-print
```

检查结果应显示 `project → loads → results → report`。完整的 `workflow.js` 可以保留，禁用步骤会自动跳过。

功能默认开启，先应用选定的预设，再应用 `features.js` 的全局覆盖。命令行只替换预设名称。假如要给所有版本启用打印，才需要在 `features.js` 设置 `reporting: true`。插件还会按 `config/plugins.js` 中的 `profiles` 名单筛选。复制、改名或删除预设时请同步检查该名单。

要把新版本设为默认并换上自己的品牌，在 `dist/config/app.js` 中将 `app` 对象替换为以下内容。品牌设置对该份源码的所有预设生效。

```js
{
  profile: 'lite-print',
  name: 'happyH Power',
  language: 'zh',
  logo: 'loadcalc.svg',
  storagePrefix: 'happyh-power',
}
```

保存过的语言优先于初始语言。相同站点的不同路径共享浏览器存储。更改前缀会使用独立的项目、模板、草稿及语言记录，原数据留在原空间。迁移前导出 JSON。前缀用于命名，有权限访问同一站点的脚本仍能读取存储。

## 功能边界

- `distribution` 控制配电树、工况及参数库，`sequencing` 控制启动分组和分段定时，`motorCalculation` 控制高级工作点。普通电机和已有启动冲击仍然参与计算。
- `simulation` 控制时序仿真。关闭后同时关闭 `measurements`。只关闭实测仍可仿真、导出曲线 CSV。显式启用实测且关闭时序会报配置错误。
- `analysis` 控制详细分析与敏感性试算，基础结果始终可见。`reporting` 控制报告，`guide` 控制帮助，`editionDevices` 控制基础发行版附带的工具。
- `projects: false` 关闭本地项目管理、保存和草稿。离开前导出项目 JSON。`templates` 独立控制模板库。停用时导入含模板备份只会读取项目，请保留原始备份。
- 预设不会改变内置公式或项目 JSON V1。隐藏的工况和启动设置仍按原有模型参与计算。被禁用编辑器管理的复杂行会提示只读。精简构建省略部分界面脚本、样例和 Worker，保留建模与文件校验代码。
- 功能开关控制界面和操作，无法隔离同源脚本。构建前应检查源文件和新增素材，保留 `LICENSE`、`THIRD_PARTY.md` 以及对应的静态副本。

## 按任务找代码

下面的路径均相对于 `dist/`。常规配置和插件开发优先使用 `config/`。

| 需要修改的行为 | 从这里开始 | 建议验证 |
| --- | --- | --- |
| 首页示例、中文名称 | [engine/sample.js](../dist/engine/sample.js) | `defaults()` 和 `defaults('zh')` 返回独立项目 |
| 内置公式和自定义算法校验 | [engine/methods.js](../dist/engine/methods.js) | 对照页面、Node、Worker 的已知结果 |
| 启动步骤、增删负载 | [engine/schedule.js](../dist/engine/schedule.js) 处理数据，[app/sequence.js](../dist/app/sequence.js) 处理按钮和拖动 | 基础步骤、其他工况和独立周期保持正确 |
| 新增、编辑、删除负载 | [app/loads.js](../dist/app/loads.js) 打开和提交，[load-editor.js](../dist/load-editor.js) 组织表单 | 取消后清单保持原样 |
| 切换设备类型、功率口径 | [editor/equipment.js](../dist/editor/equipment.js) | 手填值、临时字段、切换语言 |
| 电机工作点、泵、代表工况 | [motor-point.js](../dist/editor/motor-point.js)、[pump.js](../dist/editor/pump.js)、[duty-picker.js](../dist/editor/duty-picker.js) | 曲线插值、压力确认、导出再打开 |
| 本地项目、模板库 | [app/projects.js](../dist/app/projects.js)、[app/templates.js](../dist/app/templates.js) | 跨标签页更新、损坏恢复、历史版本 |
| 文件导入、示例和确认 | [app/files.js](../dist/app/files.js)、[app/dialogs.js](../dist/app/dialogs.js) | 取消、迟到回包、备份失败后重试 |
| 导入错误和校验提示 | [app/messages.js](../dist/app/messages.js) | 中英文提示与错误码 |
| 公式说明、帮助、打印 | [basis.js](../dist/report/basis.js)、[guide.js](../dist/report/guide.js)、[print.js](../dist/report/print.js) | 结果页和 PDF 内容、缺失章节提示 |
| 实测对比、曲线导出 | [measurements-ui.js](../dist/simulation/measurements-ui.js)、[csv-jobs.js](../dist/simulation/csv-jobs.js) | 取消导入、关闭实测后导出 CSV |

`app.js` 集中创建各模块并持有当前项目。操作模块通过 `getState()` 读取最新状态，使用传入的提交函数更新项目。涉及覆盖数据时，`dialogs.ask` 让待确认的操作携带自己的数据。切换语言只重绘确认内容，取消时释放该操作。

### 在构建中裁剪界面模块

在 [index.html](../dist/index.html) 的脚本或样式标签上声明已有开关。以下是打印模块的登记方式。

```html
<script src="report/print.js" data-feature="reporting"></script>
```

静态源码预览会加载全部脚本。构建时才会移除关闭功能的标签和文件，因此调用处也需要检查开关。共享计算、数据校验等必需模块不标注开关。按需加载的 Worker 和示例在 [build-profile.cjs](../scripts/build-profile.cjs) 的 `runtimeFiles` 中登记。新增工具插件只需登记插件描述和本地脚本。

## 增加工具或计算规则

以 [capacity.js](../dist/plugins/capacity.js) 为最小示例。在 `dist/plugins/` 新增脚本，在 `config/plugins.js` 的 `plugins` 列表登记。`id` 使用小写字母开头的字母、数字和短横线，避免与已有路由重复。`title`、`shortTitle`、`description` 为英文、中文二元组。省略 `profiles` 会在所有预设中启用。

`scripts` 使用相对于 `dist/` 的本地路径，按顺序导入，`entry` 指向注册在 `globalThis` 上的对象。接口版本 `version: 1`。可选 `style` 指向 CSS，`data` 指向非空 JSON 数组。显式列出构建使用的资源，额外动态导入和 CSS 内引用的文件不会自动复制。

`mount(container, context)` 可同步或异步运行。`context.project` 和 `context.load` 是当前项目和结果的副本，`requires` 可声明必需的结果字段。`state` 在切换项目时重置。`items` 是可复用的本地数据，应按只读处理。`L(en, zh)` 切换语言，`fmt` 格式化数值，`esc` 转义文本。避免直接把项目输入插入 HTML。加载或挂载失败可在工具页重试。

附加报告章节用 `reportSections`，每项提供 `id`、双语 `title` 与同步 `rows({ project, result, lang })`。返回 `[[标签, 值]]`，标签用字符串，值支持字符串、有限数字和布尔值。返回空数组跳过该章节。某章失败会标出缺项，其他章节继续生成。

要让新算法参与总计，参考 `config/methods.js` 中的 `fixed7` 示例。函数须为纯函数且能在 Worker 运行。页面、试算和时序从同一文件加载。Node 使用以下入口。

```js
const { engine, store, reportData, timeSeries } = require('./dist/engine-runtime.js');
const project = engine.defaults();
const result = engine.calculate(project);
console.log(reportData.build(project, result).rows.length);
```

算法和插件属于受信任的部署代码。项目 JSON 仅携带数据。使用自定义算法的文件需要相应算法才能打开，修改公式时建议更换方法 ID，并保留旧实现供迁移。公式、模块和 Worker 同步部署，刷新页面再继续编辑。

## 验证定制结果

1. 修改前用 `npm test` 验证原版基线。按[贡献说明](../CONTRIBUTING.md)安装 Chromium 测试环境。`tests/profiles_workflow.py` 断言五种原版预设，`tests/methods_workflow.py` 在测试中注入固定 7 kW 的示例算法。两者的期望值需要随业务定制调整。
2. 修改后运行 `npm run check:profile`，核对生效的开关和工具。运行 `npm run build:profile`，用生成目录的 `node server.cjs` 检查实际交付内容。试填、保存、重开、导出再导入，对照原文件的启动步骤、周期和结果。
3. 自定义计算方法需要单独准备已知输入和预期输出，对比 Node、页面、报告和 Worker。配置检查只校验登记和文件依赖。若调整编辑器，可对默认站点运行 `python tests/editor_modules_workflow.py` 验证泵和电机输入。
4. 打印前检查是否存在缺项、只读设置或试算失败。回滚时换回原静态目录和原存储前缀，使用相同方法定义核对备份。

出现配置错误时页面会标出字段。检查 `index.html` 的脚本顺序以及 `configuration.js` 中相应校验规则。新增完整页面优先用插件。需要增加内置开关时同步检查 `feature-access.js`、相应渲染模块、构建资源清单和工作流测试。
