(() => {
  'use strict';

  const portal = 'https://egate-new.shanghaitech.edu.cn';
  const login = 'https://ids.shanghaitech.edu.cn/authserver/login?service=' +
    encodeURIComponent(portal + '/login');
  const home = url => url.origin === portal && !url.search &&
    /^\/(orange|green)\/index\.html$/.test(url.pathname) && /^(#\/?)?$/.test(url.hash);

  // Pass only a short-lived, single-use navigation intent between the two origins.
  if (typeof document === 'undefined') {
    const key = id => 'egate:' + id;
    async function allow(action, sender) {
      const id = key(sender.tab.id);
      const {enabled, egateLogin} = await chrome.storage.local.get({enabled:true, egateLogin:true});
      if (!enabled || !egateLogin) return false;
      const state = (await chrome.storage.session.get(id))[id];
      const now = Date.now();
      if (action === 'start' && home(new URL(sender.url))) {
        if (state && now - state.time < 90000) return false;
        await chrome.storage.session.set({[id]: {time:now, pending:true}});
        return true;
      }
      if (action !== 'consume' || sender.url !== login || !state?.pending || now - state.time > 30000) return false;
      await chrome.storage.session.set({[id]: {time:state.time, pending:false}});
      return true;
    }
    chrome.runtime.onMessage.addListener((msg, sender, reply) => {
      if (msg?.type !== 'egateLogin' || sender.id !== chrome.runtime.id ||
          sender.frameId !== 0 || !sender.tab || !sender.url) return;
      allow(msg.action, sender).then(reply, () => reply(false));
      return true;
    });
    chrome.tabs.onRemoved.addListener(id => chrome.storage.session.remove(key(id)));
    return;
  }

  if (window !== window.top) return;
  const ask = action => chrome.runtime.sendMessage({type:'egateLogin', action});
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
  const label = el => el.textContent.replace(/\s/g, '');
  const pauseKey = 'elrc:egate-logout';
  let stopped = false;
  const stop = () => { stopped = true; };
  for (const event of ['pointerdown', 'keydown', 'pagehide', 'submit']) {
    window.addEventListener(event, stop, {capture:true, once:true});
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.enabled || changes.egateLogin)) stop();
  });

  // Wait for the guest header or browser autofill to settle, never retry a submission.
  async function waitForStable(find) {
    const end = Date.now() + 15000;
    let last;
    while (!stopped && Date.now() < end) {
      const target = find();
      if (target && target === last) return target;
      last = target;
      await new Promise(resolve => setTimeout(resolve, 350));
    }
  }

  function guestHeader() {
    if (!home(location)) return;
    const nodes = document.querySelectorAll('button,a,[role="button"],span,div,li,[class*="login" i]');
    for (const node of nodes) {
      if (node.childElementCount > 2 || !/^(登录|Login)$/i.test(label(node)) || !visible(node)) continue;
      const rect = node.getBoundingClientRect();
      if (rect.top >= 0 && rect.top < 120 && rect.left > innerWidth / 2) return node;
    }
  }

  function submitButton() {
    if (location.href !== login) return;
    const fields = [...document.querySelectorAll('input[type="password"]')].filter(visible);
    if (fields.length !== 1) return;
    const password = fields[0];
    const form = password.form;
    if (!form || form.method !== 'post' || !safeAction(form.action)) return;
    const username = form.querySelector('#username, [name="username"], [autocomplete="username"]');
    if (!username || !visible(username)) return;
    const challenges = document.querySelectorAll(
      '[role="alert"], .auth_error, #showErrorTip, .error-msg, .captcha, [id*="captcha" i], [class*="slidercaptcha" i], input[autocomplete="one-time-code"]'
    );
    if ([...challenges].some(el => visible(el) && (el.matches('input,img,canvas') || label(el)))) {
      stop();
      return;
    }
    if ([...form.querySelectorAll('input')].some(el => el !== username && el !== password &&
        visible(el) && !['checkbox','radio','button','submit'].includes(el.type))) return;
    // Never copy the fields into extension storage, messages or logs.
    if (!username.value || !password.value || !password.matches(':autofill')) return;
    const buttons = [...form.querySelectorAll('button, input[type="submit"], [role="button"], #login_submit')]
      .filter(el => visible(el) && !el.disabled && /^(登录|Login)$/i.test(el.tagName === 'INPUT' ? el.value.replace(/\s/g,'') : label(el)));
    if (buttons.length === 1 && (!buttons[0].hasAttribute('formaction') || safeAction(buttons[0].formAction))) return buttons[0];
  }

  function safeAction(action) {
    const url = new URL(action);
    return url.origin === location.origin && url.pathname === location.pathname &&
      (!url.search || url.search === location.search);
  }

  async function run() {
    if (location.origin === portal) {
      window.addEventListener('click', event => {
        if (event.isTrusted && event.composedPath().some(el => el instanceof Element &&
            /^(退出|退出登录|安全退出|注销|注销登录|Logout|Signout)$/i.test(label(el)))) {
          stop();
          sessionStorage.setItem(pauseKey, String(Date.now() + 120000));
        }
      }, true);
      if (!home(location) || Number(sessionStorage.getItem(pauseKey)) > Date.now()) return;
      const {enabled, egateLogin} = await chrome.storage.local.get({enabled:true, egateLogin:true});
      if (!enabled || !egateLogin) return;
      if (!await waitForStable(guestHeader) || !await ask('start')) return;
      if (!stopped && guestHeader()) location.replace(login);
    } else if (location.href === login && await ask('consume')) {
      const button = await waitForStable(submitButton);
      if (button && !stopped && button === submitButton()) button.click();
    }
  }
  run().catch(stop);
})();
