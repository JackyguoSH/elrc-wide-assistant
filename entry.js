(() => {
  'use strict';

  const origin = 'https://elrc.shanghaitech.edu.cn';
  const coursesURL = origin + '/unifiedplatform/#/learn/mycourse';
  const originalHome = origin + '/learn/?elrcEntry=home';
  const loginURL = 'https://ids.shanghaitech.edu.cn/authserver/login?service=' + origin + '/unifiedlogin/v1/cas/login';
  const entryKey = 'elrc-wide:entry';
  const shelfSelector = '.learn_course_container .stu_course_list .stu_course_info_wrapper';
  const rendered = new WeakMap();
  const classroomSelector = '.preview_content .menu_contents .aside_content .aside_item';
  const page = new URL(location.href);
  const home = /^\/learn\/?$/.test(page.pathname);
  const platform = /^\/unifiedplatform\/?$/.test(page.pathname);
  const requestCourses = page.search === '?elrcEntry=courses';
  const onList = () => /^#\/learn\/mycourse\/?(?:\?|$)/.test(location.hash);
  if (page.origin !== origin || page.searchParams.has('elrcTranscriptSync')) return;

  // Only carry the navigation intent through the school's login in this tab.
  // No credentials, profile data or return URL is needed.
  function mark(step) {
    try {
      if (step) sessionStorage.setItem(entryKey, JSON.stringify({step, time: Date.now()}));
      else sessionStorage.removeItem(entryKey);
      return true;
    } catch { return false; }
  }

  function pending() {
    try {
      const state = JSON.parse(sessionStorage.getItem(entryKey));
      const ttl = state?.step === 'login' ? 15 * 60000 : 60000;
      return state && Date.now() - state.time < ttl ? state.step : '';
    } catch { return ''; }
  }

  function element(tag, className, label) {
    const node = document.createElement(tag);
    node.className = className;
    if (label) node.textContent = label;
    return node;
  }

  function showShortcut(loggedIn) {
    const bar = element('div', 'elrc-entry-retry');
    const action = element('a', '', loggedIn ? '打开我的课程' : '登录并打开我的课程');
    action.href = loggedIn ? coursesURL : loginURL;
    action.addEventListener('click', () => mark(loggedIn ? 'courses' : 'login'));
    const close = element('button', '', '×');
    close.setAttribute('aria-label', '留在首页');
    close.onclick = () => bar.remove();
    bar.append(action, close);
    document.body.append(bar);
    return bar;
  }

  function watchHome(signal, quick) {
    if (page.search === '?elrcEntry=home') {
      mark('');
      return;
    }
    const prior = pending();
    if (location.hash || (page.search && !requestCourses) || (!quick && !requestCourses && prior !== 'login')) return;
    if (prior === 'logout' && !requestCourses) return;
    let timer, retry, offer = false;
    function shortcut(loggedIn) {
      if (!document.body || retry) return;
      retry = showShortcut(loggedIn);
      retry.querySelector('button').addEventListener('click', stop);
    }
    const observer = new MutationObserver(inspect);
    let stopped = false;
    function stop() {
      stopped = true;
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(fallback);
      clearTimeout(deadline);
    }
    function redirect(loggedIn) {
      if (stopped || location.href !== page.href) return;
      // The first guest header on the CAS return can still be a placeholder.
      // Keep watching for the account menu, without sending another login.
      if (!loggedIn && prior === 'login') {
        shortcut(false);
        return;
      }
      stop();
      retry?.remove();
      retry = null;
      const step = loggedIn ? 'courses' : 'login';
      // A failed or cancelled SSO must leave the original page usable.
      if (prior === 'courses' || !mark(step)) {
        shortcut(loggedIn);
        return;
      }
      location.replace(loggedIn ? coursesURL : loginURL);
    }
    function inspect() {
      if (stopped || !document.body) return;
      if (location.href !== page.href) { stop(); return; }
      const header = document.querySelector('.tabs_view_9_vision_1, #head_container');
      const links = [...document.querySelectorAll('.menu_view .menu_item a[href], header nav a[href]')];
      const has = text => links.some(a => a.textContent.trim() === text);
      if (header?.querySelector('.right_view .el-dropdown .el-avatar') || has('学习空间')) {
        redirect(true);
        return;
      }
      // Vue may briefly show the guest menu while restoring the account.
      const guest = header?.querySelector('.right_view .login_icon[href]') || has('个人空间');
      if (guest && !timer) timer = setTimeout(() => redirect(false), 650);
      if (!guest) { clearTimeout(timer); timer = null; }
      if (offer && !guest) shortcut(false);
    }
    const fallback = setTimeout(() => {
      offer = true;
      inspect();
    }, 2000);
    const deadline = setTimeout(() => {
      stop();
      if (document.body) shortcut(false);
      else document.addEventListener('DOMContentLoaded', () => shortcut(false), {once:true, signal});
    }, 12000);
    signal.addEventListener('abort', () => { stop(); retry?.remove(); });
    document.addEventListener('pointerdown', stop, {once: true, capture: true, signal});
    document.addEventListener('keydown', stop, {once: true, capture: true, signal});
    window.addEventListener('hashchange', stop, {once: true, signal});
    // At document_start neither the root element nor body is guaranteed to exist.
    observer.observe(document, {subtree:true, childList:true, characterData:true,
      attributes:true, attributeFilter:['href','class']});
    inspect();
  }

  function openClassroom(signal) {
    const observer = new MutationObserver(find);
    const deadline = setTimeout(stop, 15000);
    function stop() {
      observer.disconnect();
      clearTimeout(deadline);
    }
    function find() {
      const item = [...document.querySelectorAll(classroomSelector)].find(node =>
        node.querySelector('.item_name')?.textContent.trim() === '在线课堂');
      if (!item) return;
      stop();
      if (!document.querySelector('.preview_content .menu_contents .main iframe[src*="/out/coursereview"]')) {
        item.click();
      }
    }
    // Never take the selection back after the user opens an overview, notes or assignments.
    document.addEventListener('click', e => {
      if (e.target.closest?.(classroomSelector)) stop();
    }, {capture: true, signal});
    signal.addEventListener('abort', stop);
    observer.observe(document, {subtree: true, childList: true, characterData: true});
    find();
  }

  function clock(seconds) {
    const minutes = Math.floor(seconds / 60);
    const pad = n => String(n).padStart(2, '0');
    return (minutes >= 60 ? Math.floor(minutes / 60) + ':' + pad(minutes % 60) : minutes) +
      ':' + pad(Math.floor(seconds % 60));
  }

  function recentLessons(records, titles) {
    const recent = new Map();
    for (const [key, record] of Object.entries(records)) {
      if (!key.startsWith('resume:/learn/videoreview/') || !record?.course) continue;
      const {position, duration, updatedAt, course} = record;
      const term = titles.get(course);
      if (term == null || (record.term && term && term !== record.term)) continue;
      if (![position, duration, updatedAt].every(Number.isFinite) || updatedAt <= 0 ||
          recent.get(course)?.updatedAt >= updatedAt) continue;
      const match = /^resume:(\/learn\/videoreview\/[\w-]+)\?([^#]*)$/.exec(key);
      if (!match) continue;
      const url = new URL(match[1], origin);
      const params = new URLSearchParams(match[2]);
      for (const name of ['id', 'week', 'weekDay', 'realSection']) {
        url.searchParams.set(name, params.get(name) || '');
      }
      const week = params.get('week'), day = params.get('weekDay'), section = params.get('realSection');
      const label = [week && '第' + week + '周', day, section && '第' + section + '节'].filter(Boolean).join(' ');
      recent.set(course, {course, label, url, position, duration, updatedAt, completed: record.completed});
    }
    return [...recent.values()].filter(r => !r.completed && r.position > 10 && r.position < r.duration - 10)
      .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3);
  }

  function renderHeader(grid, records, titles, count) {
    const lessons = recentLessons(records, titles);
    const signature = JSON.stringify([lessons, count]);
    const old = grid.querySelector(':scope > .elrc-shelf');
    if (old && rendered.get(old) === signature) return;
    const shelf = element('section', 'elrc-shelf');
    rendered.set(shelf, signature);
    const row = element('div', 'elrc-shelf-title');
    const homeLink = element('a', '', '原站首页');
    homeLink.href = originalHome;
    const courses = element('h2', '', '我的课程');
    if (count) courses.append(element('small', 'elrc-count', count + ' 门'));
    const heading = element('h2', '', '继续观看');
    heading.append(element('small', '', '本机记录'));
    row.append(lessons.length ? heading : courses, homeLink);
    shelf.append(row);
    if (lessons.length) {
      const list = element('div', 'elrc-recent');
      for (const {course, label, url, position, duration} of lessons) {
        const link = element('a', 'elrc-continue');
        link.href = url.href;
        link.target = '_blank';
        link.rel = 'noopener';
        const info = element('span', 'elrc-continue-info');
        const detail = [label, clock(position) + ' / ' + clock(duration)].filter(Boolean).join(' · ');
        link.title = course + ' · ' + detail;
        info.append(element('strong', '', course), element('span', '', detail));
        const progress = element('span', 'elrc-continue-progress');
        const line = element('span', '');
        line.style.width = (100 * position / duration) + '%';
        progress.append(line);
        link.append(element('span', 'elrc-play'), info, progress);
        list.append(link);
      }
      shelf.append(list, courses);
    }
    if (old) old.replaceWith(shelf);
    else grid.prepend(shelf);
  }

  // The school's cover image already includes the title and teacher. Use the
  // native class code and department as the cover when both codes agree.
  function coverVariant(code, section) {
    code = code.trim().toUpperCase();
    section = section.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9-]*\d[A-Z0-9-]*$/.test(code) || section.length > 13 ||
        !(section === code || section.startsWith(code + '.'))) return '';
    let hash = 5381;
    for (const char of code) hash = (hash * 33 ^ char.charCodeAt(0)) >>> 0;
    return String(hash % 10);
  }

  // One decorative path per cover, generated locally and shared across sections.
  const motifs = [
    i => 'M0 ' + (87 + i) + ' C70 ' + (115 - i * 3) + ' 72 ' + (i * 4 - 52) + ' 164 ' + (44 + i * 4),
    i => 'M' + (35 + i) + ' ' + (13 + i * 3.6) + ' l56 -26 57 22 -56 26z',
    i => 'M73 -5 a' + i * 3 + ' 61 -26 0 1 54 110 a' + i * 3 + ' 61 -26 0 1 -54 -110',
    i => 'M' + (8 + i * 3) + ' 107 Q' + (106 - i * 3) + ' ' + (48 - i * 3) + ' 160 ' + (34 + i * 4),
    i => 'M' + (15 + 4*i) + ' 112 v-35 a80 80 0 0 1 80 -80 h80',
  ].map(makeLine => Array.from({length: 19}, (_, i) => makeLine(i + 1)).join(' '));

  function decorateCard(card) {
    // The same toolbar can also contain 评价. Its items may load after the cover.
    for (const item of card.querySelectorAll('.img-container .cb_option_btns > .cb_opt_item')) {
      item.classList.toggle('elrc-skip-action', /^(退出|统计)$/.test(item.textContent.trim()));
    }
    const status = card.querySelector('.status_box');
    status?.classList.toggle('elrc-zero', /^已学习\s*0(?:\.0+)?\s*%$/.test(status.textContent.trim()));
    const link = card.querySelector('.img-container > a');
    const fields = card.querySelector('.college')?.children;
    const variant = link && fields?.length === 2 ? coverVariant(fields[0].textContent, fields[1].textContent) : '';
    const old = card.querySelector('.elrc-motif');
    if (variant && old?.parentElement === link && card.dataset.elrcCover === variant) return;
    old?.remove();
    if (!variant) {
      delete card.dataset.elrcCover;
      return;
    }
    link.append(makeMotif(variant));
    card.dataset.elrcCover = variant;
  }

  function makeMotif(variant) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'elrc-motif');
    svg.setAttribute('viewBox', '0 0 150 100');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', motifs[Number(variant) % motifs.length]);
    svg.append(path);
    return svg;
  }

  function courseTheme(grid, systemDark) {
    // Inspect the site's surface, never the background applied by this extension.
    const theme = document.documentElement.dataset.darkreaderScheme ||
      grid.closest('[data-theme="dark"], [data-theme="light"]')?.dataset.theme;
    if (theme === 'dark' || theme === 'light') return theme;
    for (let node = grid.parentElement; node; node = node.parentElement) {
      const color = getComputedStyle(node).backgroundColor;
      if (!color.startsWith('rgb')) continue;
      const [r, g, b, alpha = 1] = color.match(/[\d.]+/g).map(Number);
      if (alpha >= 0.5) return 0.2126 * r + 0.7152 * g + 0.0722 * b < 140 ? 'dark' : 'light';
    }
    return systemDark ? 'dark' : 'light';
  }

  const navPaths = {
    '我的课程': 'M5 3h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2V5q0-2 2-2Zm11 0h3q2 0 2 2v3q0 2-2 2h-3q-2 0-2-2V5q0-2 2-2ZM5 14h3q2 0 2 2v3q0 2-2 2H5q-2 0-2-2v-3q0-2 2-2Zm11 0h3q2 0 2 2v3q0 2-2 2h-3q-2 0-2-2v-3q0-2 2-2Z',
    '在线课堂': 'M5 4h14q3 0 3 3v9q0 3-3 3H5q-3 0-3-3V7q0-3 3-3ZM10 8.5l5 3-5 3Z',
    '我的笔记': 'M7 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM4 18a3 3 0 0 1 3-3h13M9 7h6M9 11h4',
    '学习统计': 'M3 20h18M5.5 16V10M12 16V4M18.5 16V7',
    '消息通知': 'M5.5 9a6.5 6.5 0 0 1 13 0c0 3 .6 4.7 2 6.5A1 1 0 0 1 19.7 17H4.3a1 1 0 0 1-.8-1.5c1.4-1.8 2-3.5 2-6.5ZM10 20a2.5 2.5 0 0 0 4 0',
    '账号管理': 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1',
    home: 'M3 10l9-7 9 7v9a2 2 0 0 1-2 2h-5v-7h-4v7H5a2 2 0 0 1-2-2Z',
    panel: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 4v16m7-11-3 3 3 3',
  };

  function navIcon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'elrc-learn-icon');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.dataset.label = name;
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', navPaths[name]);
    svg.append(path);
    return svg;
  }

  // Keep Ant's original items, focus order and click handlers. The narrow
  // layout already has a drawer controlled by the site.
  let compact = true; // Keep manual expansion until the next page load.
  function enhanceLearningNav(signal) {
    const desktop = window.matchMedia('(min-width: 769px)');
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
    let side, toggle, queued = false;
    function clean() {
      if (!side) return;
      side.classList.remove('elrc-learn-nav', 'elrc-compact');
      delete side.dataset.elrcTheme;
      side.querySelectorAll('.elrc-nav-head, .elrc-nav-home, .elrc-learn-icon').forEach(node => node.remove());
      side = toggle = null;
    }
    function setCompact(value) {
      compact = value;
      if (!side) return;
      side.classList.toggle('elrc-compact', compact);
      toggle.title = compact ? '展开侧栏' : '收起侧栏';
      toggle.setAttribute('aria-label', toggle.title);
      toggle.setAttribute('aria-expanded', String(!compact));
    }
    function render() {
      queued = false;
      if (signal.aborted || !desktop.matches) return clean();
      const menu = document.querySelector('.uf-learn-layout-content > .uf-learn-left-part.expand_on > .ant-menu-inline');
      if (!menu?.querySelector('.menu-item-text')) return clean();
      if (side !== menu.parentElement || !side.classList.contains('elrc-learn-nav') || !side.contains(toggle) ||
          !menu.nextElementSibling?.classList.contains('elrc-nav-home')) {
        clean();
        side = menu.parentElement;
        side.classList.add('elrc-learn-nav');
        observer.observe(side, {attributes: true, attributeFilter: ['class', 'data-theme']});
        const head = element('div', 'elrc-nav-head');
        toggle = element('button', 'elrc-nav-toggle');
        toggle.type = 'button';
        toggle.append(navIcon('panel'));
        toggle.onclick = () => {
          setCompact(!compact);
        };
        head.append(element('span', '', '学习空间'), toggle);
        const home = element('a', 'elrc-nav-home');
        home.href = originalHome;
        home.title = '原站首页';
        home.append(navIcon('home'), element('span', '', home.title));
        menu.before(head);
        menu.after(home);
        setCompact(compact);
      }
      const theme = courseTheme(menu, systemDark.matches);
      if (side.dataset.elrcTheme !== theme) side.dataset.elrcTheme = theme;
      for (const item of menu.querySelectorAll(':scope > .ant-menu-item')) {
        const name = item.querySelector('.menu-item-text')?.textContent.trim();
        const slot = item.querySelector('a > .anticon');
        const old = slot?.querySelector('.elrc-learn-icon');
        if (!slot || old?.dataset.label === name) continue;
        old?.remove();
        if (Object.hasOwn(navPaths, name)) slot.append(navIcon(name));
      }
    }
    function schedule() {
      if (queued || signal.aborted) return;
      queued = true;
      requestAnimationFrame(render);
    }
    const observer = new MutationObserver(changes => {
      if (desktop.matches && (!side?.isConnected ||
          changes.some(c => c.type === 'attributes' || side.contains(c.target)))) schedule();
    });
    observer.observe(document, {subtree: true, childList: true, characterData: true});
    observer.observe(document.documentElement, {attributes: true, attributeFilter: ['data-darkreader-scheme', 'data-theme']});
    desktop.addEventListener('change', schedule, {signal});
    systemDark.addEventListener('change', schedule, {signal});
    signal.addEventListener('abort', () => {
      observer.disconnect();
      clean();
    });
    render();
  }

  function enhanceList(signal) {
    let records = {}, queued = false, loaded = false;
    const observer = new MutationObserver(schedule);
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
    const themeAttributes = {attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-darkreader-scheme']};
    function schedule() {
      if (queued || signal.aborted) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (!signal.aborted && onList()) render();
      });
    }
    function render() {
      for (const grid of document.querySelectorAll(shelfSelector)) {
        const cards = grid.querySelectorAll('.cd_course_container .my_course_box.spoc_box');
        const list = grid.closest('.stu_course_list');
        const titles = new Map();
        for (const button of grid.querySelectorAll('.elrc-classroom-btn')) {
          if (!button.parentElement.querySelector('.spoc_box .course_title')) button.remove();
        }
        for (const card of cards) {
          const title = card.querySelector('.course_title');
          if (!title?.textContent.trim()) continue;
          const name = title.textContent.trim();
          decorateCard(card);
          const term = card.querySelector('.bottom_tips .date')?.textContent
            .match(/20\d\d\s*[-–—]\s*20\d\d\s*[-–—]\s*\d/)?.[0].replace(/\D/g, '') || '';
          // Don't associate a recent lecture with an ambiguous class or another semester.
          titles.set(name, titles.has(name) ? null : term);
          const container = card.closest('.cd_course_container');
          let button = container.querySelector('.elrc-classroom-btn');
          if (!button) {
            button = element('button', 'elrc-classroom-btn', '查看课次');
            button.type = 'button';
            // The site owns the course identifier and access checks.
            button.onclick = () => container.querySelector('.course_title')?.click();
            container.append(button);
          }
          button.setAttribute('aria-label', '查看课次 · ' + name);
        }
        // Keep the filter bar stable after a search with no results.
        const active = titles.size > 0 || (list.classList.contains('elrc-course-list') &&
          !grid.querySelector('.my_course_box') && !!grid.querySelector('.ant-empty'));
        list.classList.toggle('elrc-course-list', active);
        grid.classList.toggle('elrc-course-grid', active);
        if (active) {
          observer.observe(grid.closest('.learn_course_container'), themeAttributes);
          const theme = courseTheme(grid, systemDark.matches);
          if (grid.dataset.elrcTheme !== theme) grid.dataset.elrcTheme = theme;
          if (pending() === 'courses' || pending() === 'login') mark('');
          const total = list.querySelector('.ant-pagination-total-text')?.textContent.match(/\d+/)?.[0];
          renderHeader(grid, records, titles, total || cards.length);
          if (loaded) document.documentElement.classList.remove('elrc-list-start');
        } else {
          delete grid.dataset.elrcTheme;
          grid.querySelector('.elrc-shelf')?.remove();
        }
      }
    }
    function refresh() {
      if (document.hidden || signal.aborted) return;
      chrome.storage.local.get(null, values => {
        if (signal.aborted || chrome.runtime.lastError) return;
        loaded = true;
        records = values;
        schedule();
      });
    }
    // Stylesheets and Dark Reader can change after the course grid is mounted.
    observer.observe(document, {subtree: true, childList: true, characterData: true});
    observer.observe(document.documentElement, themeAttributes);
    if (document.body) observer.observe(document.body, themeAttributes);
    else document.addEventListener("DOMContentLoaded", () => observer.observe(document.body, themeAttributes), {once:true, signal});
    systemDark.addEventListener('change', schedule, {signal});
    document.addEventListener('visibilitychange', refresh, {signal});
    signal.addEventListener('abort', () => {
      observer.disconnect();
      document.querySelectorAll('.elrc-course-grid').forEach(grid => {
        grid.classList.remove('elrc-course-grid');
        delete grid.dataset.elrcTheme;
      });
      document.querySelectorAll('.elrc-course-list').forEach(list => list.classList.remove('elrc-course-list'));
      document.querySelectorAll('[data-elrc-cover]').forEach(card => delete card.dataset.elrcCover);
      document.querySelectorAll('.elrc-zero').forEach(node => node.classList.remove('elrc-zero'));
      document.querySelectorAll('.elrc-skip-action').forEach(item => item.classList.remove('elrc-skip-action'));
      document.querySelectorAll('.elrc-shelf, .elrc-classroom-btn, .elrc-motif').forEach(node => node.remove());
    });
    schedule();
    refresh();
  }

  let controller;
  function apply() {
    controller?.abort();
    controller = new AbortController();
    const {signal} = controller;
    const root = document.documentElement;
    if (platform && onList()) {
      root.classList.add('elrc-list-start');
      const release = () => root.classList.remove('elrc-list-start');
      const timeout = setTimeout(release, 1800);
      signal.addEventListener('abort', () => {
        clearTimeout(timeout);
        release();
        root.classList.remove('elrc-list-page');
      }, {once:true});
    }
    chrome.storage.local.get({enabled: true, quickCourses: true}, ({enabled, quickCourses}) => {
      if (signal.aborted) return;
      if (chrome.runtime.lastError || !enabled) {
        controller.abort();
        return;
      }
      if (platform && onList()) root.classList.add('elrc-list-page');
      document.addEventListener('click', event => {
        const item = event.target.closest?.('a,button,li,[role="menuitem"]');
        if (item && /^(退出登录|安全退出|注销登录)$/.test(item.textContent.trim())) mark('logout');
      }, {capture: true, signal});
      if (home) watchHome(signal, quickCourses);
      else if (platform) {
        if (location.hash.startsWith('#/learn/')) enhanceLearningNav(signal);
        if (onList()) enhanceList(signal);
        else if (pending() === 'login' && !page.search && /^(#\/?)?$/.test(location.hash)) {
          mark('courses');
          location.replace(coursesURL);
        }
      } else if (/^\/learn\/course\/preview\/spoc\/[\w-]+\/?$/.test(page.pathname)) {
        if (!page.search && !page.hash) openClassroom(signal);
        enhanceCourseDetail(signal, {coursesURL, element, coverVariant, makeMotif, courseTheme});
      }
    });
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.enabled || (home && changes.quickCourses)) apply();
  });
  if (platform) window.addEventListener('hashchange', apply);
  apply();
})();
