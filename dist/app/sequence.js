'use strict';
// Buttons, dropdowns and drag gestures use the same sequence operations.
globalThis.LoadCalcSequenceActions = function (ui, { getState, dialogs, commit }) {
  const { E, $, L, select, fmt, toast, showError, errorText } = ui;
  function applySequence(next, message) {
    const previous = getState().result.peakS;
    commit(next);
    const { result } = getState();
    const peak = result.peak
      ? `${L('Starting peak', '启动峰值')} ${fmt(previous, 2)} → ${fmt(result.peakS, 2)} kVA · ${L('Step', '步骤')} ${result.peak.step}`
      : '';
    toast([message, peak].filter(Boolean).join(' '));
  }
  function moveEquipment(id, target) {
    const { project } = getState();
    const next = E.moveLoad(project, id, target);
    if (next !== project) applySequence(next, L('Equipment moved.', '设备已移动。'));
  }
  function createStepFromEquipment(id) {
    const { project } = getState();
    const next = E.addStepWithLoad(project, id);
    if (next === project) return toast(L('Already in its own last step.', '该设备已单独位于最后一步。'));
    const reordered = E.sequenceSteps(next).length === E.sequenceSteps(project).length;
    applySequence(next,
      reordered
        ? L('Step moved to the end.', '已将该步骤移至末尾。')
        : L('New step created for this equipment.', '已为该设备新建步骤。'),
    );
  }
  function moveGroup(from, to) {
    applySequence(E.moveStep(getState().project, from, to), L('Starting group reordered.', '启动分组顺序已更新。'));
  }
  function canAddStep() {
    const { project, result } = getState();
    return (project.network?.cases.length ? result.steps.length : project.stepCount) < E.limits.steps;
  }
  function addStep() {
    if (!canAddStep()) return;
    const { project, result } = getState();
    if (!project.network?.cases.length) return commit({ ...project, stepCount: project.stepCount + 1 });
    dialogs.ask({
      title: ['Add a starting step', '新增启动步骤'],
      message: () =>
        L(
          'Choose a load to move to the last step in this mode. Its previous step is removed if empty.',
          '请选择移至当前工况末尾的负载。原步骤移空后将自动删除。',
        ),
      fields: () => select(
        'stepLoad',
        $('#f-stepLoad')?.value,
        result.rows.map(({ load }) => [load.id, `${L('Step', '步骤')} ${load.step} · ${load.name}`]),
        L('Load', '负载'),
      ),
      apply: () => createStepFromEquipment($('#f-stepLoad').value),
    });
  }
  function deleteStep(step) {
    const { project, result } = getState();
    const occupied = result.rows.some((r) => r.load.step === step);
    const apply = () => commit(E.deleteStep(getState().project, step));
    if (occupied && project.network?.cases.length) {
      const adjacent = step === 1 ? 2 : step - 1;
      return dialogs.ask({
        title: ['Merge steps in this mode?', '合并当前工况的启动步骤？'],
        message: () => L(
          `Step ${step} will merge with step ${adjacent} in this mode only. Later steps will be renumbered. Starting peaks may change.`,
          `步骤 ${step} 将与步骤 ${adjacent} 合并，后续步骤依次前移。仅修改当前工况，可能改变启动峰值。`,
        ),
        apply,
      });
    }
    apply();
    toast(
      occupied
        ? L('Step deleted. Equipment moved to the adjacent step.', '步骤已删除，设备已并入相邻步骤。')
        : L('Empty step deleted.', '已删除空步骤。'),
    );
  }
  const move = ({ step, target }) => moveGroup(+step, +target);
  return {
    moveEquipment,
    stopDrag: bindLoadCalcDrag({ canAddStep, createStepFromEquipment, moveEquipment, moveGroup, showError, errorText }),
    actions: {
      'add-step': addStep, 'step-up': move, 'step-down': move,
      'delete-step': ({ step }) => deleteStep(Number(step)),
    },
  };
};
