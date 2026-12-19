(() => {
  const page = new URL(location.href);
  const token = page.searchParams.get('elrcTranscriptSync');
  if (token) {
    document.addEventListener('play', event => {
      if (event.target instanceof HTMLMediaElement) event.target.pause();
    }, true);
  }
  const clean = node => node?.textContent.trim() || '';
  const slot = (week, day, section) => week && day && section
    ? [week, day.replace('周天','周日'), section.replace(/\s/g,'').replace(/^(\d+)-\1$/, '$1')].join('|') : '';
  let opened;
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (msg.type !== 'readCourse' || msg.token !== token) return;
    const url = new URL(location.href);
    const params = url.searchParams;
    const name = clean(document.querySelector('.header_title .course_node, .elrc-course-heading')) ||
      clean(document.querySelector('.header_title .breadcrumb_nav')).replace(/[>›»＞\s]+$/, '');
    const current = slot(params.get('week'), params.get('weekDay'), params.get('realSection'));
    const slots = [], dates = [];
    let selected;
    for (const group of document.querySelectorAll('.review_student .menu_drawer_body .left_menu_sufe > .el-menu > .el-submenu')) {
      const title = group.querySelector(':scope > .el-submenu__title');
      if (!title) continue;
      const week = clean(title.querySelector('.week') || title).match(/\d+/)?.[0];
      for (const item of group.querySelectorAll(':scope > .el-menu > .el-menu-item')) {
        const label = clean(item.querySelector('.section_name_section'));
        if (!label) continue;
        const key = slot(week, label.match(/周[一二三四五六日天]/)?.[0],
          label.match(/第\s*(\d+(?:\s*-\s*\d+)?)\s*节/)?.[1]);
        slots.push(key);
        const range = [...clean(title.querySelector('.date')).matchAll(/(\d{4})[.\/-](\d{1,2})[.\/-](\d{1,2})/g)]
          .map(([,y,m,d]) => [y,m.padStart(2,'0'),d.padStart(2,'0')].join('-'));
        const date = clean(item.querySelector('.section_name_date')).match(/(?:(\d{4})[年.\/-])?(\d{1,2})[月.\/-](\d{1,2})/);
        const suffix = date && '-' + date[2].padStart(2,'0') + '-' + date[3].padStart(2,'0');
        dates.push(!date ? '' : date[1] ? date[1]+suffix : range.map(d => d.slice(0,4)+suffix)
          .find(d => range[0] <= d && d <= range[1]) || '');
        if (item.classList.contains('is-active')) selected = key;
      }
    }
    if (!name || !current || !slots.includes(current) || (selected && selected !== current)) return respond(null);
    let text = '';
    if (token && msg.text) {
      const root = document.querySelector('.left_overview_container');
      const tab = [...root?.querySelectorAll('.fast_view_tabs_sufe .tab') || []]
        .find(el => /语音文本|逐字稿/.test(clean(el)));
      text = [...root?.querySelectorAll('.paragraph') || []].map(row =>
        [...row.querySelectorAll('span[slot="reference"]')].map(clean).filter(Boolean).join(' ')
      ).filter(Boolean).join('\n\n');
      if (!text && tab && tab !== opened) {
        opened = tab;
        tab.click();
      }
    }
    respond({name, path:url.pathname, current, slots, dates, text});
  });
})();
