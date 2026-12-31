/**
 * 可靠纵向滚动层
 *
 * 在部分车机 / Android WebView 与模拟器中，根元素 overflow:hidden + 内部 overflow-y:auto
 * 的嵌套容器不会触发原生滚动：
 * - 触摸滑动可能无反应；
 * - 模拟器鼠标拖拽产生的是 mouse 事件，WebView 原生也不会滚动。
 * 这里在内容容器上接管 touch / mouse 拖拽与 wheel，直接驱动 scrollTop，并补一层轻量惯性，
 * 保证触摸滑动、鼠标拖拽/滚轮和遥控器翻页键都能稳定上下滚动。
 */

export function attachScroll(root) {
  if (!root) return { scrollBy() {}, stopFling() {} };

  let dragging = false;
  let pointerId = null;
  let startY = 0;
  let startTop = 0;
  let lastY = 0;
  let lastTime = 0;
  let velocity = 0;
  let flingId = 0;

  const maxScroll = () => Math.max(0, root.scrollHeight - root.clientHeight);
  const clamp = (value) => Math.max(0, Math.min(maxScroll(), value));

  function stopFling() {
    if (flingId) {
      cancelAnimationFrame(flingId);
      flingId = 0;
    }
  }

  function scrollBy(delta) {
    stopFling();
    root.scrollTop = clamp(root.scrollTop + delta);
  }

  function begin(y, id = null) {
    stopFling();
    dragging = true;
    pointerId = id;
    startY = lastY = y;
    startTop = root.scrollTop;
    lastTime = performance.now();
    velocity = 0;
  }

  function drag(y, event) {
    if (!dragging) return;
    const delta = startY - y;
    if (Math.abs(delta) > 6) {
      event.preventDefault();
      root.scrollTop = clamp(startTop + delta);
      const now = performance.now();
      const dt = Math.max(1, now - lastTime);
      velocity = (lastY - y) / dt;
      lastY = y;
      lastTime = now;
    }
  }

  function end() {
    if (!dragging) return;
    dragging = false;
    pointerId = null;
    let speed = velocity * 16;
    if (Math.abs(speed) < 1) return;
    const step = () => {
      const before = root.scrollTop;
      root.scrollTop = clamp(before + speed);
      if (root.scrollTop === before || Math.abs(speed) < 0.5) {
        flingId = 0;
        return;
      }
      speed *= 0.92;
      flingId = requestAnimationFrame(step);
    };
    flingId = requestAnimationFrame(step);
  }

  root.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 1) return;
    begin(event.touches[0].clientY, event.touches[0].identifier);
  }, { passive: true });

  root.addEventListener('touchmove', (event) => {
    if (!dragging || pointerId === null || event.touches.length !== 1) return;
    const touch = [...event.touches].find((t) => t.identifier === pointerId);
    if (touch) drag(touch.clientY, event);
  }, { passive: false });

  root.addEventListener('touchend', end, { passive: true });
  root.addEventListener('touchcancel', end, { passive: true });

  // 模拟器鼠标拖拽滚动
  root.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return;
    begin(event.clientY);
  });

  window.addEventListener('mousemove', (event) => {
    if (dragging && pointerId === null) drag(event.clientY, event);
  });

  window.addEventListener('mouseup', () => {
    if (dragging && pointerId === null) end();
  });

  root.addEventListener('wheel', (event) => {
    event.preventDefault();
    scrollBy(event.deltaY);
  }, { passive: false });

  return { scrollBy, stopFling };
}
