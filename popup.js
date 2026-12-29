const defaults = { enabled: true, quickCourses: true, egateLogin: true, watermark: true, autoHideHeader: false, rememberPictureInPicture: true, menuOpenMode: 'hover' };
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
