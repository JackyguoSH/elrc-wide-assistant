// The school owns the Vue course page and the Ant menu in its same-origin
// workbench. Decorate those nodes in place so their normal click targets survive.
function enhanceCourseDetail(signal, helpers) {
  "use strict";
  const {coursesURL, element, coverVariant, makeMotif, courseTheme} = helpers;
  const icons = {
    '课程概述': 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    '开课历史': 'M3 10a9 9 0 1 1 2 8M3 4v6h6m3-3v6l3 2',
    '在线课程': 'M3 4h18v13H3zM8 21h8m-4-4v4M10 8l5 2.5-5 2.5z',
    '在线课堂': 'M7 3l5 4 5-4M5 7h14q3 0 3 3v8q0 3-3 3H5q-3 0-3-3v-8q0-3 3-3M10 11l5 3-5 3z',
    '知识图谱': 'M9 6a3 3 0 1 0 6 0 3 3 0 1 0-6 0M2 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0m14 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0M10 9l-4 6m8-6 4 6M8 18h8',
    '课程资料': 'M2 7q0-3 3-3h5l3 3h6q3 0 3 3v7q0 3-3 3H5q-3 0-3-3zM2 10h20',
    '作业': 'M9 5H5v16h14V5h-4M9 3h6v4H9zM8 14l3 3 5-6',
    '我的笔记': 'M12 4H4v16h16v-8M9 15l1-4 9-9 3 3-9 9z',
    'AI学伴': 'M10 3q0 8 8 9-8 1-8 9-1-8-8-9 7-1 8-9M19 2v6m-3-3h6m-3 12v5m-2.5-2.5h5',
    '章节': 'M3 5h2M3 12h2M3 19h2M9 5h12M9 12h12M9 19h12',
    '公告': 'M3 10v5h5l12 5V4L8 10zM8 10v5m-3 0 2 6h4l-2-5',
  };
  const fieldNames = new Map([
    ['课程序号', 'section'], ['课程代码', 'code'], ['学年学期', 'term'],
    ['课程层次', 'level'], ['开课单位', 'department'], ['学分/学时', 'credits'],
  ]);

  function renderInfo(card) {
    const fields = {};
    for (const item of card.querySelectorAll('.desc_item')) {
      const label = item.querySelector('.desc_label')?.textContent.replace(/[\s：:]/g, '');
      const key = fieldNames.get(label);
      const value = item.querySelector('.desc_value')?.textContent.trim();
      const col = item.closest('.el-col');
      if (!col) continue;
      if (!key || !value) { delete col.dataset.elrcField; continue; }
      fields[key] = value;
      if (col.dataset.elrcField !== key) col.dataset.elrcField = key;
    }
    const {code = '', section = '', department = ''} = fields;
    const variant = coverVariant(code, section);
    const cover = card.querySelector('.course_cover');
    if (cover) {
      let tile = cover.querySelector('.elrc-tile');
      if (!variant) tile?.remove();
      else if (tile?.dataset.elrcCover !== variant || tile.firstChild.textContent !== section ||
               tile.lastChild.textContent !== department) {
        const replacement = element('div', 'elrc-tile');
        replacement.dataset.elrcCover = variant;
        replacement.append(element('strong', '', section), makeMotif(variant), element('span', '', department));
        if (tile) tile.replaceWith(replacement);
        else cover.append(replacement);
      }
    }
    const title = card.querySelector('.other_info > .title');
    const full = title?.textContent.trim() || '';
    const split = full.match(/^(.+?)\s*[(（]([A-Za-z][^（）\u3400-\u9fff]*)[)）]$/);
    const old = card.querySelector('.elrc-bilingual');
    if (!split) old?.remove();
    else if (old?.title !== full) {
      const heading = element('div', 'elrc-bilingual');
      heading.title = full;
      heading.append(element('h1', '', split[1]), element('span', '', split[2]));
      old?.remove();
      title.after(heading);
    }
  }

  function renderNavigation(root) {
    const crumb = root.querySelector('.bread_crumb');
    if (crumb && !crumb.querySelector('.elrc-course-back')) {
      const back = element('a', 'elrc-course-back', '我的课程');
      back.href = coursesURL;
      crumb.prepend(back);
    }
    for (const item of root.querySelectorAll('.aside_content .aside_item')) {
      const name = item.querySelector('.item_name')?.textContent.trim();
      const old = item.querySelector('.elrc-nav-icon');
      if (old?.dataset.label === name) continue;
      old?.remove();
      if (!Object.hasOwn(icons, name)) continue;
      const ns = 'http://www.w3.org/2000/svg';
      const icon = document.createElementNS(ns, 'svg');
      icon.setAttribute('class', 'elrc-nav-icon');
      icon.setAttribute('aria-hidden', 'true');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.dataset.label = name;
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', icons[name]);
      icon.append(path);
      item.append(icon);
      if (!item.hasAttribute('tabindex') && !item.hasAttribute('role')) {
        item.dataset.elrcKey = '';
        item.tabIndex = 0;
        item.setAttribute('role', 'button');
      }
    }
  }

  // A week can include rescheduled lessons. Only label dates supported by a
  // complete, consecutive seven-day range and a recognized weekday.
  function labelWeek(week) {
    const range = week.querySelector('.ant-menu-submenu-title .week_info > div:last-child');
    const match = range?.textContent.trim().match(/^(\d{4})[./-](\d\d?)[./-](\d\d?)\s*[-–—~]\s*(\d{4})[./-](\d\d?)[./-](\d\d?)$/);
    const start = match && Date.UTC(+match[1], match[2] - 1, +match[3]);
    const end = match && Date.UTC(+match[4], match[5] - 1, +match[6]);
    const dated = match && end - start === 6 * 86400000;
    const mmdd = time => new Date(time).toISOString().slice(5, 10).replace('-', '.');
    if (dated) {
      const label = mmdd(start) + ' – ' + mmdd(end);
      if (range.dataset.elrcRange !== label) range.dataset.elrcRange = label;
    }
    else if (range) delete range.dataset.elrcRange;
    for (const info of week.querySelectorAll('.ant-menu-item .week_info')) {
      const day = info.firstElementChild?.textContent.trim().match(/^周([日一二三四五六天])$/);
      if (!dated || !day) { delete info.dataset.elrcDate; continue; }
      const offset = ('日一二三四五六天'.indexOf(day[1]) - new Date(start).getUTCDay() + 7) % 7;
      const date = mmdd(start + offset * 86400000);
      if (info.dataset.elrcDate !== date) info.dataset.elrcDate = date;
    }
  }

  // Match the course digest only, leaving the assistant launcher and other notices intact.
  function filterDigests(doc) {
    const title = '最近课程要点推送';
    function inspect(node) {
      if (!node.textContent?.includes(title)) return;
      if (node.nodeType === 1) {
        const walker = doc.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) inspect(walker.currentNode);
        return;
      }
      if (node.nodeType !== 3 || node.data.trim() !== title) return;
      for (let card = node.parentElement; card && card !== doc.body && card.id !== 'app'; card = card.parentElement) {
        const text = card.textContent;
        if (text.length > 350) break;
        if (text.includes('学习总结') || (text.includes('忽略') && text.includes('立即查看'))) {
          card.dataset.elrcSummaryPush = '';
          break;
        }
      }
    }
    inspect(doc.body);
    const watcher = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) inspect(node);
        // A title and its actions may arrive in separate renders.
        let el = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        for (let i = 0; i < 4 && el && el !== doc.body && el.id !== 'app'; i++, el = el.parentElement) {
          if (el.childElementCount > 12 || el.textContent.length > 350) break;
          if (el.textContent.includes(title)) { inspect(el); break; }
        }
      }
    });
    watcher.observe(doc.body, {subtree: true, childList: true, characterData: true});
    return () => {
      watcher.disconnect();
      doc.querySelectorAll('[data-elrc-summary-push]').forEach(node => delete node.dataset.elrcSummaryPush);
    };
  }
  const clearDigests = filterDigests(document);

  function mountReview(frame, doc) {
    const clearFrameDigests = filterDigests(doc);
    const box = frame.parentElement;
    const style = doc.createElement('style');
    style.textContent = reviewStyles();
    doc.head.append(style);
    let current = null, pending = 0;
    // Normalize only a plain room label. Keep a real, selectable text node
    // and never restore over an update made by the workbench.
    const venues = new Map();
    function labelVenues(review) {
      for (const [node, {raw, clean}] of venues) {
        if (!node.isConnected && node.data === clean) node.data = raw;
        if (!node.isConnected || node.data !== clean) venues.delete(node);
      }
      for (const item of review.querySelectorAll('.review_info section li')) {
        const node = item.firstChild;
        if (item.childNodes.length !== 1 || node.nodeType !== Node.TEXT_NODE) continue;
        const raw = node.data;
        const clean = raw.replace(/教学中心教学中心(?=\s*\d)/g, '教学中心');
        if (clean === raw) continue;
        venues.set(node, {raw, clean});
        node.data = clean;
      }
    }
    const resize = new ResizeObserver(() => {
      if (!current?.isConnected) return;
      const height = Math.ceil(current.getBoundingClientRect().height);
      if (height > 0) box.style.setProperty('--elrc-height', height + 'px');
    });
    function update() {
      pending = 0;
      const review = doc.querySelector('.course_review');
      if (current !== review) {
        resize.disconnect();
        current = review;
        if (current) resize.observe(current);
        else box.style.removeProperty('--elrc-height');
        box.classList.toggle('elrc-review-frame', !!current);
      }
      if (!review) return;
      labelVenues(review);
      const menu = review.querySelector('.review_menu');
      const empty = !menu?.childElementCount && /暂无回看信息/.test(review.textContent);
      const panel = review.querySelector('.elrc-no-replay');
      if (empty && !panel) {
        const state = doc.createElement('section');
        state.className = 'elrc-no-replay';
        state.innerHTML = `<h2>在线课堂</h2><div role="status">
          <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="15" rx="3"/>
          <path d="M10 8.5v6l5-3zM8 22h8"/></svg>
          <strong>暂无课程回放</strong><span>回放发布后，你可以在这里按周查看课次。</span>
        </div>`;
        review.append(state);
      } else if (!empty) panel?.remove();
      if (!menu) return;
      for (const week of menu.querySelectorAll(':scope > .ant-menu-submenu')) labelWeek(week);
      const header = review.querySelector('.review_header');
      const previousSort = header?.querySelector('.elrc-week-sort');
      if (menu.children.length < 2) {
        previousSort?.remove();
        review.classList.remove('elrc-reverse');
      } else if (header && !previousSort) {
        const sort = doc.createElement('button');
        sort.type = 'button';
        sort.className = 'elrc-week-sort';
        sort.textContent = '周次倒序';
        sort.setAttribute('aria-pressed', String(review.classList.contains('elrc-reverse')));
        sort.onclick = () => {
          const desc = review.classList.toggle('elrc-reverse');
          sort.setAttribute('aria-pressed', String(desc));
        };
        header.append(sort);
      }
    }
    const changes = new MutationObserver(() => {
      if (!pending) pending = requestAnimationFrame(update);
    });
    changes.observe(doc.body, {childList: true, subtree: true, characterData: true});
    update();
    return {
      doc,
      setTheme(theme) {
        if (doc.documentElement.dataset.elrcTheme !== theme) doc.documentElement.dataset.elrcTheme = theme;
      },
      close() {
        clearFrameDigests();
        doc.querySelectorAll('.elrc-no-replay').forEach(node => node.remove());
        changes.disconnect();
        resize.disconnect();
        cancelAnimationFrame(pending);
        box.classList.remove('elrc-review-frame');
        box.style.removeProperty('--elrc-height');
        style.remove();
        if (doc.documentElement) delete doc.documentElement.dataset.elrcTheme;
        doc.querySelectorAll('.elrc-week-sort').forEach(node => node.remove());
        doc.querySelectorAll('.elrc-reverse').forEach(node => node.classList.remove('elrc-reverse'));
        doc.querySelectorAll('[data-elrc-date]').forEach(node => delete node.dataset.elrcDate);
        doc.querySelectorAll('[data-elrc-range]').forEach(node => delete node.dataset.elrcRange);
        for (const [node, {raw, clean}] of venues) {
          if (node.data === clean) node.data = raw;
        }
        venues.clear();
      },
    };
  }

  // On narrow screens scroll only the tab strip, never the course page itself.
  let rail = null;
  function revealTab() {
    if (!rail || rail.scrollWidth <= rail.clientWidth) return;
    const active = rail.querySelector('.aside_item.active');
    if (!active) return;
    const tab = active.getBoundingClientRect(), strip = rail.getBoundingClientRect();
    if (tab.left < strip.left || tab.right > strip.right) {
      rail.scrollLeft += (tab.left + tab.right - strip.left - strip.right) / 2;
    }
  }
  const railResize = new ResizeObserver(revealTab);
  const selection = new MutationObserver(revealTab);
  function watchRail(next) {
    if (rail === next) return;
    railResize.disconnect();
    selection.disconnect();
    rail = next;
    if (!rail) return;
    railResize.observe(rail);
    selection.observe(rail, {subtree: true, attributes: true, attributeFilter: ['class']});
  }

  let queued = 0, mounted = null;
  function schedule() {
    if (queued || signal.aborted) return;
    queued = requestAnimationFrame(render);
  }
  function render() {
    queued = 0;
    const root = document.querySelector('.preview_content');
    const frame = root?.querySelector('.menu_contents .main .frame_box iframe[src*="#/out/coursereview"]');
    const doc = frame?.contentDocument;
    if (mounted && mounted.doc !== doc) { mounted.close(); mounted = null; }
    if (!root) { watchRail(null); return; }
    const theme = courseTheme(root, false);
    root.classList.add('elrc-detail');
    if (root.dataset.elrcTheme !== theme) root.dataset.elrcTheme = theme;
    const card = root.querySelector('.base_info_card');
    if (card) renderInfo(card);
    renderNavigation(root);
    watchRail(root.querySelector('.aside_content'));
    if (!mounted && doc?.body && doc.head) mounted = mountReview(frame, doc);
    mounted?.setTheme(theme);
  }
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, {childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ['src']});
  observer.observe(document.documentElement, {attributes: true, attributeFilter: ['data-darkreader-scheme', 'data-theme', 'class']});
  document.addEventListener('load', e => {
    if (e.target.matches?.('.preview_content iframe')) schedule();
  }, {capture: true, signal});
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.elrc-detail [data-elrc-key]')) {
      e.preventDefault();
      if (!e.repeat) e.target.click();
    }
  }, {signal});
  signal.addEventListener('abort', () => {
    clearDigests();
    observer.disconnect();
    watchRail(null);
    cancelAnimationFrame(queued);
    mounted?.close();
    for (const root of document.querySelectorAll('.elrc-detail')) {
      root.classList.remove('elrc-detail');
      delete root.dataset.elrcTheme;
      root.querySelectorAll('.elrc-bilingual,.elrc-course-back,.elrc-nav-icon,.elrc-tile').forEach(node => node.remove());
      root.querySelectorAll('[data-elrc-field]').forEach(node => delete node.dataset.elrcField);
      for (const item of root.querySelectorAll('[data-elrc-key]')) {
        delete item.dataset.elrcKey;
        item.removeAttribute('role');
        item.removeAttribute('tabindex');
      }
    }
  });
  schedule();

  // Styles stay inside this one workbench document, without a new URL match,
  // permission, or a page-accessible extension resource.
  function reviewStyles() {
    return `
    [data-elrc-summary-push],
    .course_review:has(> .elrc-no-replay) > :not(.elrc-no-replay) { display: none !important; }
    .elrc-no-replay { grid-column: 1 / -1; }
    .elrc-no-replay h2 {
      margin: 0; padding: 0 0 15px; border-bottom: 1px solid var(--r-line);
      color: var(--r-ink); font: 650 18px/1.45 -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .elrc-no-replay > div {
      display: flex; flex-direction: column; align-items: center; text-align: center;
      padding: clamp(42px, 8vw, 88px) 10px; color: var(--r-muted); font-size: 13px;
    }
    .elrc-no-replay svg {
      box-sizing: content-box; width: 26px; height: 26px; padding: 14px; border-radius: 50%;
      background: var(--r-tint); fill: none; stroke: var(--r-accent); stroke-width: 1.6;
      stroke-linejoin: round; stroke-linecap: round;
    }
    .elrc-no-replay strong { color: var(--r-ink); font-size: 16px; margin: 16px 0 5px; }
    html[data-elrc-theme] {
      color-scheme: light;
      --r-paper: #fff; --r-ink: #201f24; --r-muted: #62636d; --r-line: #e9e9ed;
      --r-control: #f5f5f7; --r-accent: #a22236; --r-tint: #fae9ed;
    }
    html[data-elrc-theme="dark"] {
      color-scheme: dark;
      --r-paper: #222427; --r-ink: #f2f3f4; --r-muted: #b5bac1; --r-line: rgba(150, 155, 160, .22);
      --r-control: #2e3034; --r-accent: #ff93a3; --r-tint: #492c34;
    }
    html[data-elrc-theme], html[data-elrc-theme] body, .out-layout-wrapper .course-review-contanier {
      background: var(--r-paper);
      margin: 0;
    }
    .out-layout-wrapper .course-review-contanier { height: auto !important; }
    .course-review-contanier .course_review {
      display: grid !important;
      grid-template-columns: auto minmax(0, 1fr) auto;
      gap: 0 18px;
      align-items: center;
      width: 100%; min-width: 0; height: auto !important; min-height: 0;
      overflow: visible !important;
      box-sizing: border-box;
      padding: 17px 22px 8px;
      background: var(--r-paper);
      color: var(--r-ink);
      font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    /* Both wrappers must flatten together. The workbench re-applies flex on
       main and hides the header at small frame widths, even on desktop. */
    .course_review > .review_header, .course_review > .review_main { display: contents !important; }
    .course_review > .ant-divider, .course_review .review_info > .ant-divider { display: none !important; }
    .course_review .review_header h2 {
      grid-area: 1 / 1;
      color: var(--r-ink); margin: 0; font: 650 18px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .course_review .review_main .review_info {
      grid-area: 1 / 2;
      display: flex; flex-wrap: wrap; gap: 4px 14px;
      min-width: 0; width: auto !important; max-width: none;
      border: 0 !important; margin: 0 !important; padding: 0 !important;
    }
    .course_review .review_info section { display: flex; gap: 5px; align-items: center; min-width: 0; }
    .course_review .review_info section:has(ul:empty),
    .course_review .review_info section > div > :not(:first-child),
    .course_review .review_info section > div::after { display: none; }
    .course_review .review_main .review_info section > div {
      display: flex; align-items: center;
      margin: 0; padding: 0; border: 0;
    }
    .course_review .review_info section > div > :first-child,
    .course_review .review_info section > div .anticon {
      width: auto; margin: 0; color: var(--r-muted); font-size: 14px;
    }
    .course_review .review_main .review_info section ul {
      display: flex; flex-wrap: wrap; gap: 0 8px;
      padding: 0; margin: 0; min-width: 0; list-style: none;
    }
    .course_review .review_main .review_info section ul li {
      font: 400 13px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: var(--r-muted); margin: 0; padding: 0; overflow-wrap: anywhere;
    }
    .course_review .elrc-week-sort {
      grid-area: 1 / 3;
      border: 1px solid var(--r-line); border-radius: 8px;
      background: var(--r-paper); color: var(--r-muted);
      cursor: pointer; font: 500 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      display: inline-flex; gap: 6px; align-items: center; padding: 5px 11px;
    }
    .course_review .elrc-week-sort::before {
      content: ""; width: 13px; height: 12px;
      background: linear-gradient(currentColor,currentColor) 0 0 / 100% 1.5px,
                  linear-gradient(currentColor,currentColor) 0 50% / 72% 1.5px,
                  linear-gradient(currentColor,currentColor) 0 100% / 42% 1.5px;
      background-repeat: no-repeat;
    }
    .course_review .elrc-week-sort:is(:hover,[aria-pressed=true]) {
      color: var(--r-accent); background: var(--r-tint); border-color: transparent;
    }
    .course_review .elrc-week-sort[aria-pressed=true]::before { transform: scaleY(-1); }
    .course_review .review_main .review_videomenu {
      grid-area: 2 / 1 / auto / -1;
      min-width: 0; width: 100% !important; max-width: none; box-sizing: border-box;
      border: 0 !important; padding: 0 !important; margin: 15px 0 0 !important; overflow: visible !important;
    }
    .course_review .review_videomenu .review_menu {
      display: flex;
      flex-direction: column;
      width: 100%; margin: 0; padding: 0;
      color: var(--r-ink); background: transparent; border: 0 !important;
      overflow: visible;
    }
    .course_review.elrc-reverse .review_menu { flex-direction: column-reverse; }
    .course_review .review_menu > .ant-menu-submenu {
      display: grid; grid-template-columns: 202px minmax(0, 1fr); gap: 16px; align-items: center;
      min-height: 65px; padding: 10px 0; margin: 0; border: 0; border-top: 1px solid var(--r-line);
      box-sizing: border-box;
    }
    .course_review .review_menu .ant-menu-submenu > .ant-menu-submenu-title {
      height: auto; width: 100%; margin: 0; padding: 8px 20px 8px 0 !important;
      color: var(--r-ink); background: transparent;
      border: 0; border-radius: 6px;
      line-height: 1.5;
    }
    .course_review .review_menu .ant-menu-submenu-title .ant-menu-submenu-arrow {
      color: var(--r-muted); right: 3px;
    }
    .course_review .review_menu .ant-menu-submenu-title:hover,
    .course_review .review_menu .ant-menu-submenu-title:hover .ant-menu-submenu-arrow { color: var(--r-accent); }
    .course_review .review_menu .week_info { display: flex; gap: 12px; width: 100%; align-items: center; }
    .course_review .review_menu .week_info > div {
      font-size: 14px; padding: 0 !important; margin: 0 !important; color: inherit; background: transparent;
    }
    .course_review .review_menu .week_info > .week_divider { display: none; }
    .course_review .review_menu .ant-menu-submenu-title .week_info > div:first-child {
      min-width: 54px; font-weight: 600; font-variant-numeric: tabular-nums;
    }
    .course_review .review_menu .ant-menu-submenu-title .week_info > div:last-child {
      font-size: 12px; font-weight: 400; color: var(--r-muted); white-space: normal; overflow-wrap: anywhere;
    }
    .course_review .review_menu .ant-menu-submenu-title .week_info > div[data-elrc-range] {
      font-size: 0; line-height: 0;
    }
    .course_review .review_menu [data-elrc-range]::after {
      content: attr(data-elrc-range);
      font-size: 12px; line-height: 1.5; font-variant-numeric: tabular-nums;
    }
    .course_review .review_menu .ant-menu-submenu-open > ul.ant-menu-sub:not(.ant-menu-hidden) {
      display: flex; flex-wrap: wrap; gap: 10px;
      margin: 0; padding: 0; width: 100%; border: 0; background: transparent; box-shadow: none;
    }
    .course_review .review_menu .ant-menu-sub:not(:empty)::before,
    .course_review .review_menu .ant-menu-sub::after { display: none; }
    .course_review .review_menu .ant-menu-submenu-open > .ant-menu-sub:empty::before {
      content: "暂无课次"; color: var(--r-muted); font-size: 13px; line-height: 1.5; padding-left: 14px;
    }
    .course_review .review_menu .ant-menu-sub > li.ant-menu-item {
      flex: 1 1 206px; min-width: min(100%, 206px); max-width: calc(50% - 5px); width: auto;
      display: flex; align-items: center; min-height: 43px; height: auto; line-height: 1.5;
      margin: 0 !important; padding: 9px 14px !important;
      border: 0; border-radius: 9px; box-sizing: border-box;
      background: var(--r-control); color: var(--r-ink);
    }
    .course_review .review_menu .ant-menu-sub > li.ant-menu-item::after { display: none; }
    .course_review .review_menu .ant-menu-item .ant-menu-title-content {
      min-width: 0; width: 100%; white-space: normal; overflow-wrap: anywhere;
    }
    .course_review .review_menu .ant-menu-item .week_info { flex-wrap: wrap; row-gap: 2px; }
    .course_review .review_menu .ant-menu-item .week_info > div:first-child {
      display: inline-flex; gap: 8px; align-items: center; font-weight: 600;
    }
    .course_review .review_menu .ant-menu-item .week_info .anticon + span { margin-left: 0; }
    .course_review .review_menu .ant-menu-item .week_info > div + div { font-size: 13px; font-weight: 400; }
    .course_review .review_menu .ant-menu-item .week_info .anticon {
      font-size: 16px; margin: 0; color: var(--r-accent) !important;
    }
    .course_review .review_menu .ant-menu-item [data-elrc-date]::after {
      content: attr(data-elrc-date);
      color: var(--r-muted); font-size: 12px; font-variant-numeric: tabular-nums; margin-left: auto;
    }
    .course_review .review_menu .ant-menu-sub > .ant-menu-item:not(.ant-menu-item-disabled):is(:hover,:focus-visible,.ant-menu-item-selected) {
      background: var(--r-tint); color: var(--r-accent);
    }
    .course_review .review_menu .ant-menu-sub > .ant-menu-item-disabled { opacity: .6; }
    .course_review :is(button,[role="menuitem"]):focus-visible { outline: 2px solid var(--r-accent); outline-offset: -2px; }
    @media (max-width: 865px) {
      .course_review .review_menu > .ant-menu-submenu { grid-template-columns: 132px minmax(0, 1fr); gap: 12px; }
      .course_review .review_menu .ant-menu-submenu-title .week_info { flex-direction: column; align-items: start; gap: 2px; }
      .course_review .review_menu .ant-menu-item .week_info { column-gap: 8px; }
      .course_review .review_menu .ant-menu-sub > li.ant-menu-item {
        flex-basis: 190px; min-width: min(100%, 190px); padding-inline: 10px !important;
      }
    }
    @media (max-width: 600px) {
      .course-review-contanier .course_review { padding: 14px 14px 6px; }
      .course_review .review_main .review_info { grid-area: 2 / 1 / auto / -1; margin-top: 6px !important; }
      .course_review .review_main .review_videomenu { grid-row: 3; margin-top: 10px !important; }
      .course_review .review_menu > .ant-menu-submenu { grid-template-columns: 1fr; gap: 3px; padding: 6px 0 11px; }
      .course_review .review_menu .ant-menu-submenu-title .week_info { flex-direction: row; align-items: center; gap: 10px; }
      .course_review .review_menu .ant-menu-sub > li.ant-menu-item { max-width: 100%; }
    }
    `;
  }
}
