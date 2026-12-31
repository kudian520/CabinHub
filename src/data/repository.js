/**
 * 配置驱动数据源
 * 所有业务数据（分类、应用、简介、图片、下载地址、文案、开关）均来自 config/cabinhub-config.json
 * 或远程服务器下发的同结构 JSON；UI 层只依赖此接口。
 */

export class ConfigRepository {
  constructor(getConfig) {
    this.readConfig = getConfig;
  }

  async getConfig() {
    return this.readConfig();
  }

  async getMeta() {
    return this.readConfig().meta || {};
  }

  async getSettings() {
    return this.readConfig().config || {};
  }

  async getModes() {
    return this.readConfig().modes || {};
  }

  async getNavigation() {
    return this.readConfig().navigation || [];
  }

  async getRemoteHints() {
    return this.readConfig().remoteHints || [];
  }

  async getHotWords() {
    return this.readConfig().searchHotWords || [];
  }

  async getHomeSections() {
    return this.readConfig().home?.sections || [];
  }

  async getCategories() {
    return this.readConfig().categories || [];
  }

  async getFeatured() {
    return this.readConfig().featured || [];
  }

  async listApps({ category = 'all', keyword = '', mode = null } = {}) {
    const apps = this.readConfig().apps || [];
    const q = keyword.trim().toLowerCase();
    return apps.filter((app) => {
      if (category && category !== 'all' && app.category !== category) return false;
      if (mode && !(app.targetModes || []).includes(mode)) return false;
      if (!q) return true;
      const haystack = [
        app.name, app.packageName, app.tagline, app.developer, app.description,
        ...(app.highlights || []),
      ].join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }

  async getApp(id) {
    const apps = this.readConfig().apps || [];
    return apps.find((app) => app.id === id || app.packageName === id) || null;
  }
}

let configGetter = () => ({ apps: [], categories: [] });

export const repository = new ConfigRepository(() => configGetter());

export function setConfigGetter(fn) {
  configGetter = fn;
}
