// Shared by the isolated replay script and the extension's course manager.
const transcriptExport = (() => {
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
  function course(withText = false) {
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
    if (!name || !current || !slots.includes(current) || (selected && selected !== current)) return null;
    let text = '';
    if (token && withText) {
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
    return {name, path:url.pathname, current, slots, dates, text};
  }
  if (page.pathname.startsWith('/learn/videoreview/')) {
    const requests = new Map();
    document.addEventListener('elrc-batch-result', e => {
      const result = e.detail;
      if (result && typeof result.text === 'string') requests.get(result.id)?.(result);
    });
    chrome.runtime.onMessage.addListener((msg, sender, respond) => {
      if (msg.token !== token) return;
      if (msg.type === 'abortBatch') {
        for (const [id, finish] of requests) {
          finish(null);
          document.dispatchEvent(new CustomEvent('elrc-batch-stop', {detail:id}));
        }
        return;
      }
      if (msg.type === 'batchLesson') {
        const snapshot = course();
        if (!snapshot || snapshot.path !== msg.path || snapshot.name !== msg.name ||
            snapshot.slots[msg.index] !== msg.key || snapshot.dates[msg.index] !== msg.date) {
          respond({changed:true});
          return;
        }
        const id = crypto.randomUUID();
        const timer = setTimeout(() => requests.get(id)?.(null), 16500);
        requests.set(id, data => {
          requests.delete(id);
          clearTimeout(timer);
          respond(data ? {text:data.text, failed:!!data.failed} : {failed:true});
        });
        document.dispatchEvent(new CustomEvent('elrc-batch-read', {detail:{id, index:msg.index, key:msg.key}}));
        return true;
      }
      if (msg.type === 'readCourse' && msg.token === token) respond(course(msg.text));
    });
  }

  function filename(name) {
    const safe = name.replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '_')
      .replace(/^[. ]+|[. ]+$/g, '');
    return [...safe].slice(0, 48).join('') || '逐字稿';
  }
  function download(blob, name) {
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    try {
      link.download = name;
      link.href = url;
      link.hidden = true;
      document.body.append(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  }
  function lesson(text, name, label) {
    if (!text.trim()) return;
    const blob = new Blob([text, '\n'], {type:'text/markdown;charset=utf-8'});
    download(blob, filename(name) + (label ? '_' + filename(label) : '') + '.md');
  }

  // Stream one lesson at a time to the requesting page. Closing the page or
  // cancelling disconnects its private port. No transcript is stored in Chrome storage.
  let active;
  function start({path, current, name, format = 'index'}, bar) {
    if (active) { active.action.focus(); return; }
    const files = [];
    const message = document.createElement('span');
    message.setAttribute('role', 'status');
    const action = document.createElement('button');
    const job = {action};
    active = job;
    action.type = 'button';
    action.textContent = '取消';
    bar.replaceChildren(message, action);
    bar.hidden = false;
    if (bar.id === 'exportProgress') bar.scrollIntoView({block:'nearest'});
    let port;
    const status = text => { message.textContent = name + ' · ' + text; };
    const cancel = () => {
      if (active === job) finish();
      bar.replaceChildren();
      bar.hidden = true;
    };
    function finish(text, blob) {
      if (active !== job) return;
      active = null;
      window.removeEventListener('pagehide', cancel);
      try { port?.disconnect(); } catch { /* Extension was reloaded. */ }
      files.length = 0;
      if (!text) return;
      status(text);
      action.textContent = '关闭';
      if (blob) {
        const again = document.createElement('button');
        again.type = 'button';
        again.textContent = '再次下载';
        const save = () => {
          try { download(blob, filename(name) + '_逐字稿.zip'); }
          catch { status('下载失败，请重试'); }
        };
        again.onclick = save;
        action.before(again);
        save();
      }
    }
    action.onclick = cancel;
    window.addEventListener('pagehide', cancel);
    status('正在读取课程目录，请保持此页打开');
    try {
      port = chrome.runtime.connect({name:'transcript-export'});
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        finish('打包中断，请刷新后重试');
      });
      port.onMessage.addListener(data => {
        if (active !== job) return;
        if (!bar.isConnected) return cancel();
        if (data.type === 'progress') {
          const reading = data.active?.length ? ' · 正在读取第 ' + data.active.join('、') + ' 节' : '';
          status('批量读取 ' + data.step + ' / ' + data.total + reading + '，请保持此页打开');
        }
        if (data.type === 'file') files.push(data);
        if (data.type === 'error') finish(data.message);
        if (data.type === 'done') {
          if (!files.length) return finish('未读到可下载的逐字稿');
          const skipped = data.missing.length ? '，未读到 L' + data.missing.join('、L') : '';
          try { finish('已打包 ' + files.length + ' 篇' + skipped, transcriptZip(files)); }
          catch (e) { finish('打包失败，' + e.message); }
        }
      });
      port.postMessage({path, current, name, format});
    } catch { finish('连接失败，请刷新后重试'); }
  }
  return {course, lesson, start, slot};
})();

// Classic ZIP, method 0 (stored). Entries are flat, in lesson order, with UTF-8 text.
function transcriptZip(files) {
  if (!Array.isArray(files) || files.length >= 0xffff) throw Error('逐字稿数量超出 ZIP 限制');
  const encoder = new TextEncoder();
  const seen = new Set();
  const parts = [], directory = [];
  let offset = 0, directorySize = 0;

  const table = new Uint32Array(256);
  for (let i = 0; i < table.length; i++) {
    let crc = i;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    table[i] = crc;
  }
  function header(size, signature) {
    const view = new DataView(new ArrayBuffer(size));
    view.setUint32(0, signature, true);
    return view;
  }

  for (const {name, text} of files) {
    if (typeof name !== 'string' || name.length > 255 ||
        !/^(?:L[1-9]\d*|\d{4}-\d{2}-\d{2}(?:_\d+(?:-\d+)?)?)\.md$/.test(name)) {
      throw Error('逐字稿文件名无效');
    }
    if (seen.has(name)) throw Error('逐字稿文件重名：' + name);
    seen.add(name);
    if (typeof text !== 'string') throw Error('逐字稿内容无效');
    const label = encoder.encode(name);
    const data = encoder.encode(text + '\n');
    const size = 30 + label.length + data.length;
    directorySize += 46 + label.length;
    if (offset + size + directorySize + 22 >= 0xffffffff) throw Error('逐字稿总大小超出 ZIP 限制');

    let crc = 0xffffffff;
    for (const byte of data) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
    const local = header(30, 0x04034b50);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8
    local.setUint16(12, 33, true); // DOS date 1980-01-01
    local.setUint32(14, ~crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, label.length, true);
    parts.push(local, label, data);

    const entry = header(46, 0x02014b50);
    entry.setUint16(4, 20, true);
    // Copy identical fields from "version needed" through "extra length".
    new Uint8Array(entry.buffer, 6, 26).set(new Uint8Array(local.buffer, 4));
    entry.setUint32(42, offset, true);
    directory.push(entry, label);
    offset += size;
  }

  const end = header(22, 0x06054b50);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end], {type:'application/zip'});
}
