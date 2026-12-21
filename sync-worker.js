importScripts('sync-db.js');
const alarm = 'transcript-check';
const day = () => new Date(Date.now() + 8*3600000).toISOString().slice(0,10);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function checkEnabled(course) {
  if (!(await chrome.storage.local.get({enabled:true})).enabled ||
      (await courses('get', course.path))?.id !== course.id) throw Error('已停止');
}

// Only read fresh documents. Never navigate the student's own replay tab.
async function read(course, key, text) {
  const token = crypto.randomUUID();
  const url = replay(course.path, key, token);
  const tab = await chrome.tabs.create({url:'about:blank', active:false});
  let previous, stable = 0;
  try {
    await chrome.tabs.update(tab.id, {muted:true});
    await chrome.tabs.update(tab.id, {url});
    for (let i = 0; i < 30; i++) {
      await wait(1000);
      await checkEnabled(course);
      const state = await chrome.tabs.get(tab.id);
      if (state.active) throw Error('同步标签页已被打开，请稍后重试');
      const data = await chrome.tabs.sendMessage(tab.id, {type:'readCourse', token, text}).catch(() => null);
      if (!data || data.current !== key || data.path !== course.path || data.name !== course.name ||
          (text && !data.text.trim()) || state.status !== 'complete') {
        stable = 0;
        continue;
      }
      const signature = JSON.stringify(data);
      stable = previous === signature ? stable + 1 : 0;
      previous = signature;
      if (stable >= 2) return data;
    }
    if (!text) throw Error('未读到课次，请检查 ELRC 登录状态和网络');
    return null;
  } finally {
    const current = await chrome.tabs.get(tab.id).catch(() => null);
    if (current && !current.active && (current.url === url || current.pendingUrl === url ||
        current.url === 'about:blank')) await chrome.tabs.remove(tab.id).catch(() => {});
  }
}
async function exists(dir, name) {
  try { await dir.getFileHandle(name); return true; }
  catch (e) { if (e.name === 'NotFoundError') return false; throw e; }
}
async function save(dir, name, text) {
  if (!text.trim() || await exists(dir, name)) return false;
  const file = await dir.getFileHandle(name, {create:true});
  if ((await file.getFile()).size) return false;
  try {
    const writer = await file.createWritable();
    try { await writer.write(text + '\n'); await writer.close(); }
    catch (err) { await writer.abort().catch(() => {}); throw err; }
  } catch (err) {
    if (!(await file.getFile()).size) await dir.removeEntry(name);
    throw err;
  }
  return true;
}
async function report(course, message, done = false) {
  if ((await courses('get', course.path))?.id !== course.id) return;
  course.message = message;
  course.updated = Date.now();
  if (done) course.checked = day();
  await courses('put', course);
}
async function sync(course) {
  let count = 0, pending = 0;
  try {
    await checkEnabled(course);
    if (await course.dir.queryPermission({mode:'readwrite'}) !== 'granted') throw Error('请重新授权文件夹');
    await report(course, '正在检查课次…');
    const {slots, dates} = await read(course, course.current, false);
    if (slots.includes('') || new Set(slots).size !== slots.length ||
        course.slots.some((key,i) => slots[i] !== key)) throw Error('课次顺序变化，请核对编号后重新绑定');
    course.slots = slots;
    await report(course, '已读取 ' + slots.length + ' 节课');
    for (const [index,key] of slots.entries()) {
      if (dates?.[index] > day()) continue;
      let name = 'L' + (index+1) + '.md';
      if (course.format === 'date') {
        const date = dates[index];
        if (!date) { pending++; continue; }
        name = date + (dates.indexOf(date) === index ? '' : '_' + key.split('|')[2]) + '.md';
      }
      if (await exists(course.dir, name)) continue;
      await checkEnabled(course);
      await report(course, '正在读取 ' + name + '…');
      const data = await read(course, key, true);
      if (!data) { pending++; continue; }
      if (data.slots[index] !== key || (course.format === 'date' && data.dates[index] !== dates[index])) throw Error('课次编号不一致，已停止');
      await checkEnabled(course);
      if (await save(course.dir, name, data.text)) count++;
    }
    await report(course, '新增 ' + count + ' 篇' + (pending ? '，' + pending + ' 节未读到文本或日期，下次重试' : '，其余已存在'), true);
  } catch (e) { await report(course, '已保存 ' + count + ' 篇。' + e.message); }
}
let running, queued = false;
async function run(due) {
  if (running) {
    if (!due) queued = true;
    return running;
  }
  running = (async () => {
    if (!(await chrome.storage.local.get({enabled:true})).enabled) return;
    for (const course of await courses('getAll')) {
      if (!due || !course.checked || course.checked < due) await sync(course);
    }
  })().finally(() => { running = null; if (queued) { queued = false; run(); } });
  return running;
}
async function schedule() {
  const when = Date.parse(day() + 'T22:00:00+08:00');
  await chrome.alarms.create(alarm, {when:when > Date.now() ? when : when + 86400000});
  const due = Date.now() >= when ? day() : new Date(when - 86400000).toISOString().slice(0,10);
  await run(due);
}
chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener(a => { if (a.name === alarm) schedule(); });
chrome.storage.onChanged.addListener((changes,area) => {
  if (area === 'local' && changes.enabled?.newValue === true) schedule();
});
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (sender.url?.split('#')[0] !== chrome.runtime.getURL('sync.html')) return;
  if (msg?.type === 'syncStatus') {
    respond({running:Boolean(running)});
    return;
  }
  if (msg?.type !== 'syncNow') return;
  respond({started:!running});
  run();
});

importScripts('update.js');
