// Only compare manifests. Chrome loads executable files from its own local extension directory.
(() => {
  const alarm = 'elrc-update-check';
  const url = 'https://raw.githubusercontent.com/JackyguoSH/elrc-wide-assistant/main/manifest.json';
  const current = chrome.runtime.getManifest();
  const local = chrome.storage.local;
  const interval = 6 * 60 * 60 * 1000;
  let pending, reloading = false;

  function compare(version) {
    const a = version.split('.').map(Number);
    const b = current.version.split('.').map(Number);
    for (let i = 0; i < 4; i++) {
      const diff = (a[i] || 0) - (b[i] || 0);
      if (diff) return Math.sign(diff);
    }
    return 0;
  }

  async function readVersion(source) {
    const response = await fetch(source, {
      credentials:'omit', referrerPolicy:'no-referrer', redirect:'error',
      cache:'no-store', signal:AbortSignal.timeout(10000)
    });
    if (!response.ok) throw Error('HTTP ' + response.status);
    const manifest = await response.json();
    const version = manifest?.version;
    if (manifest?.manifest_version !== 3 || (manifest.name !== current.name &&
        !(current.name === 'ShanghaiTech+' && manifest.name === 'ELRC 宽屏助手')) ||
        typeof version !== 'string' || !/^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){0,3}$/.test(version) ||
        version.split('.').some(n => Number(n) > 65535) || !/[1-9]/.test(version)) {
      throw Error('Invalid extension manifest');
    }
    return version;
  }

  async function check(remote) {
    const {versionCheck: previous} = await local.get({versionCheck:{}});
    const state = {...previous, current:current.version};
    if (remote) {
      state.attemptedAt = Date.now();
      try {
        state.version = await readVersion(url);
        state.checkedAt = Date.now();
        state.error = false;
      } catch {
        // Keep the last known good result while offline.
        state.error = true;
      }
    }
    const disk = await readVersion(chrome.runtime.getURL('manifest.json')).catch(() => null);
    state.localVersion = disk && compare(disk) > 0 ? disk : null;
    state.comparison = state.version ? compare(state.version) : null;
    state.available = Boolean(state.localVersion || state.comparison > 0);
    if (JSON.stringify(previous) !== JSON.stringify(state)) await local.set({versionCheck:state});
    if (state.available) await chrome.action.setBadgeBackgroundColor({color:'#B12E39'});
    await chrome.action.setBadgeText({text:state.available ? '↑' : ''});
    return state;
  }

  function refresh(remote) {
    if (pending) return remote && !pending.remote ? pending.then(() => refresh(true)) : pending;
    pending = check(remote).finally(() => { pending = null; });
    pending.remote = remote;
    return pending;
  }

  function reloadIfReady(state, respond) {
    const busy = (typeof running !== 'undefined' && Boolean(running)) ||
      (typeof exporting !== 'undefined' && exporting) || (typeof lookingUp !== 'undefined' && lookingUp);
    const ready = Boolean(state.localVersion && !busy && !reloading);
    if (ready) reloading = true;
    respond?.({ready});
    if (ready) chrome.runtime.reload();
  }

  async function automatic(start) {
    const {autoCheckUpdates,versionCheck} = await local.get({autoCheckUpdates:true,versionCheck:{}});
    if (!autoCheckUpdates) {
      await chrome.alarms.clear(alarm);
      if (start && versionCheck.current !== current.version) await refresh(false);
      return;
    }
    if (start) await chrome.alarms.create(alarm,{periodInMinutes:10});
    const age = Date.now() - (versionCheck.attemptedAt || 0);
    const state = await refresh(start || age >= interval || age < 0);
    if (state.localVersion && (await local.get({autoCheckUpdates:true})).autoCheckUpdates) reloadIfReady(state);
  }

  chrome.runtime.onInstalled.addListener(() => automatic(true));
  chrome.runtime.onStartup.addListener(() => automatic(true));
  chrome.alarms.onAlarm.addListener(a => {
    if (a.name === alarm) return automatic(false);
  });
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area === 'local' && changes.autoCheckUpdates) return automatic(true);
  });
  chrome.runtime.onMessage.addListener((msg,sender,respond) => {
    if (sender.id !== chrome.runtime.id ||
        !['popup.html','sync.html'].some(file => sender.url?.split('#')[0] === chrome.runtime.getURL(file))) return;
    if (msg?.type === 'checkVersion') {
      refresh(true).then(respond, () => respond({error:true}));
      return true;
    }
    if (msg?.type === 'reloadLocal') {
      refresh(false).then(state => reloadIfReady(state,respond), () => respond({ready:false}));
      return true;
    }
  });
})();
