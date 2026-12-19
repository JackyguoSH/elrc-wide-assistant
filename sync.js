const $ = id => document.getElementById(id);
function showError(e) { if (e.name !== 'AbortError') $('notice').textContent = e.message; }
async function runNow() {
  if (!(await chrome.storage.local.get({enabled:true})).enabled) throw Error('请先启用宽屏助手');
  const result = await chrome.runtime.sendMessage({type:'syncNow'});
  $('notice').textContent = result.started ? '' : '同步正在进行，已排队。';
}
$('run').onclick = () => runNow().catch(showError);
let signature;
async function render() {
  const records = await courses('getAll');
  const next = JSON.stringify(records);
  if (next === signature) return;
  signature = next;
  $('list').replaceChildren();
  $('run').disabled = !records.length;
  if (!records.length) $('list').textContent = '暂无课程';
  for (const record of records) {
    const row = $('record').content.cloneNode(true);
    row.querySelector('strong').textContent = record.name + (record.format === 'date' ? ' · 按日期' : ' · 按课次') + ' → ' + record.dir.name;
    row.querySelector('p').textContent = record.updated ?
      new Date(record.updated).toLocaleString() + ' · ' + record.message : '等待首次同步';
    row.querySelector('.remove').onclick = async () => {
      await courses('delete', record.path);
      await discover();
      await render();
    };
    row.querySelector('.grant').onclick = async () => {
      try {
        if (await record.dir.requestPermission({mode:'readwrite'}) === 'granted') await runNow();
        else throw Error('未获授权，请从回放页重新选择目录');
      } catch (e) { showError(e); }
    };
    $('list').append(row);
  }
}
async function bind(info,dir,format) {
  for (const record of await courses('getAll')) {
    if (record.path !== info.path && await dir.isSameEntry(record.dir)) throw Error('该文件夹已绑定其他课程');
  }
  const {path,name,current,slots} = info;
  await courses('put', {path,name,current,slots,dir,format,id:crypto.randomUUID()});
}
async function discover() {

  const saved = await courses('getAll');
  const tabs = await chrome.tabs.query({url:'https://elrc.shanghaitech.edu.cn/learn/videoreview/*'});
  const infos = await Promise.all(tabs.map(tab =>
    chrome.tabs.sendMessage(tab.id, {type:'readCourse',token:null}).catch(() => null)));
  const unique = new Map();
  for (const info of infos) {
    if (!info || saved.some(c => c.path === info.path)) continue;
    replay(info.path,info.current,'check');
    unique.set(info.path,info);
  }
  const box = $('available');
  box.replaceChildren();
  const items = [];
  for (const info of unique.values()) {
    const row = document.createElement('div');
    row.className = 'candidate';
    const title = document.createElement('strong');
    title.textContent = info.name + ' · ' + info.slots.length + ' 节';
    title.title = info.path;
    const format = document.createElement('select');
    format.setAttribute('aria-label','文件命名');
    format.add(new Option('L1.md','index'));
    format.add(new Option('年-月-日.md','date'));
    const button = document.createElement('button');
    button.textContent = '单独选目录';
    button.onclick = async () => {
      try {
        const dir = await window.showDirectoryPicker({mode:'readwrite'});
        await bind(info,dir,format.value);
        await render();
        await discover();
        await runNow();
      } catch(e) { showError(e); }
    };
    row.append(title,format,button);
    box.append(row);
    items.push({info,format});
  }
  if (!items.length) box.textContent = '没有找到未绑定的课程。如有遗漏，请刷新回放页，等待目录加载完成。';
  $('bind').hidden = !items.length;
  $('bind').textContent = '将以上 ' + items.length + ' 门课保存到公共目录下的独立文件夹';
  $('bind').onclick = async () => {
    try {
      const root = await window.showDirectoryPicker({mode:'readwrite'});
      for (const {info,format} of items) {
        const folder = info.name.replace(/[\\/:*?"<>|]/g,'_').slice(0,60) + '_' + info.path.split('/').filter(Boolean).pop();
        await bind(info,await root.getDirectoryHandle(folder,{create:true}),format.value);
      }
      await runNow();
    } catch(e) { showError(e); }
    await render();
    await discover().catch(showError);
  };
}
$('refresh').onclick = () => discover().catch(showError);
render().then(discover).catch(showError);
setInterval(() => render().catch(showError),1500);
