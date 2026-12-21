'use strict';
const $ = id => document.getElementById(id);
let enabled = true, syncing = false, records = [], signature, onlyIssues = false;

function showError(error) {
  if (error.name === 'AbortError') return;
  const target = $('addDialog').open ? 'addNotice' : $('syncPage').hidden ? 'updateNotice' : 'notice';
  $(target).textContent = error.message || '操作未完成，请稍后重试。';
}

function formatTime(date) {
  if (!date) return '—';
  const time = new Date(date);
  const part = n => String(n).padStart(2,'0');
  const now = new Date();
  const prefix = time.toDateString() === now.toDateString() ? '今天' :
    (time.getFullYear() === now.getFullYear() ? '' : time.getFullYear() + '/') +
    part(time.getMonth()+1) + '/' + part(time.getDate());
  return prefix + ' ' + part(time.getHours()) + ':' + part(time.getMinutes());
}

function showPage() {
  const about = location.hash === '#about';
  $('syncPage').hidden = about;
  $('aboutPage').hidden = !about;
  $(about ? 'syncLink' : 'aboutLink').removeAttribute('aria-current');
  $(about ? 'aboutLink' : 'syncLink').setAttribute('aria-current','page');
  document.title = (about ? '关于与更新' : '逐字稿自动保存') + ' · ELRC 宽屏助手';
  if (!about) refreshRecords().catch(showError);
}
window.addEventListener('hashchange',showPage);
document.querySelectorAll('.close').forEach(button => {
  button.onclick = () => button.closest('dialog').close();
});
$('help').onclick = () => $('helpDialog').showModal();

function updateControls() {
  $('schedule').textContent = enabled ? '每天 22:00（北京时间）检查新课次' : '已暂停，请在扩展弹窗中启用宽屏助手';
  $('run').disabled = !enabled || !records.length || syncing;
  $('run').classList.toggle('busy',syncing);
  $('run').querySelector('span').textContent = syncing ? '同步中' : '全部同步';
  $('add').disabled = !enabled || $('refresh').disabled;
  $('emptyAction').disabled = !records.length && !enabled;
}

async function runNow() {
  if (!enabled) throw Error('请先在扩展弹窗中启用宽屏助手。');
  const result = await chrome.runtime.sendMessage({type:'syncNow'});
  $('notice').textContent = result.started ? '' : '已排队，当前同步结束后会再检查一次。';
  syncing = true;
  updateControls();
}
$('run').onclick = () => runNow().catch(showError);

// Interpret existing bindings as well as new results without migrating the database.
function classify(record) {
  const message = record.message || '';
  if (!message) return {kind:'waiting', title:'等待首次同步'};
  if (message.includes('重新授权')) return {kind:'permission', title:'待授权', detail:'需要文件夹权限', issue:true};
  if (message.startsWith('新增')) {
    const missed = message.match(/(\d+) 节未读到/);
    if (missed) return {kind:'retry', title:'待重试', detail:message.split('，')[0] + ' · ' + missed[1] + ' 节待补存', issue:true};
    return {kind:'ok', title:'已同步', detail:message.startsWith('新增 0 ') ? '没有新增' : message.split('，')[0]};
  }
  if (/^(正在|已读取)/.test(message)) {
    return syncing ? {kind:'working',title:'同步中',detail:message} : {kind:'retry',title:'已中断',detail:'请重新同步',issue:true};
  }
  return {kind:'error',title:'同步失败',detail:message.replace(/^已保存 \d+ 篇。/,''),issue:true};
}

let openMenu;
function closeMenu(focus = false) {
  if (!openMenu) return;
  openMenu.hidden = true;
  const toggle = openMenu.previousElementSibling;
  toggle.setAttribute('aria-expanded','false');
  if (focus) toggle.focus();
  openMenu = null;
}
document.addEventListener('click', event => {
  if (!event.target.closest('.more')) closeMenu();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(true); });
document.addEventListener('focusin', e => { if (!e.target.closest('.tools')) closeMenu(); });

async function grant(record) {
  if (await record.dir.requestPermission({mode:'readwrite'}) !== 'granted') {
    throw Error('未获得文件夹权限。请允许读写原文件夹，或解绑后重新选择保存位置。');
  }
  await runNow();
}
function confirmRemove(record) {
  $('removeDetail').textContent = '将停止自动保存「' + record.name + '」的逐字稿。已保存在本机的文件会保留。';
  const button = $('confirmRemove');
  button.onclick = async () => {
    button.disabled = true;
    try {
      if ((await courses('get',record.path))?.id === record.id) await courses('delete',record.path);
      $('confirmDialog').close();
      await refreshRecords();
    } catch (error) {
      $('confirmDialog').close();
      showError(error);
    } finally { button.disabled = false; }
  };
  $('confirmDialog').showModal();
}

function makeRow(record, status) {
  const row = $('record').content.firstElementChild.cloneNode(true);
  const find = selector => row.querySelector(selector);
  row.dataset.kind = status.kind;
  find('h3').textContent = record.name;
  find('.folder').textContent = find('.folder').title = record.dir.name;
  find('.format').textContent = record.format === 'date' ? '按日期' : '按课次';
  find('.status').textContent = status.title;
  find('.result p').textContent = status.detail || '';
  find('.result').title = record.message || status.title;
  const time = find('time');
  time.textContent = formatTime(record.updated);
  if (record.updated) {
    time.dateTime = new Date(record.updated).toISOString();
    time.title = new Date(record.updated).toLocaleString();
  }
  const needsGrant = status.kind === 'permission';
  find('.grant').hidden = !needsGrant;
  find('.reauthorize').hidden = needsGrant;
  for (const button of row.querySelectorAll('.grant,.reauthorize')) {
    button.disabled = !enabled;
    button.onclick = () => grant(record).catch(showError);
  }
  const more = find('.more');
  more.setAttribute('aria-label',record.name + '，更多操作');
  more.onclick = () => {
    const menu = find('.menu'), wasOpen = openMenu === menu;
    closeMenu();
    if (wasOpen) return;
    more.setAttribute('aria-expanded','true');
    menu.hidden = false;
    openMenu = menu;
    menu.classList.toggle('above',more.getBoundingClientRect().bottom + menu.offsetHeight + 12 > innerHeight);
    menu.querySelector('button:not([hidden]):enabled')?.focus();
  };
  find('.remove').onclick = () => confirmRemove(record);
  return row;
}

function renderList() {
  closeMenu();
  const query = $('search').value.trim().toLowerCase();
  const items = records.map(record => ({record, status:classify(record)}));
  const issues = items.filter(item => item.status.issue);
  $('count').textContent = items.length;
  $('attention').textContent = issues.length;
  $('all').setAttribute('aria-pressed',String(!onlyIssues));
  $('issues').setAttribute('aria-pressed',String(onlyIssues));
  const visible = (onlyIssues ? issues : items).filter(({record}) =>
    [record.name,record.dir.name].some(s => s.toLowerCase().includes(query)));
  $('list').replaceChildren(...visible.map(({record,status}) => makeRow(record,status)));
  $('list').setAttribute('aria-busy','false');
  $('empty').hidden = Boolean(visible.length);
  document.querySelector('.columns').hidden = !visible.length;
  if (visible.length) return;
  const none = !items.length;
  const resolved = onlyIssues && !issues.length;
  $('empty').querySelector('h2').textContent = none ? '还没有绑定课程' : resolved ? '没有需要处理的课程' : '没有匹配的课程';
  $('empty').querySelector('p').textContent = none ? '打开一节课程回放，选择文件夹后即可自动保存逐字稿。' :
    resolved ? '可以返回查看全部已绑定课程。' : '试试课程名称或保存文件夹的其他关键词。';
  $('emptyAction').textContent = none ? '添加第一门课' : '查看全部课程';
  $('emptyAction').onclick = () => {
    $('search').value = '';
    onlyIssues = false;
    if (none) $('add').click();
    else renderList();
  };
}
$('search').oninput = renderList;
$('all').onclick = () => { onlyIssues = false; renderList(); };
$('issues').onclick = () => { onlyIssues = true; renderList(); };

let fetchId = 0;
async function refreshRecords() {
  const id = ++fetchId;
  const saved = await courses('getAll');
  // Avoid waking an idle service worker just to redraw completed courses.
  const active = syncing || saved.some(r => /^(正在|已读取)/.test(r.message));
  const state = active ? await chrome.runtime.sendMessage({type:'syncStatus'}) : {running:false};
  if (id !== fetchId) return;
  records = saved;
  if (syncing && !state.running) $('notice').textContent = '';
  syncing = state.running;
  updateControls();
  const value = JSON.stringify([enabled,syncing,records.map(r => [r.id,r.name,r.dir.name,r.format,r.updated,r.message])]);
  if (value === signature) return;
  signature = value;
  renderList();
}
function poll() {
  if (!$('syncPage').hidden && !document.hidden) refreshRecords().catch(showError);
}
setInterval(poll,1500);
document.addEventListener('visibilitychange',poll);
chrome.storage.onChanged.addListener((changes,area) => {
  if (area === 'local' && changes.enabled) {
    enabled = changes.enabled.newValue !== false;
    updateControls();
    poll();
  }
});
chrome.storage.local.get({enabled:true}).then(settings => {
  enabled = settings.enabled;
  updateControls();
}).catch(showError);

$('installed').textContent = 'v' + chrome.runtime.getManifest().version;
const wave = document.querySelector('.waves');
for (let i = 0; i < 24; i++) {
  const line = document.createElementNS('http://www.w3.org/2000/svg','path');
  line.setAttribute('d','M0 ' + (135 + i*2) + ' C145 ' + (205-i*2) + ' 155 ' + (-100+i*5) + ' 420 ' + (60+i*4));
  wave.append(line);
}
showPage();

// Keep the directory picker on the original button click (user activation).
{
  const dialog = $('addDialog'), box = $('available');
  const courseKey = path => path.replace(/\/$/, '');
  let candidates = [];

  function setBusy(busy) {
    $('refresh').disabled = $('bind').disabled = busy;
    $('add').disabled = busy || !enabled;
    box.setAttribute('aria-busy', String(busy));
    for (const control of box.querySelectorAll('button, select')) control.disabled = busy;
  }

  function updateBulkAction() {
    $('bind').hidden = !candidates.length;
    $('bind').textContent = '选择公共文件夹，为 ' + candidates.length + ' 门课分别建目录';
  }

  async function bindCourse({info,format}, root, shared) {
    const {path,name,current,slots} = info;
    const saved = await courses('getAll');
    if (saved.some(c => courseKey(c.path) === courseKey(path))) throw Error('课程已绑定，请重新查找');
    let dir = root;
    if (shared) {
      const folder = name.replace(/[\\/:*?"<>|]/g,'_').slice(0,60) + '_' + courseKey(path).split('/').pop();
      dir = await root.getDirectoryHandle(folder,{create:true});
    }
    for (const record of saved) {
      if (await dir.isSameEntry(record.dir)) throw Error('该文件夹已绑定其他课程');
    }
    await courses('put',{path,name,current,slots,dir,format:format.value,id:crypto.randomUUID()});
  }

  async function chooseFolder(items, shared) {
    if ($('bind').disabled || !items.length) return;
    setBusy(true);
    $('addNotice').textContent = '';
    try {
      const root = await window.showDirectoryPicker({mode:'readwrite'});
      const failures = [];
      for (const item of items) {
        try {
          // Another settings tab may have bound the course since discovery.
          const save = () => bindCourse(item, root, shared);
          if (navigator.locks) await navigator.locks.request('elrc-bind-course', save);
          else await save();
          item.row.remove();
        } catch (e) {
          failures.push(item.info.name + '：' + e.message);
        }
      }
      candidates = candidates.filter(item => item.row.parentNode === box);
      updateBulkAction();
      const count = items.length - failures.length;
      if (count) {
        onlyIssues = false;
        $('search').value = '';
        if (!candidates.length && dialog.open) dialog.close();
        try { await refreshRecords(); } catch (e) { failures.push(e.message); }
        try { await runNow(); } catch (e) { failures.push(e.message); }
      }
      const success = count ? '已绑定 ' + count + ' 门课程。' : '';
      if (failures.length) showError(Error(success + failures.join('；')));
      else if (dialog.open) $('addNotice').textContent = success;
    } catch (e) {
      if (e.name !== 'AbortError') showError(e);
    } finally {
      setBusy(false);
    }
  }

  function addCandidate(info, previous) {
    const row = document.createElement('div');
    row.className = 'candidate';
    const title = document.createElement('strong');
    const count = document.createElement('small');
    count.textContent = info.slots.length + ' 节';
    title.append(info.name, count);
    title.title = info.name;
    const format = document.createElement('select');
    format.setAttribute('aria-label',info.name + ' 文件命名');
    format.add(new Option('按课次 · L1.md','index'));
    format.add(new Option('按日期 · 年-月-日.md','date'));
    format.value = previous || 'index';
    const button = document.createElement('button');
    button.textContent = '选择文件夹';
    const item = {info,format,row};
    button.onclick = () => chooseFolder([item],false);
    row.append(title,format,button);
    box.append(row);
    candidates.push(item);
  }

  async function discover() {
    if ($('refresh').disabled) return;
    setBusy(true);
    $('addNotice').textContent = '';
    const previous = new Map(candidates.map(({info,format}) => [courseKey(info.path),format.value]));
    candidates = [];
    updateBulkAction();
    box.textContent = '正在查找已打开的回放…';
    try {
      const tabs = await chrome.tabs.query({url:'https://elrc.shanghaitech.edu.cn/learn/videoreview/*'});
      const infos = await Promise.all(tabs.map(tab =>
        chrome.tabs.sendMessage(tab.id,{type:'readCourse',token:null}).catch(() => null)));
      const seen = new Set((await courses('getAll')).map(c => courseKey(c.path)));
      box.replaceChildren();
      for (const info of infos) {
        if (!info?.name || !Array.isArray(info.slots) || !info.slots.includes(info.current)) continue;
        try { replay(info.path,info.current,'check'); } catch { continue; }
        const key = courseKey(info.path);
        if (seen.has(key)) continue;
        seen.add(key);
        addCandidate(info,previous.get(key));
      }
      if (!candidates.length) box.textContent = '未找到可添加的课程。已绑定的课程不会重复显示。';
      updateBulkAction();
    } catch (e) {
      box.replaceChildren();
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  $('add').onclick = () => {
    dialog.showModal();
    discover();
  };
  $('refresh').onclick = discover;
  $('bind').onclick = () => chooseFolder(candidates,true);
}

(() => {
  const auto = $('autoCheckUpdates');
  const check = $('checkVersion');
  const reload = $('reloadLocal');
  const notice = $('updateNotice');
  const installed = chrome.runtime.getManifest().version;

  function showVersion(state) {
    // On first paint the worker may still be updating a previous install's cached result.
    if (state?.current && state.current !== installed) state = null;
    const {version, localVersion, comparison, checkedAt, error} = state || {};
    const remote = comparison > 0 && version;
    const last = checkedAt ? '上次检查 ' + formatTime(checkedAt) : '';
    let title = '尚未检查更新';
    let detail = '检查 GitHub 上的最新版本。';
    if (error) {
      title = '检查更新失败';
      detail = checkedAt && version ? '上次成功检查 ' + formatTime(checkedAt) + ' · GitHub v' + version : '请检查网络连接后重试。';
    } else if (version) {
      title = localVersion || remote ? '有新版本可用' : comparison < 0 ? '当前版本高于 GitHub 版本' : '已是最新版本';
      detail = comparison < 0 || localVersion ? ['GitHub v' + version, last].filter(Boolean).join(' · ') : last;
    }
    $('versionStatus').textContent = title;
    $('versionDetail').textContent = detail;
    $('newVersion').hidden = !localVersion && !remote;
    reload.hidden = !localVersion;
    $('download').hidden = !!localVersion || !remote;
    if (localVersion) {
      $('upgradeTitle').textContent = '本机新版 v' + localVersion + ' 已就绪';
      $('upgradeHelp').textContent = '重新加载后生效。已打开的 ELRC 页面需要刷新。';
    } else if (remote) {
      $('upgradeTitle').textContent = 'GitHub 版本 v' + version;
      $('upgradeHelp').textContent = '下载并解压到原扩展目录，再重新加载扩展。';
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.versionCheck) showVersion(changes.versionCheck.newValue);
    if (changes.autoCheckUpdates) auto.checked = changes.autoCheckUpdates.newValue ?? true;
  });
  chrome.storage.local.get({autoCheckUpdates:true, versionCheck:null}).then(data => {
    auto.checked = data.autoCheckUpdates;
    auto.disabled = false;
    showVersion(data.versionCheck);
  }, () => {
    notice.textContent = '无法读取更新设置，请刷新页面重试。';
  });

  auto.onchange = async () => {
    const enabled = auto.checked;
    auto.disabled = true;
    notice.textContent = '';
    try {
      await chrome.storage.local.set({autoCheckUpdates:enabled});
    } catch {
      auto.checked = !enabled;
      notice.textContent = '无法保存更新设置，请重试。';
    } finally {
      auto.disabled = false;
    }
  };

  async function request(type, button) {
    const label = button === check ? check.querySelector('span') : reload;
    const previous = label.textContent;
    notice.textContent = '';
    check.disabled = reload.disabled = true;
    button.classList.add('busy');
    button.setAttribute('aria-busy', 'true');
    label.textContent = button === check ? '检查中…' : '加载中…';
    try {
      const result = await chrome.runtime.sendMessage({type});
      if (type === 'checkVersion' && result?.current) {
        showVersion(result);
      } else if (type === 'reloadLocal' && result?.ready === false) {
        notice.textContent = reload.hidden ? '本机未找到可加载的新版，请重新检查更新。' : '暂时无法重新加载，请等逐字稿同步结束后重试。';
      } else if (!result?.ready) {
        notice.textContent = '操作失败，请刷新页面后重试。';
      }
    } catch {
      notice.textContent = '无法连接扩展，请刷新页面后重试。';
    } finally {
      label.textContent = previous;
      button.classList.remove('busy');
      button.removeAttribute('aria-busy');
      check.disabled = reload.disabled = false;
    }
  }
  check.onclick = () => request('checkVersion', check);
  reload.onclick = () => request('reloadLocal', reload);
})();
