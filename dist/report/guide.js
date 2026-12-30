'use strict';
// Help can render without calculating a project or building the report model.
globalThis.LoadCalcReportGuide = function (show, ui, loadTable) {
  const { E, L, label, starts, devices, features = {} } = ui;
  const sections = [];
  const paragraph = (text) => `<p>${text}</p>`;
  const topic = (title, body) => sections.push(`<details><summary>${title}</summary>${body}</details>`);
  topic(
    show.starting ? L('Project, supply and starting sequence', '项目、供电与启动顺序') : L('Project and supply', '项目与供电'),
    paragraph(L('Use a separate project for each supply or voltage. Enter line-to-line voltage for three phases. Altitude and temperature are recorded without automatic derating. The voltage dip is a limit only.', '不同电压或独立供电点请分项目计算。三相填线电压，单相填实际供电电压。海拔与温度仅记录，不自动降额。电压骤降仅记录限值。')) +
    (show.starting ? paragraph(L('Drag cards between steps or use Move to. Hold a card outside all steps for two seconds to create a step. Split a quantity into separate entries to stagger starts. Up to 200 entries and 20 steps per project.', '拖动设备卡片或使用“移至”更换步骤，拖到步骤框外停留两秒可新增步骤。相同设备分批投入时请分行填写。每项目最多 200 项、20 步。')) : ''),
  );
  if (show.distribution) {
    const steps = show.starting ? L(
      ' Each mode keeps its own starting sequence and removes empty steps.',
      '各工况独立保存启动顺序，空步骤自动删除，后续步骤依次前移。',
    ) : '';
    topic(ui.distribution.title(),
      paragraph(L('Project contribution = local active power × cumulative Kp. Select a node path in the schedule to locate it.', '项目贡献 = 折算前有功 × 累计 Kp。点击清单中的节点路径可定位到配电树。')) +
      paragraph(L(
        'Assign loads to nodes. At each level multiply the sums of child outputs and local demand by Kp and Kq respectively. Each mode combines only its enabled loads. New entries are on in every mode.',
        '在配电树中分配负载。各层汇总直属负载及下级输出后，有功、无功分别乘 Kp、Kq。每个工况只计入勾选的负载，新增条目默认在所有工况中投入。',
      ) + steps) +
      paragraph(L('For utilization loads directly on the same node, use unit input p and count n. Group Kmax replaces row values. Matrix lookup uses bilinear interpolation and reverts to row values outside the table.', '同一节点直属利用系数法设备按单台满载电输入 p 和数量 n 统计，整组 Kmax 覆盖逐行值。矩阵采用双线性插值，越界时退回逐行值。') + ' ne = (Σnp)² / Σ(np²) · KuΣ = Σ(npKu) / Σ(np)'),
    );
  }
  if (features.simulation !== false) {
    const meters = features.measurements !== false;
    topic(
      meters ? L('Load profiles and meter comparison', '时序仿真与实测对比') : L('Load profiles', '时序仿真'),
      paragraph(L('Set a first start and a repeating sequence of states per load. Enter total input kW and displacement PF for the whole row. Unscheduled loads keep their static contribution. Include startup as a separate state if needed.', '为设备设置首次投入时间和循环状态，每个状态填写整行总输入 kW 和位移功率因数。未设周期的设备保持稳态贡献。如需模拟启动，请单独添加启动状态。')) +
      (meters ? paragraph(L('Import start_s,kw from the same metering point, with average kW for each complete window. WAPE is total absolute error divided by total measured kW. A trial multiplier uses the first 70% of matches. Compare errors on the remaining windows before applying any changes.', '在同一计量点采集各完整窗口平均有功，按 start_s,kw 导入。WAPE 为绝对误差之和除以实测值之和。用前 70% 的匹配窗口试算倍率，在剩余窗口对比调整前后的误差。')) : ''),
    );
  }
  if (features.analysis !== false) {
    const ranges = show.distribution
      ? L('The theoretical range ranks single-input trials by their effect on active power in the current mode. For Kd, Ku, Kmax and W/m², tag the parameter source. A group Kmax uses the group or matrix source. Include a building type for W/m². Check missing bands before using the ranking. Joint deviations can exceed the displayed range.', '理论有功范围按单参数试算引起的当前工况有功范围宽度排序。请在 Kd、Ku、Kmax、W/m² 的参数依据中标明来源，整组 Kmax 请标在节点或矩阵依据中。W/m² 还需标明建筑类型。使用排序前请检查缺项。多个参数同时偏离时，结果可能超出所示范围。')
      : L(
          'The theoretical range varies one input at a time. Record parameter sources and check missing inputs. Joint deviations can exceed the displayed range.',
          '理论有功范围每次只改变一项输入。请标明参数来源、核对缺项。多个参数同时偏离时，结果可能超出所示范围。',
        );
    topic(L('Engineering checks', '精算与校验'),
      paragraph(ranges) +
      paragraph(L('Use unique equipment IDs. Enter a common coverage label for area estimates and equipment serving the same zone. Suspected duplicates are flagged for review. Sensitivity varies one input at a time. Source coverage is not measured accuracy.', '同一设备编号不得重复。将面积估算与可能已含在内的设备填写相同覆盖范围，系统会提示核对。敏感性试算每次只改变一项参数。来源记录仅供复核，精度需用实测数据验证。')) +
      paragraph(L('Use L1–N, L2–N or L3–N for a single-phase branch. Split equipment across rows to assign different phases. Enter input-side THDi with displacement or true PF. Harmonic RMS magnitudes add within each phase. Neutral current includes the fundamental only.', '三相系统内，单相回路可指定 L1–N、L2–N、L3–N，跨相设备请拆行。填交流输入侧 THDi 时选择位移或真实 PF。相内谐波有效值按幅值相加，中性线仅计算基波。')) +
      (show.starting ? paragraph(L('Each motor may start at a specified offset within its step and have one or two constant-current stages. All rows in that step start after the previous step has settled.', '电机可设置步内延时、首段时长和第二段电流、功率因数、时长。按恒定有效值分段叠加，待上一步稳定后进入下一步。')) : ''),
    );
  }
  topic(show.motor ? L('Load and motor calculations', '负载与电机工作点计算') : L('Load calculations', '负载计算方法'),
    LoadCalcReportBasis({ guide: true, show }, ui),
  );
  topic(L('Default starting assumptions', '默认电机启动假设'),
    loadTable(
      [label('start'), label('startFactor'), label('startPf')],
      Object.entries(E.starts).map(([k, v]) => [L(...starts[k]), v.factor + '×', v.pf]),
    ) + paragraph(L('Use custom starting data to override these estimates with equipment data.', '选择自定义启动方式，可用设备实际参数替代经验值。')),
  );
  return `<section class="card"><div class="card-body doc">${sections.join('')}${devices.guide()}</div></section>`;
};
