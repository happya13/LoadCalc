'use strict';
// Help lists every supported method. Project views describe only methods in active rows.
globalThis.LoadCalcReportBasis = function ({ guide = false, result, rows, show }, { E, L, methodBasis }) {
  function motorBasis() {
    if (!show.motor) return '';
    const methods = new Set();
    if (!guide) {
      for (const row of rows) {
        if (row.load.motorPoint) methods.add((row.operatingPoint ?? E.motorOperatingPoint(row.load)).method);
      }
      if (!methods.size) return '';
    }
    const lines = [
      L(
        'Motor operating point · For n motors rated at Pn shaft kW each, total shaft output = n × Pn × shaft load fraction x. For x > 0, running input = shaft output ÷ η(x). Motor losses = running input − shaft output. Pe uses rated efficiency ηFL. For multiplier starts, full input kVA = Pe ÷ rated true PF.',
        '电机工作点法 · n 为台数，Pn 为单台额定轴功率，整行轴功率 = n × Pn × 轴负载率 x。x 大于零时，运行电输入 = 整行轴功率 ÷ 工作点效率 η(x)。电机损耗 = 运行电输入 − 整行轴功率。Pe 按额定效率 ηFL 计算。倍率启动时，满载输入 kVA = Pe ÷ 额定真实 PF。',
      ),
      L(
        'Shaft load and efficiency have separate confidence grades. Verify accuracy with independent site readings. If no curve applies, the calculator requests operating data or a different method. It never substitutes rated efficiency automatically.',
        '轴负载率与工作点效率分别标注来源和置信度，精度需用独立现场读数验证。无适用曲线时，系统提示补充工作点数据或换用其他方法，不自动以额定效率代替。',
      ),
    ];
    if (guide || rows.some(({ load }) => load.motorPoint?.pumpPressure)) {
      lines.push(L(
        'Pump head from pressure readings · H = Δp/(ρg) + Δz + Δδ + (v²out − v²in)/(2g) + hL. Each difference is outlet minus inlet. Use a common pressure reference in Pa. z is section elevation and δ is gauge height above its section. Add only losses between each measuring section and its pump flange to hL. Exclude the rest of the system. For the same liquid in both sensing lines, count each height once. Section velocity v = Q/A with Q in m³/s. Missing velocity head can have either sign.',
        '压力表换算泵扬程 · H = Δp/(ρg) + Δz + Δδ + (v²出口 − v²进口)/(2g) + hL。各差值取出口减进口。压力统一基准并换算为 Pa，z 为测量截面高程，δ 为表高减本侧截面高。hL 仅计两侧测量截面至对应泵法兰段损失，排除系统其余管损。两侧引压管充满同种介质时，高差各计一次。截面流速 v = Q/A，Q 取 m³/s。未计入的动压差可能为正或负。',
      ));
      lines.push(L(
        'Mixed pressure example · At local atmospheric pressure of 91.39 kPa, 71.39 kPa absolute at the inlet gives 71.39 − 91.39 = −20 kPa gauge. With 180 kPa gauge at the outlet, Δp = 180 − (−20) = 200 kPa. At 1,000 kg/m³ the pressure term alone is 20.3943 m.',
        '混合基准算例 · 当地大气压为 91.39 kPa，进口绝压为 71.39 kPa，先换为表压 71.39 − 91.39 = −20 kPa。出口表压为 180 kPa，压差为 180 − (−20) = 200 kPa。密度取 1,000 kg/m³ 时，仅压差项为 20.3943 m。',
      ));
    }
    if (guide || rows.some(({ load }) => load.motorPoint?.pumpFlow))
      lines.push(L(
        'Flow per pump · For a volume balance, Q (m³/h) = 3600 × net volume (m³) / elapsed seconds. For corresponding operating points, Q = Q₁ × n/n₁. Confirm the same pump and impeller, similar liquid and adequate cavitation margin. Speed alone cannot establish the operating point. Use simultaneous readings or a balance over the same steady interval.',
        '单泵流量 · 物料衡算按 Q（m³/h）= 3600 × 净输送体积（m³）/ 秒数。相似工况按 Q = Q₁ × n/n₁ 推算，须确认同泵同叶轮、介质性质相近且汽蚀裕度充足。仅凭转速无法确定实际工况，优先采用同步读数或同一稳定时段的衡算值。',
      ));
    if (guide || rows.some(({ load }) => load.motorPoint?.pumpCurve))
      lines.push(L(
        'Pump Q–H–η curve · Use a table matching speed, impeller and fluid. Interpolate head and efficiency linearly between adjacent flows, without extrapolation. Use curve head for comparison only. Interpolated efficiency has its own ±5% relative trial, an engineering assumption separate from the source band. Exact table points omit this trial.',
        '泵 Q–H–η 曲线 · 采用同转速、同叶轮、同介质的表格。按相邻流量点线性插值扬程与泵效率，不外推。曲线扬程仅作对照。插值得到的泵效率另按相对 ±5% 试算，属工程假设，与来源区间分开。命中表点时不做插值试算。',
      ));
    if (guide || methods.has('motorMaster'))
      lines.push(L(
        'MotorMaster+ estimate · η(x) = ηFL × f(x) ÷ f(1), f(x) = ax ÷ (b + x) + cx. Between ratings with the same pole count, interpolate a, b and c linearly in ln(hp).',
        'MotorMaster+ 曲线估算 · η(x) = ηFL × f(x) ÷ f(1)，f(x) = ax ÷ (b + x) + cx。同极数相邻功率档之间，按 ln(hp) 对 a、b、c 线性插值。',
      ));
    if (guide || methods.has('lossSplit'))
      lines.push(L(
        'Loss estimate · P0 is the measured no-load input per motor at rated conditions. Full-load loss D = Pn ÷ ηFL − Pn. Running input = n × [Pn × x + P0 + (D − P0) × x²]. At zero load use n × P0. Copper loss subtraction is for review only. Measured P0 alone cannot confirm loaded accuracy. Check against an independent operating point.',
        '损耗估算 · P0 为额定条件下单台实测空载总电输入，单台满载损耗 D = Pn ÷ ηFL − Pn。运行电输入 = n × [Pn × x + P0 + (D − P0) × x²]。空载时取 n × P0，扣铜后的损耗仅供复核。实测 P0 不能保证带载估算更准，请用独立带载点核对。',
      ));
    return lines.map((line) => `<p>${line}</p>`).join('');
  }

  const formulas = Object.entries(E.methods)
    .filter(([id]) => guide || rows.some(({ method, load }) => method === id && !load.motorPoint))
    .map(([, rule]) => `<p>${L(...methodBasis[rule.labelKey])}</p>`)
    .join('');
  return `<div class="basis">
  ${guide || result.units ? `<p>${L('Equipment input Pe = unit kW × quantity ÷ efficiency.', '设备组满载输入 Pe = 单机功率 × 台数 ÷ 效率。')}</p>` : ''}
  ${formulas}
  ${motorBasis()}
  <p>${L('Assume lagging displacement PF. Sum phase kVA.', '位移功率因数按滞后估算，各相视在功率相加。')} Q = P × tan(arccos DPF) · Iφ = √(I₁² + Ih²) · Sφ = Uφ × Iφ / 1000 · PF = ΣP / ΣSφ${L('. ', '。')}${L('Steady reference = running demand ÷ target utilization.', '稳态规划参考值 = 运行需求 ÷ 目标负载率。')}</p>
  ${show.starting ? `<p>${L('The simultaneous reference removes steps and delays, retaining all motor stages. Prior loads stay on. Multiplier-based starts use full input kVA × current multiplier and starting PF. Other loads connect at running demand.', '同时启动对比取消全部分步和延时，保留各段时长及电流，比较全过程峰值。前序设备保持运行。倍率法启动按满载输入 kVA × 启动电流倍数和启动 PF 计算，其他负载按运行值投入。')}</p>` : ''}
  ${guide || result.rechargeKw ? `<p>${L('UPS AC recharge input is added after the group calculation. Both use the same input PF.', 'UPS 回充交流输入功率按台数另加在折算后的运行输入上，采用相同输入功率因数。')}</p>` : ''}
  ${guide || result.rows.some((x) => x.start?.amps) ? `<p>${L('Known motor line current overrides the multiplier. Starting kVA = per-unit A × quantity × V × phase factor / 1000. Use phase voltage for L–N and √3 × line voltage for balanced motors.', '已知电机启动电流时，启动 kVA = 单台启动线电流 × 数量 × 电压 × 相制系数 ÷ 1000。单相用相电压，三相均分用 √3 × 线电压。')}</p>` : ''}
  <p>${L('Currents assume nominal voltage. Values are rounded after aggregation. No voltage transients, harmonic spectra or neutral harmonic currents are simulated. Starting kVA is a short-duration demand, not a continuous rating.', '电流按额定电压估算，合计后再取舍显示精度。未模拟电压瞬态、谐波频谱及中性线谐波电流。启动 kVA 为短时需求，不能直接作为设备持续额定容量。')}</p>
</div>`;
};
