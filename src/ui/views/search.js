import { appGrid, esc, sectionHead } from '../components.js';
import { matchesKeyword, pinyinCandidates, trailingPinyin } from '../../data/pinyin.js';

const IME_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

export function imeCandidateHtml(draft, words) {
  const pinyin = trailingPinyin(draft);
  const candidates = pinyin
    ? pinyinCandidates(pinyin, words, 8)
    : (words || []).slice(0, 8);
  if (!candidates.length) return '';
  return candidates.map((word) => `
    <button class="ime-candidate" type="button" data-focusable
            data-focus-id="ime-cand-${esc(word)}"
            data-focus-action="ime-commit" data-value="${esc(word)}">${esc(word)}</button>
  `).join('');
}

export function searchImeHtml(draft, words) {
  const rows = IME_ROWS.map((row) => `
    <div class="ime-row">
      ${[...row].map((ch) => `
        <button class="ime-key" type="button" data-focusable
                data-focus-id="ime-key-${ch}"
                data-focus-action="ime-key" data-key="${ch}">${ch.toUpperCase()}</button>
      `).join('')}
    </div>`).join('');
  return `
    <div class="ime-panel" id="search-ime" data-ime-panel>
      <div class="ime-candidates" id="ime-candidates">${imeCandidateHtml(draft, words)}</div>
      ${rows}
      <div class="ime-row ime-row-ctrl">
        <button class="ime-key ime-key-ctrl" type="button" data-focusable
                data-focus-id="ime-backspace" data-focus-action="ime-key" data-key="backspace">退格</button>
        <button class="ime-key ime-key-ctrl" type="button" data-focusable
                data-focus-id="ime-clear" data-focus-action="ime-key" data-key="clear">清空</button>
        <button class="ime-key ime-key-ctrl" type="button" data-focusable
                data-focus-id="ime-close" data-focus-action="ime-close">收起键盘</button>
      </div>
    </div>`;
}

export function renderSearch(ctx) {
  const { state, apps, hotWords, categories } = ctx;
  const draft = state.searchDraft || '';
  const keyword = state.keyword || '';
  const words = [...new Set([
    ...(hotWords || []),
    ...(categories || []).map((c) => c.name),
    ...apps.map((a) => a.name),
  ])];
  const results = keyword
    ? apps.filter((app) => {
        const haystack = [app.name, app.tagline, app.developer, app.packageName, ...(app.highlights || [])]
          .join(' ');
        return matchesKeyword(haystack, keyword);
      })
    : [];

  const hotChips = (hotWords || []).map((word) => `
    <button class="category-chip" type="button" data-focusable
            data-focus-id="hot-${esc(word)}"
            data-focus-action="search-word" data-keyword="${esc(word)}">${esc(word)}</button>
  `).join('');

  return `
    <section>
      ${sectionHead('搜索应用', '输入中文、拼音或首字母，点「搜索」开始查找')}
      <div class="search-box" data-focus-action="search-input" data-focus-frame>
        <input id="search-field" class="search-input" type="text" data-focusable
               data-focus-id="search-field" data-focus-default
               placeholder="输入应用名称或拼音，如 导航 / daohang"
               value="${esc(draft)}" autocomplete="off" spellcheck="false" />
        <button class="btn btn-primary search-submit" type="button" data-focusable
                data-focus-id="search-submit" data-focus-action="submit-search">搜索</button>
      </div>
      <div class="search-tip">遥控器按确定键进入输入框后可调出屏幕键盘，输入完成后按确定键点「搜索」</div>
      ${state.imeOpen ? searchImeHtml(draft, words) : ''}
      <div class="chip-row" style="margin-top:16px">${hotChips}</div>
    </section>

    <section>
      ${sectionHead(keyword ? `搜索结果：${keyword}` : '热门推荐', keyword ? `${results.length} 个匹配` : '输入文字后点「搜索」开始')}
      ${appGrid(keyword ? results : apps.slice(0, 10), state, { emptyText: '没有找到匹配的应用，试试其他关键词' })}
    </section>
  `;
}
