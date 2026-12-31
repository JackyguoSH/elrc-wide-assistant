const defaults = { enabled: true, quickCourses: true, watermark: true, autoHideHeader: false, rememberPictureInPicture: true, menuOpenMode: 'hover' };
const settings = document.getElementById('settings');
const preferences = document.getElementById('preferences');

chrome.storage.local.get(defaults, values => {
  for (const [key, initial] of Object.entries(defaults)) {
    const control = settings.elements.namedItem(key);
    if (typeof initial === 'boolean') control.checked = Boolean(values[key]);
    else control.value = values[key] === 'click' ? 'click' : 'hover';
  }
  preferences.disabled = values.enabled === false;
  settings.elements.namedItem('enabled').disabled = false;
});

settings.addEventListener('change', ({target}) => {
  const key = target.name || target.id;
  if ((key === 'egateLogin' || key === 'elrcLogin') && target.checked && accountClear.hidden) {
    target.checked = false;
    openAccount(key);
    return;
  }
  if (key === 'enabled') preferences.disabled = !target.checked;
  chrome.storage.local.set({[key]: target.type === 'checkbox' ? target.checked : target.value});
});

document.getElementById('courses').onclick = () => {
  if (!preferences.disabled) chrome.tabs.create({ url: 'https://elrc.shanghaitech.edu.cn/learn/?elrcEntry=courses' });
};
document.getElementById('sync').onclick = () => chrome.runtime.openOptionsPage();
document.getElementById('about').onclick = () => chrome.tabs.create({url:chrome.runtime.getURL('sync.html#about')});

const currentVersion = chrome.runtime.getManifest().version;
function showVersion(check) {
  const label = document.getElementById('version');
  const available = check?.current === currentVersion && check.available;
  label.classList.toggle('new', Boolean(available));
  label.textContent = available ? '↑ 新版本 ' + (check.localVersion || check.version) : 'v' + currentVersion;
}
showVersion();
chrome.storage.local.get('versionCheck', data => showVersion(data.versionCheck));
chrome.storage.onChanged.addListener((changes,area) => {
  if (area === 'local' && changes.versionCheck) showVersion(changes.versionCheck.newValue);
});

// This form is outside #settings. Never persist its fields in local or sync storage.
const account = document.getElementById('account');
const accountOpen = document.getElementById('accountOpen');
const accountClear = document.getElementById('accountClear');
const accountStatus = document.getElementById('accountStatus');
const egateLogin = document.getElementById('egateLogin');
const elrcLogin = document.getElementById('elrcLogin');
const elrcAccountOpen = document.getElementById('elrcAccountOpen');
let service = 'egateLogin';
const main = document.querySelector('main');

async function showAccountState() {
  const saved = await egateVault.id();
  const flags = await chrome.storage.local.get({egateLogin:true, elrcLogin:true});
  egateLogin.checked = Boolean(saved && flags.egateLogin);
  elrcLogin.checked = Boolean(saved && flags.elrcLogin);
  accountClear.hidden = !saved;
  elrcAccountOpen.textContent = accountOpen.textContent = saved ? '管理账号' : '设置账号';
  accountStatus.textContent = saved
    ? 'Egate 和 ELRC 共用此账号。重新保存将同时更换两个模块的账号。'
    : 'Egate 和 ELRC 共用学校统一认证账号。可分别开关自动登录。';
}

function accountError() {
  accountStatus.textContent = '操作未完成，请重新打开扩展后再试。';
}

function backToSettings() {
  account.reset();
  account.hidden = true;
  main.hidden = false;
  (service === 'elrcLogin' ? elrcAccountOpen : accountOpen).focus();
}

showAccountState().catch(accountError);
accountOpen.onclick = () => openAccount('egateLogin');
elrcAccountOpen.onclick = () => openAccount('elrcLogin');
function openAccount(key) {
  service = key;
  document.getElementById('accountSave').textContent = '保存并登录 ' + (key === 'elrcLogin' ? 'ELRC' : 'Egate');
  main.hidden = true;
  account.hidden = false;
  showAccountState().catch(accountError);
  document.getElementById('campusId').focus();
}
document.getElementById('accountBack').onclick = backToSettings;
accountClear.onclick = async () => {
  account.reset();
  try {
    await chrome.storage.local.set({egateLogin:false, elrcLogin:false});
    await egateVault.clear();
    await showAccountState();
  } catch { accountError(); }
};
account.onsubmit = async event => {
  event.preventDefault();
  const save = document.getElementById('accountSave');
  if (save.disabled || preferences.disabled) return;
  const username = document.getElementById('campusId').value.trim();
  const password = document.getElementById('campusPassword').value;
  if (!username || !password) return;
  save.disabled = true;
  try {
    await egateVault.save(username, password);
    account.reset();
    await chrome.storage.local.set({[service]:true});
    await showAccountState();
    if (service === 'elrcLogin') document.getElementById('courses').click();
    else await chrome.tabs.create({url:'https://egate-new.shanghaitech.edu.cn/orange/index.html#/'});
    backToSettings();
  } catch { accountError(); }
  finally { save.disabled = false; }
};
