'use strict';
globalThis.bindLoadCalcDrag = function ({
  canAddStep,
  createStepFromEquipment,
  moveEquipment,
  moveGroup,
  showError,
  errorText,
}) {
  // Pointer dragging works from the whole equipment card on mouse, pen and touch.
  let touchDrag = null;
  function dragTarget(x, y) {
    const lane = document.elementFromPoint(x, y)?.closest('[data-drop-step]');
    document.querySelectorAll('.drop-active').forEach((el) => el.classList.remove('drop-active'));
    if (lane) {
      touchDrag.target = Number(lane.dataset.dropStep);
      lane.classList.add('drop-active');
    } else touchDrag.target = null;
    const d = touchDrag;
    if (lane || d.kind !== 'load' || !d.moved || !canAddStep()) {
      if (d.outsideTimer) clearTimeout(d.outsideTimer);
      d.outsideTimer = 0;
      document.body.classList.remove('step-arming');
    } else if (!d.outsideTimer) {
      document.body.classList.add('step-arming');
      d.outsideTimer = setTimeout(() => {
        if (touchDrag !== d || d.target !== null) return;
        const completed = endPointerDrag();
        try {
          createStepFromEquipment(completed.id);
        } catch (err) {
          showError(errorText(err));
        }
      }, 2000);
    }
  }
  function dragFrame() {
    if (!touchDrag || !touchDrag.moved) return;
    const y = touchDrag.lastY,
      edge = 85;
    if (y < edge) window.scrollBy(0, -Math.min(15, (edge - y) / 5 + 4));
    else if (y > innerHeight - edge) window.scrollBy(0, Math.min(15, (y - innerHeight + edge) / 5 + 4));
    dragTarget(touchDrag.lastX, y);
    touchDrag.frame = requestAnimationFrame(dragFrame);
  }
  function endPointerDrag() {
    if (!touchDrag) return null;
    const d = touchDrag;
    touchDrag = null;
    if (d.frame) cancelAnimationFrame(d.frame);
    if (d.outsideTimer) clearTimeout(d.outsideTimer);
    d.ghost?.remove();
    d.handle.classList.remove('drag-source');
    document.body.classList.remove('drag-active', 'step-arming');
    document.querySelectorAll('.drop-active').forEach((el) => el.classList.remove('drop-active'));
    return d;
  }
  document.addEventListener('pointerdown', (e) => {
    if (touchDrag) return;
    const step = e.target.closest('[data-drag-step]');
    const card = e.target.closest('[data-drag-load]');
    if (!step && (!card || e.target.closest('select'))) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const h = step || card;
    e.preventDefault();
    touchDrag = {
      pointerId: e.pointerId,
      handle: h,
      kind: step ? 'step' : 'load',
      id: card?.dataset.dragLoad,
      from: Number(step?.dataset.dragStep),
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
      target: null,
      ghost: null,
      frame: 0,
      outsideTimer: 0,
    };
    h.setPointerCapture(e.pointerId);
  });
  document.addEventListener('pointermove', (e) => {
    const d = touchDrag;
    if (!d || d.pointerId !== e.pointerId) return;
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 6) {
      d.moved = true;
      d.handle.classList.add('drag-source');
      document.body.classList.add('drag-active');
      if (d.kind === 'load') {
        const ghost = d.handle.cloneNode(true),
          rect = d.handle.getBoundingClientRect();
        ghost.className = 'sequence-drag-ghost';
        ghost.setAttribute('aria-hidden', 'true');
        ghost.style.width = rect.width + 'px';
        document.body.appendChild(ghost);
        d.ghost = ghost;
      }
      d.frame = requestAnimationFrame(dragFrame);
    }
    if (!d.moved) return;
    e.preventDefault();
    if (d.ghost) {
      d.ghost.style.left = e.clientX + 12 + 'px';
      d.ghost.style.top = e.clientY + 12 + 'px';
    }
    dragTarget(e.clientX, e.clientY);
  });
  document.addEventListener('pointerup', (e) => {
    if (!touchDrag || touchDrag.pointerId !== e.pointerId) return;
    const d = endPointerDrag();
    if (d.moved && d.target) {
      try {
        if (d.kind === 'load') moveEquipment(d.id, d.target);
        else if (d.from !== d.target) moveGroup(d.from, d.target);
      } catch (err) {
        showError(errorText(err));
      }
    }
  });
  document.addEventListener('pointercancel', endPointerDrag);

  window.addEventListener('blur', endPointerDrag);
  return endPointerDrag;
};
