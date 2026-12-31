/**
 * 安装服务（框架演示版）
 * 封装安装 / 更新 / 卸载 / 取消的任务状态机与进度模拟。
 * 接入真实系统时只需替换 enqueueExecution 内部实现（如调用 PackageInstaller / ADB / 后端接口），
 * 对外事件契约保持不变：installer:change、installer:done。
 */

export class InstallerService {
  constructor(bus) {
    this.bus = bus;
    this.tasks = new Map();
    this.timer = null;
    this.tickMs = 240;
  }

  getTask(appId) {
    return this.tasks.get(appId) || null;
  }

  isBusy(appId) {
    const status = this.tasks.get(appId)?.status;
    return status === 'queued' || status === 'downloading' || status === 'installing';
  }

  start(appId, action = 'install') {
    if (this.isBusy(appId)) return false;
    this.tasks.set(appId, {
      appId,
      action,
      status: 'queued',
      progress: 0,
      startedAt: Date.now(),
    });
    this.emitChange();
    this.ensureTimer();
    return true;
  }

  cancel(appId) {
    const task = this.tasks.get(appId);
    if (!task || !this.isBusy(appId)) return false;
    task.status = 'cancelled';
    this.emitChange();
    this.bus.emit('installer:cancelled', { appId, action: task.action });
    return true;
  }

  ensureTimer() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), this.tickMs);
  }

  stopTimerIfIdle() {
    const busy = [...this.tasks.values()].some((task) =>
      ['queued', 'downloading', 'installing'].includes(task.status)
    );
    if (!busy && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  tick() {
    for (const task of this.tasks.values()) {
      if (task.status === 'queued') {
        task.status = 'downloading';
        task.progress = 4;
      } else if (task.status === 'downloading') {
        task.progress = Math.min(100, task.progress + 7 + Math.round(Math.random() * 6));
        if (task.progress >= 100) {
          task.status = 'installing';
          task.progress = 100;
        }
      } else if (task.status === 'installing') {
        task.status = 'done';
        this.bus.emit('installer:done', { appId: task.appId, action: task.action });
        this.tasks.delete(task.appId);
      }
    }
    this.emitChange();
    this.stopTimerIfIdle();
  }

  emitChange() {
    this.bus.emit('installer:change', {
      tasks: Object.fromEntries(this.tasks),
    });
  }
}
