importScripts('sync-db.js');
const alarm = 'transcript-check';
const day = () => new Date(Date.now() + 8*3600000).toISOString().slice(0,10);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function checkEnabled(course) {
  if (!(await chrome.storage.local.get({enabled:true})).enabled ||
      (await courses('get', course.path))?.id !== course.id) throw Error('已停止');
}

// Only read fresh documents. Never navigate the student's own replay tab.
async function read(course, key, text, check = checkEnabled, useDirectory) {
  await check(course);
  const token = crypto.randomUUID();
  const url = replay(course.path, key, token);
  const tab = await chrome.tabs.create({url:'about:blank', active:false});
  let previous, stable = 0;
  try {
    await chrome.tabs.update(tab.id, {muted:true});
    await chrome.tabs.update(tab.id, {url});
    for (let i = 0; i < 30; i++) {
      await wait(1000);
      await check(course);
      const state = await chrome.tabs.get(tab.id);
      if (state.active) throw Error('同步标签页已被打开，请稍后重试');
      const data = await chrome.tabs.sendMessage(tab.id, {type:'readCourse', token, text}).catch(() => null);
      if (!data || data.current !== key || data.path !== course.path || !data.name ||
          (course.name && data.name !== course.name) ||
          (text && !data.text.trim()) || state.status !== 'complete') {
        stable = 0;
        continue;
      }
      const signature = JSON.stringify(data);
      stable = previous === signature ? stable + 1 : 0;
      previous = signature;
      if (stable >= 2) return useDirectory ? await useDirectory(data, tab.id, token) : data;
    }
    if (!text) throw Error('未读到课次，请检查 ELRC 登录状态和网络');
    return null;
  } finally {
    const current = await chrome.tabs.get(tab.id).catch(() => null);
    if (current && !current.active && (current.url === url || current.pendingUrl === url ||
        current.url === 'about:blank')) await chrome.tabs.remove(tab.id).catch(() => {});
  }
}
function lessonFile(format, index, dates, key) {
  if (format !== 'date') return 'L' + (index + 1) + '.md';
  const date = dates?.[index];
  return date ? date + (dates.indexOf(date) === index ? '' : '_' + key.split('|')[2]) + '.md' : '';
}

// One-off exports never access directory handles or write to the sync database.
const validSlot = key => typeof key === 'string' && /^\d{1,3}\|周[一二三四五六日]\|\d{1,2}(?:-\d{1,2})?$/.test(key);
let exporting = false, lookingUp = false;
async function checkExport() {
  if (!(await chrome.storage.local.get({enabled:true})).enabled) throw Error('ShanghaiTech+ 已暂停');
}
async function collect(course, check, send, port, tabId) {
  await check();
  const run = async (directory, tab, token) => {
    if (!directory || directory.name !== course.name || directory.path !== course.path ||
        directory.current !== course.current) throw Error('请刷新回放页后重新打包');
    const cancel = () => chrome.tabs.sendMessage(tab, {type:'abortBatch', token}).catch(() => {});
    port.onDisconnect.addListener(cancel);
    try {
      await collectDirectory(course, check, send, directory, tab, token);
    } finally {
      port.onDisconnect.removeListener(cancel);
    }
  };
  if (tabId != null) {
    const directory = await chrome.tabs.sendMessage(tabId, {type:'readCourse', token:null, text:false});
    return run(directory, tabId, null);
  }
  return read(course, course.current, false, check, run);
}
async function collectDirectory(course, check, send, {slots, dates}, tab, token) {
  if (!slots.includes(course.current) || !slots.every(validSlot) || new Set(slots).size !== slots.length) {
    throw Error('课次目录不完整或有重复，暂时无法打包');
  }
  const today = day();
  const lessons = slots.map((key, index) => ({key, index})).filter(({index}) => !(dates?.[index] > today));
  // Bound concurrent API requests. Flush in catalog order even if a later lesson finishes first.
  const missing = [], ready = new Map(), active = new Set();
  let next = 0, completed = 0, flush = 0, errors = 0, failure;
  const guard = async () => {
    if (failure) throw failure;
    await check();
  };
  function progress() {
    send({type:'progress', step:completed, total:lessons.length, active:[...active]});
  }
  async function worker() {
    try {
      while (next < lessons.length) {
        await guard();
        if (next >= lessons.length) break;
        const pos = next++;
        const {key, index} = lessons[pos];
        active.add(index + 1);
        progress();
        const data = await chrome.tabs.sendMessage(tab, {
          type:'batchLesson', token, key, index, date:dates?.[index], path:course.path, name:course.name,
        });
        await guard();
        if (data?.changed) {
          throw Error('课次目录已变化，请刷新后重试');
        }
        if (!data || data.failed) errors++;
        const name = lessonFile(course.format, index, dates, key) || 'L' + (index + 1) + '.md';
        ready.set(pos, !data?.failed && data?.text?.trim() ? {type:'file', name, text:data.text} : null);
        active.delete(index + 1);
        completed++;
        while (ready.has(flush)) {
          const file = ready.get(flush);
          if (file) send(file);
          else missing.push(lessons[flush].index + 1);
          ready.delete(flush++);
        }
        progress();
      }
    } catch (error) { failure ??= error; }
  }
  await Promise.all(Array.from({length:4}, worker));
  if (failure) throw failure;
  if (errors && errors === lessons.length) throw Error('无法批量读取逐字稿，请检查登录状态并刷新回放页后重试');
  send({type:'done', missing});
}
chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'transcript-export') return;
  const sender = port.sender;
  let closed = false, started = false;
  port.onDisconnect.addListener(() => { closed = true; });
  const send = message => { if (!closed) port.postMessage(message); };
  const check = async () => {
    if (closed) throw Error('已取消');
    await checkExport();
  };
  port.onMessage.addListener(async request => {
    if (started) return;
    started = true;
    try {
      const {path, current, name, format} = request;
      const url = new URL(sender.url);
      const settings = url.href.split('#')[0] === chrome.runtime.getURL('sync.html');
      const sameCourse = url.origin === 'https://elrc.shanghaitech.edu.cn' &&
        url.pathname === path && !url.searchParams.has('elrcTranscriptSync');
      if (sender.id !== chrome.runtime.id || (!settings && !sameCourse) ||
          !validSlot(current) || typeof name !== 'string' || !name.trim()) throw Error('课程信息无效');
      replay(path, current, 'check');
      if (exporting) throw Error('已有课程正在打包，请稍后再试');
      exporting = true;
      try { await collect({path, current, name, format}, check, send, port, sameCourse ? sender.tab?.id : null); }
      finally { exporting = false; }
    } catch (e) { send({type:'error', message:e.message}); }
  });
});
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
      const name = lessonFile(course.format, index, dates, key);
      if (!name) { pending++; continue; }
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
  if (msg?.type === 'lookupCourse' && sender.id === chrome.runtime.id) {
    if (lookingUp || !validSlot(msg.current)) {
      respond({error:lookingUp ? '正在识别另一门课程，请稍后再试' : '回放链接中缺少有效课次'});
      return;
    }
    lookingUp = true;
    read({path:msg.path}, msg.current, false, checkExport)
      .then(info => respond({info}), e => respond({error:e.message}))
      .finally(() => { lookingUp = false; });
    return true;
  }
  if (msg?.type !== 'syncNow') return;
  respond({started:!running});
  run();
});

importScripts('update.js');
importScripts('egate.js');
