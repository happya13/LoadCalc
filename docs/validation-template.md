# 负载计算验证记录 / Validation record

English readers can run the [synthetic CSV example](#synthetic-csv-example) from the package root. It demonstrates file parsing and scoring on fictional data. It provides no estimate of field accuracy.

每个设备、参照量、工况组和留出段各填一行，汇总另列。保存原始配对表、脚本、命令和未舍入的逐点差。单独记录反例。小 WAPE 或正负抵消均不能证明物理口径正确。

## 验证前 / Before scoring

- **证据**　记录原文链接、文件哈希、页表或变量、A 公开实测数据集 / B 规范手册 / C 厂家 / D 现场 / E 报告，注明计量边界、设备、介质和适用条件。
- **配对**　列出设备 ID、时钟或试次 ID、采样时长与统计方式、单位和缺项。泵按同点 Q、H、实测 n 及扭矩或有功配对。分清水力功率、泵轴、联轴器、电机端和变频器上游。频率不能代替实测转速。
- **隔离**　固定输入和方法，写明建表与留出规则。禁止用留出功率反求本点效率再验证功率。另列无法配对、越界、缺项和排除原因，计入覆盖率分母。保留原始行，不补值。
- **方向预期**　先写相对于哪个参照、哪一个量会偏高或偏低以及物理理由。没有独立依据则留空。事后解释标注为假说。

## 结果 / Results

| 数据与边界 | 参照量、单位 | 配对数 / 候选数 | WAPE | 有符号偏差率 | 正 / 负 / 零 | 方向 | 机理一致性与理由 | 限制与复现 |
|---|---|---:|---:|---:|---|---|---|---|
| 设备、工况、分段 | 计算量对参照量 | n/N | % | % | +/−/0 | 正、负、混合或全零 | 一致、不一致或无法判定 | 命令、输出与适用边界 |

1. 同单位非负参照，逐点差 e = 计算 − 参照。WAPE = 100 × Σ|e| / Σ参照，有符号偏差率 = 100 × Σe / Σ参照。分母为零两者均无定义。单个零参照仍计入误差与符号。离散点等权，非等长时间窗如需按时长计权须先统一转换成电量。
2. 按未舍入差统计符号，不用均值替代方向。全正或含零且其余为正记正，负同理。正负都有记混合。另核对读数分辨率及数值误差，符号个数不等于统计显著性。
3. 对单向预期，非零差全部同向才记一致，有反例记不一致。无预期、全零或分母为零记无法判定。无样本不评分。方向一致仅支持该条件下的符号解释，无法证明因果或生产精度。对照不同输入时，须分别检查方法之间的差及各方法对独立参照的差。

## 复用 / Reuse

Run from the repository root. Pair by device and trial before scoring. Record coverage and exclusions separately. Set a directional hypothesis only when justified before scoring. The following arithmetic example uses synthetic values.

```js
const { scorePairs, directionFields } = require('./scripts/validation-score.cjs')
const s = scorePairs([{ estimate: 11, reference: 10 }, { estimate: 9, reference: 10 }])
console.log(s.wape, s.bias, ...directionFields(s)) // 10, 0, mixed, 1/1/0, undetermined
```

可选第二参数为 `{ direction: 'positive' 或 'negative', reason: '物理依据' }`。报告中 `null` 显示为无定义，禁止填零。 输入数值或统计结果超出可表示范围时，计算会抛出 `RangeError`。请核对数据和单位，不要将错误转成缺测值。

## 按功率和轴负载率复核 / Power and shaft-load bands

**分档仅供分析。** 1 kW、5 kW 等切点用于整理样本，不能用来界定模型适用范围或承诺精度。25% 轻载提示线属于工程判断，无法据此判定设备在该点的精度是否突变。

先填下表并冻结分档，再计算各档结果。若已看过原试验误差，须标注为回顾性分析。原资料、机组或试次、估算方法、计量边界不同，分别评分。一个方法内部可另报汇总，不把重复使用的工况相加。

| 资料与计量点 | 机组或试次 | 计算方法 | 轴功率依据及额定值 | 分组量与区间 | 计分 / 候选 | 建表及未配对原因 | WAPE / 有符号偏差率 | 平均差 kW | 正 / 负 / 零 | 事后假说与方向相容性 |
|---|---|---|---|---|---:|---|---|---:|---|---|
| 来源、等级、页表 | 设备 ID 或图号 | 输入与隔离 | 表列或预测 P₂ | P₁、轴负载率或流量 | n/N | 原行号、缺项 | % / % | Σe/n | +/−/0 | 相容、有反例或无法判定 |

- 电输入按**参照有功 P₁**分档，单位 kW。采用 `[0,1)`、`[1,5)`、`[5,10)`、`[10,100)`、`[100,200)`、`≥200`，便于区分亚千瓦、小型电机及百千瓦级泵组。参照值只用于事后分组和比较。按参照分组可能改变误差分布，跨档差异还受设备构成影响。
- 轴负载率为本次计算采用的轴功率除以额定轴功率，按额定值的四分之一分档，单位 %。采用 `[0,25)`、`[25,50)`、`[50,75)`、`[75,100]`、`>100`。预测轴负载率仅描述模型工作点。缺依据记 `unknown`。以上分档均为描述用工程假设，不能据此确定物理拐点或统计显著性。
- 分别按 P₁、轴负载率、流量状态汇总，每组在每个维度只出现一次。除建表行外保留全部候选。缺预测或参照的行进入覆盖率分母，维度缺项仅影响该维度归档。空档给 0/0，缺可评分点或参照和为零时百分数无定义。单点只能描述该点。关阀行单列，Q = 0 不能推断 P₂ 或 P₁ 为零。仅在原方法允许且有轴功率时评分。
- 事后符号检查单列。至少两条非零差、参照和为正、所有已配对行均满足假说适用条件，方可描述重复方向。其余记无法判定。非零差全部符合预期记相容，出现反向差记有反例。此规则独立于验证前的机理判断。即使全部低估也不能确认泵磨损、电机铁耗或其他具体损耗的因果贡献。

复用 `scorePowerBands` 时，每次传入一个比较口径的全部非建表候选，功率以 kW 表示。下例为合成数据。

```js
const { scorePowerBands } = require('./scripts/validation-score.cjs')
const groups = scorePowerBands([
  { estimate: 0.8, reference: 0.9, flow: 1, loadPct: 10 },
  { estimate: 1.1, reference: 1.2, flow: 3, loadPct: 20 },
  { estimate: null, reference: 0.6, flow: 0, loadPct: null }
], {
  direction: 'negative', reason: '给定轴功率下轻载损耗估低',
  applies: r => r.loadPct > 0 && r.loadPct < 25
})
console.log(groups.find(g => g.axis === 'shaft_pct' && g.band === '[0,25)'))
```

### 空压机平均电输入

**先确认控制状态，再选区间。** 记录当时控制器实际执行的动作、功率对应的时间段和电表覆盖范围。仅有机型、零供气或一个功率百分比时，先列缺项，不猜测卸载比例。

#### 1　确认控制状态

| 现场动作 | 取值前要核实什么 |
|---|---|
| 定速加卸载 | 确认加载和卸载命令、压力带、电机是否继续运转、是否已完成泄压。压力开关触发卸载后，[加拿大指南](https://www.canada.ca/en/environment-climate-change/services/energy-efficiency/energy-star/energy-efficiency-reference-guide-compressed-air.html#e)列出典型满载功率需求的 15%–35% |
| 进气调节 | 先查调节过程中有无切入卸载。[MEASUR v1.2.6 的两状态模型](https://github.com/ORNL-AMO/MEASUR-Tools-Suite/blob/v1.2.6/docs/dox-content/calculators/compressedAir/operating_cost_calculator.dox#L4-L12)所列 [25%–40%](https://github.com/ORNL-AMO/MEASUR-Tools-Suite/blob/v1.2.6/docs/dox-content/calculators/compressedAir/operating_cost_calculator.dox#L120-L124) 指带进气调节的螺杆机**处于卸载时**的满载轴功率占比。不能仅凭有进气调节阀就选用 |
| 持续节流至零供气 | 进气阀仍在节流控制，尚未切入压力开关触发的卸载。加拿大指南在此工况给出约 70% 的满载功率需求。零供气本身不能证明已放空 |
| 变频 | 查实际转速、最低转速以下切入加卸载还是停机。按实际状态分段，不能从零流量表列值推断待机耗电 |

进气调节和加卸载可以出现在同一台机的不同阶段。两份指南对卸载的描述可能覆盖相同的控制动作，但分母和测试条件不同。三组数不能合并成通用区间。多机联控另记每台机的顺序、压力设定和储气条件。

#### 2　确认功率对应的时间段

| 要求的量 | 合适的读数 |
|---|---|
| 瞬时功率 | 标出相对控制命令的时间及仪表平均窗口。排气压力峰只作时间参照 |
| 充分卸载稳态功率 | 核实已完成泄压、功率趋稳，记录稳态选段依据 |
| 卸载整段平均功率 | 从卸载命令到重新加载、待机或停机，计入泄压过渡。用同步卸载电量除以卸载时长。短周期尤其要用整段均值，缺证据时稳态值只作条件试算 |
| 周期平均功率 | 同一完整周期内各状态电量之和除以周期总时长。多个周期按时长加权。缺待机或停机记录时只报已覆盖时段均值，不补零 |

#### 3　确认计量边界

区分轴功率、电机输入和整包电输入，核对加载分母是额定点还是实测加载均值。电机输入比 = 卸载轴功率比 × 加载效率 ÷ 卸载效率。分别计入两状态的风扇、油泵等实际辅机输入。已给整包有功时，避免重复计损。[DOE 手册](https://www.compressedairchallenge.org/data/sites/1/media/library/sourcebook/Improving_Compressed_Air-Sourcebook.pdf)印刷第 35 页的 15%–35% 是满载马力占比，不能与加拿大指南中的功率需求直接互换。

#### 4　按可比性选择资料

| 顺序 | 可用资料 | 取值和复核 |
|---|---|---|
| 1 | 本机分状态电量与运行时间 | 同表、同窗、同状态的总 kWh ÷ 总 h。连续功率记录须有时标、有效时长和独立状态，按仪表区间定义积分。单次读数单列 |
| 2 | 同站可比机组 | 核对型号与后缀、系列、控制、压力带、冷却、储气、循环节奏和计量边界。分状态按小时加权，仅同系列时标“条件试算” |
| 3 | 厂家性能表 | 同配置、同压力下读定速表第 10、11 项。零流量值按[充分卸载假设](https://us.kaeser.com/download.ashx?id=tcm:46-37894#page=4)使用。[CAGI 注 e 的 ±10%](https://uploads.prod01.oregon.platform-os.com/instances/2032/assets/documents/pdfs/Fixed-Speed-CAGI-FUM-Datasheet-5-26.pdf?updated=1797207256)仅为测试容差。放空阀状态、油温、风扇转速和泄压过渡均可能使现场值偏高 |
| 4 | 手册区间 | 只列与前三步匹配的情景，注明“手册区间估算，现场可能显著偏高，优先核对本机实测或同站可比机组”。不自动填值或取中点 |
| 5 | 缺项 | 报告已知量、缺项和可计算的时段。缺控制依据不套比例，缺时长不报周期平均功率 |

取值次序与证据等级分列。对各状态，复核优先级取决于该状态的持续时间和功率不确定度。若有可比依据，可用“状态小时 × 功率偏差幅度”比较电量影响。未知幅度列缺项。控制方式、占空比或泄压过程改变后应重排。

#### 5　常规四格对照与误差分解

每次比较两套状态功率依据时，先冻结设备、时段、时长、控制状态、计量边界、其他状态输入及留出规则。用同一批可配对窗口填四格。保留全部候选和未配对原因。厂家配置不同则分表。若某格无依据，填“无法判定”，不从目标机电量反求预测功率。

| 情景 | 加载来源 | 卸载来源 | 配对数 / 候选数 | 加载 / 卸载绝对差 kWh | 异号窗数 | A / B / C（kWh） | 机内抵消率 | 平均 kW / 电量 WAPE |
|---|---|---|---|---|---|---|---|---|
| 基准 | 原 | 原 | | | | | | |
| 只换加载 | 新 | 原 | | | | | | |
| 只换卸载 | 原 | 新 | | | | | | |
| 两项都换 | 新 | 新 | | | | | | |

**单个情景内的机内抵消率。** 每台每窗按状态算 ΔE = 预测电量 − 参照电量。A = Σ窗 Σ状态 |ΔE|，B = Σ窗 |Σ状态 ΔE|，C = A − B。机内抵消率 = 100% × (1 − B / A)。只允许同机同窗内抵消。A 为零时无定义。只有总表或分状态参照不全时，抵消率无法判定。

**两个情景间的抵消贡献占比。** 从基准 0 到对照 1，合并绝对差减少量 D = B₀ − B₁ = (A₀ − A₁) + (C₁ − C₀)。以未舍入的 kWh 计算。仅当 D > 0 时，分项改善贡献占比为 100% × (A₀ − A₁) / D，抵消贡献占比为 100% × (C₁ − C₀) / D。基准已有抵消时也要扣除。若 D ≤ 0，报告持平或恶化及各项带符号变化，不报改善占比。两项作用相反时保留负值或超过 100% 的结果。

| 基准 → 对照 | D（kWh） | 分项改善量（kWh） | 抵消量变化（kWh） | 分项改善贡献占比 | 抵消贡献占比 |
|---|---:|---:|---:|---:|---:|
| 同一配对集 | B₀ − B₁ | A₀ − A₁ | C₁ − C₀ | % | % |

- 分状态及合计另列逐窗差、WAPE、有符号偏差率、正负零计数、功率分档和机理判断。按台平均 kW 的 WAPE 与按电量计算的分解分列。两个单项替换的 WAPE 降幅不可相加。
- 加载时间占比和轴负载率分列。无轴功率时记缺项。只有同窗、同边界、同压力与流量基准的独立气量才能核对比功率。
- 循环分析注明压力测点、采样周期和时钟对齐。由有功曲线推定的状态不能独立验证同一曲线。区分短周期和放空阀异常，还需同机同步的加载命令、阀位反馈、油分罐压力、排气压力与整包有功，并结合检修记录核实。

### Synthetic CSV example

以下数据均为虚构。用空目录 `synthetic` 和下面两个 UTF-8 文件演示离线统计工具。各字段不加引号，内容中不含英文逗号。首表的流量单位为 L/s，功率为 kW。第二张表的流量单位为 m³/h，功率为 W。程序会将功率统一为 kW。

Create an empty `synthetic` directory at the package root. Save the two blocks below as UTF-8 files with the specified names. Keep comma-separated fields unquoted. The first file uses L/s and kW. The second uses m³/h and W. The script converts power to kW.

**`synthetic/field-points.csv`**

```csv
scenario,pump,status,Q_Ls,reportedPEL_kW,estimate_kW,shaft_load_pct
primary,demo,paired,50,100,90,30
primary,demo,paired,60,120,108,35
```

**`synthetic/verify-points.csv`**

```csv
analysis,page,figure,role,csvRow,Q_m3h,reported_P1_W,shaft_used_W,estimate_P1_W,note
2p_transfer,1,1,target,2,10,2000,1500,1800,synthetic
4p_motor,2,1,P2_given,3,8,1000,800,900,synthetic
4p_chain,2,1,target,3,8,1000,790,930,synthetic
```

在包根目录执行下列命令。默认输出分组表，`--json` 另含未舍入记录和原 CSV 行号。

```sh
node scripts/verify-service-bias.cjs ./synthetic
node scripts/verify-service-bias.cjs ./synthetic --json
```

Check the `primary` result for unit, axis and band `all`. The two pairs have a reference sum of 220 kW, WAPE of 10%, signed bias of −10% and sign counts of 0/2/0. The tool uses fixed study labels and rating assumptions for its four methods. Those labels describe the expected columns. All values above are fictional.

检查 `primary` 中机组、分组量和区间均为 `all` 的一行。2 个有效配对的参照合计 220 kW，WAPE 为 10%，有符号偏差率为 −10%，正负零计数为 0/2/0。工具固定使用下表的研究名称和额定值假设。示例仅演示统计过程，不能据此推断这些研究的结果。

### 在役与台架资料的复核边界

实际复核需要另行准备原始配对导出，包内不含这两份研究的观测文件与原始预测记录。工具仅对已有配对重新统计，不从报告提取数据或生成预测。请记录采样及预测方法、原始来源和限制，并在核对单位后使用相同的字段格式。

| 口径 | 轴负载率依据 | 事后负向假说与边界 |
|---|---|---|
| COPASA，`primary`，表 18、19 | 预测轴功率 / 258 kW | 同一流量、扬程下，在役组合效率若低于资料值，则模型会低估输入。无逐点转速确认。 |
| 葡萄牙两极，`2p_transfer` | 预测轴功率 / 7.5 kW | 目标试次组合效率若低于建表试次，则可能低估。试验条件有差异。目标 P₂ 与 P₁ 成固定比例，禁用作预测或分档依据。 |
| 葡萄牙四极，`4p_motor` | 表列 P₂ / 5.5 kW | 仅检查低于 25% 时的低估损耗假说。表列 P₂ 的独立性仍受原资料限制。 |
| 葡萄牙四极，`4p_chain` | 预测轴功率 / 5.5 kW | 同一轻载假说还受泵效率估计偏差影响。四极两条路径复用工况，叶轮配置按图号分列。 |

两份材料均为 E 级报告。[Vilanova 2012](https://repositorio.unesp.br/handle/11449/106398) 报道在役电机吸收功率，[Fonseca 2018](https://repositorio-aberto.up.pt/server/api/core/bitstreams/ee816f25-89e0-4cf3-ae7a-b45a8660c69b/content) 为实验室供电侧有功。两者的偏差不得互作生产校准系数。
