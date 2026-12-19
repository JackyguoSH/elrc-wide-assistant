const defaults = { enabled: true, watermark: true, autoHideHeader: false, rememberPictureInPicture: true, menuOpenMode: 'hover' };
const preferences = document.getElementById('preferences');
chrome.storage.local.get(defaults, settings => {
  for (const [key, initial] of Object.entries(defaults)) {
    const control = document.getElementById(key);
    if (typeof initial === 'boolean') control.checked = Boolean(settings[key]);
    else control.value = settings[key];
  }
  preferences.disabled = settings.enabled === false;
});
for (const [key, initial] of Object.entries(defaults)) {
  document.getElementById(key).addEventListener('change', ({target}) => {
    if (key === 'enabled') preferences.disabled = !target.checked;
    chrome.storage.local.set({[key]: typeof initial === 'boolean' ? target.checked : target.value});
  });
}
document.getElementById('sync').onclick = () => chrome.runtime.openOptionsPage();
