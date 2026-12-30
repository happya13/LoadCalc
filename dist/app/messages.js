'use strict';
// Translate typed errors at the UI boundary. Keep the original code in the domain layer.
globalThis.LoadCalcErrorText = function ({ E, L, features, label, motorError }, { hasStore, simulationMessage }) {
  return function errorText(e) {
    if (e.field === 'timeSeries') return simulationMessage(e) ??
      L('Check the load profiles in the original file.', '请用启用时序仿真的版本检查原文件中的周期设置。');
    if (!hasStore && (features.projects || features.templates) && !(e instanceof E.ValidationError))
      return L('Local storage unavailable. Export JSON.', '本地存储不可用，请导出 JSON。');
    if (e.code === 'templateDamaged' && !features.projects)
      return L('Unreadable templates. Enable Projects to recover the originals.',
        '模板库无法读取。请启用项目管理以恢复原始数据。');
    if (e.code === 'templateDamaged')
      return L(
        'Cannot read the template library. Open Projects → Data recovery. You can still export the project alone.',
        '模板库无法读取，请进入「项目管理 → 数据恢复」。仍可单独导出项目 JSON。',
      );
    if (e.code === 'templateConflict')
      return L(
        'The template library changed or is unreadable. Reload before saving.',
        '模板已更改或无法读取，请重新加载后再保存。',
      );
    if (e.name === 'QuotaExceededError' || e.name === 'SecurityError')
      return L('Storage unavailable. Export JSON.', '本地存储不可用，请导出 JSON。');
    if (e instanceof E.ValidationError) {
      const motor = motorError(e);
      if (motor) return motor;
      const f = label(e.field);
      const planErrors = {
        missingPlan: ['Missing starting plan.', '工况缺少启动计划。'],
        emptyStep: ['Empty step in starting plan.', '工况启动计划含空步骤。'],
        unknownStepLoad: ['Unknown load in starting plan.', '工况启动计划引用了不存在的负载。'],
        inactiveStepLoad: ['Inactive load in starting plan.', '工况启动计划含停用负载。'],
        duplicateStepLoad: ['Duplicate load in starting plan.', '工况启动计划重复引用了负载。'],
        missingStepLoad: ['Active load missing from starting plan.', '工况启动计划遗漏了投入负载。'],
      };
      if (Object.hasOwn(planErrors, e.code)) return L(...planErrors[e.code]);
      if (e.code === 'motorBasis')
        return L(
          'Use the operating point only for motors. Remove any additional load factors.',
          '工作点法仅适用于电机，请移除额外的负载系数。',
        );
      if (e.code === 'inconsistent')
        return e.field === 'phase'
          ? L(
              'Clear L1/L2/L3 assignments before switching to a single-phase supply.',
              '请先将已指定相别的负载改为跟随供电，再切换为单相。',
            )
          : L(
              'True PF × √(1 + THDi²) exceeds 1. Verify PF and THDi.',
              '真实 PF × √(1 + THDi²) 超过 1，请核对 PF 定义及 THDi。',
            );
      if (e.field === 'pfBasis') return L('True PF requires THDi.', '选择真实功率因数时须填写 THDi。');
      if (e.field === 'id' && e.code === 'text' && e.max === 256)
        return L(
          'Use a nonblank load ID of up to 256 characters, without line breaks or NUL.',
          '负载内部编号须为非空文本，最多 256 个字符，不可含换行或空字符。',
        );
      if (e.code === 'range' || e.code === 'integer')
        return L(
          `${f}: enter ${e.code === 'integer' ? 'an integer' : 'a number'} from ${e.min} to ${e.max}.`,
          `${f}：请输入 ${e.min} 到 ${e.max} 的${e.code === 'integer' ? '整数' : '数值'}。`,
        );
      if (e.code === 'version')
        return L(
          `Unsupported file version. Expected v${E.fileVersion}.`,
          `文件版本不受支持，请使用 v${E.fileVersion} 格式。`,
        );
      if (e.code === 'text')
        return L(`${f}: enter 1–${e.max} characters.`, `${f}：请输入 1–${e.max} 个字符。`);
      if (e.code === 'count')
        return L(`${f}: allowed count is ${e.min}–${e.max}.`, `${f}：数量应为 ${e.min}–${e.max}。`);
      if (e.code === 'duplicate') return L(`${f} must be unique.`, `${f} 不得重复。`);
      return L(`Please check ${f}.`, `请检查${f}。`);
    }
    return e.message || L('Unable to complete this action.', '无法完成此操作。');
  };
};
