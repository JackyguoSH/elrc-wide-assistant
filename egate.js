(() => {
  'use strict';

  const portal = 'https://egate-new.shanghaitech.edu.cn';
  const ids = 'https://ids.shanghaitech.edu.cn/authserver/login';
  const prefix = ids + '?service=';
  const login = prefix + encodeURIComponent(portal + '/login');
  const elrc = 'https://elrc.shanghaitech.edu.cn/unifiedlogin/v1/cas/login';
  const elrcLogin = url => url === prefix + elrc || url === prefix + encodeURIComponent(elrc);
  const loginPage = url => url === login || elrcLogin(url);
  const home = url => url.origin === portal && !url.search &&
    /^\/(orange|green|red|blue)\/index\.html$/.test(url.pathname) && /^(#\/?)?$/.test(url.hash);

  // Egate requires a pending portal redirect. ELRC also links directly to IDS.
  if (typeof document === 'undefined') {
    importScripts('egate-account.js');
    const key = id => 'egate:' + id;
    const elrcKey = id => 'elrc-login:' + id;
    const busy = new Set();
    async function elrcAccount(tabId) {
      const id = elrcKey(tabId);
      if (busy.has(id)) return false;
      busy.add(id);
      try {
        const last = (await chrome.storage.session.get(id))[id];
        if (last && Date.now() - last < 90000) return false;
        const accountId = await egateVault.id();
        if (!accountId) return false;
        const account = await egateVault.read(accountId);
        const settings = await chrome.storage.local.get({enabled:true, elrcLogin:true});
        if (!settings.enabled || !settings.elrcLogin || !account) return false;
        await chrome.storage.session.set({[id]:Date.now()});
        return account;
      } finally {
        busy.delete(id);
      }
    }
    async function allow(action, sender) {
      if (action === 'consume' && elrcLogin(sender.url)) return elrcAccount(sender.tab.id);
      const id = key(sender.tab.id);
      const {enabled, egateLogin} = await chrome.storage.local.get({enabled:true, egateLogin:true});
      if (!enabled || !egateLogin) return false;
      const state = (await chrome.storage.session.get(id))[id];
      const now = Date.now();
      if (action === 'start' && home(new URL(sender.url))) {
        if (state && now - state.time < 90000) return false;
        const accountId = await egateVault.id();
        if (!accountId) return false;
        await chrome.storage.session.set({[id]: {time:now, pending:true, accountId}});
        return true;
      }
      if (action !== 'consume' || sender.url !== login || !state?.pending || now - state.time > 30000) return false;
      await chrome.storage.session.set({[id]: {time:state.time, pending:false}});
      const account = await egateVault.read(state.accountId);
      const settings = await chrome.storage.local.get({enabled:true, egateLogin:true});
      return settings.enabled && settings.egateLogin && account;
    }
    chrome.runtime.onMessage.addListener((msg, sender, reply) => {
      if (msg?.type !== 'egateLogin' || sender.id !== chrome.runtime.id ||
          sender.frameId !== 0 || !sender.tab || !sender.url) return;
      allow(msg.action, sender).then(reply, () => reply(false));
      return true;
    });
    chrome.tabs.onRemoved.addListener(id => {
      chrome.storage.session.remove(key(id));
      chrome.storage.session.remove(elrcKey(id));
    });
    return;
  }

  if (window !== window.top) return;
  const ask = action => chrome.runtime.sendMessage({type:'egateLogin', action});
  const visible = el => el.getClientRects().length && el.ownerDocument.defaultView.getComputedStyle(el).visibility === 'visible';
  const label = el => el.textContent.replace(/\s/g, '');
  const pauseKey = 'elrc:egate-logout';
  let stopped = false;
  const stop = () => { stopped = true; };
  function watch(doc) {
    for (const event of ['pointerdown', 'keydown', 'paste', 'drop', 'compositionstart', 'submit']) {
      doc.addEventListener(event, stop, {capture:true, once:true});
    }
    if (location.origin !== portal) return;
    doc.addEventListener('click', event => {
      if (event.isTrusted && event.composedPath().some(el => el.nodeType === 1 &&
          /^(退出|退出登录|安全退出|注销|注销登录|Logout|Signout)$/i.test(label(el)))) {
        stop();
        sessionStorage.setItem(pauseKey, String(Date.now() + 120000));
      }
    }, true);
  }
  watch(document);
  window.addEventListener('pagehide', stop, {once:true});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.enabled || (elrcLogin(location.href) ? changes.elrcLogin : changes.egateLogin))) stop();
  });

  // Wait for the guest header or IDS form to settle, never retry a submission.
  async function waitForStable(find) {
    if (document.readyState === 'loading') {
      await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, {once:true}));
    }
    const end = Date.now() + 15000;
    let last;
    while (!stopped && Date.now() < end) {
      const target = find();
      if (target && target === last) return target;
      last = target;
      await new Promise(resolve => setTimeout(resolve, 350));
    }
  }

  const watched = new WeakSet();
  function template() {
    const frame = document.querySelector('iframe#template-container');
    const doc = frame?.contentDocument;
    if (!doc || doc.location.origin !== portal || doc.location.pathname !== '/CUS_TEMPLATE_OFFICIAL/pc/index.html') return;
    if (!watched.has(doc)) {
      watched.add(doc);
      watch(doc);
    }
    return doc;
  }

  function guestHeader() {
    if (!home(location)) return;
    const frame = document.querySelector('iframe#template-container');
    if (frame) {
      const button = template()?.querySelector('.login__wrap .login__btn');
      if (button && visible(frame) && visible(button) && /^(登录|Login)$/i.test(label(button))) return button;
      return;
    }
    const nodes = document.querySelectorAll('button,a,[role="button"],span,div,li,[class*="login" i]');
    for (const node of nodes) {
      if (node.childElementCount > 2 || !/^(登录|Login)$/i.test(label(node)) || !visible(node)) continue;
      const rect = node.getBoundingClientRect();
      if (rect.top >= 0 && rect.top < 120 && rect.left > innerWidth / 2) return node;
    }
  }

  function passwordForm() {
    if (!loginPage(location.href)) return;
    // The SMS and password tabs reuse both #username and #login_submit.
    const form = document.querySelector('form#pwdFromId');
    if (!form || form.method !== 'post' || !safeAction(form.action)) return;
    const username = form.querySelector('input#username[name="username"]');
    const password = form.querySelector('input#password[type="password"]');
    if ([username, password].some(el => !el || el.form !== form || !visible(el) ||
        el.disabled || el.readOnly)) return;
    if ([...document.querySelectorAll('input[type="password"]')].filter(visible).length !== 1) return;
    const challenges = document.querySelectorAll(
      '[role="alert"], .auth_error, #showErrorTip, .error-msg, .captcha, [id*="captcha" i], [class*="slidercaptcha" i], input[autocomplete="one-time-code"]'
    );
    if ([...challenges].some(el => visible(el) && (el.matches('input,img,canvas') || label(el)))) {
      stop();
      return;
    }
    if ([...form.querySelectorAll('input')].some(el => el !== username && el !== password &&
        visible(el) && !['checkbox','radio','button','submit'].includes(el.type))) return;
    const buttons = [...form.querySelectorAll('#login_submit')].filter(visible);
    if (buttons.length !== 1) return;
    const button = buttons[0];
    if (button.disabled || button.getAttribute('aria-disabled') === 'true' ||
        !/^(登录|Login)$/i.test(label(button))) return;
    if (button.hasAttribute('formaction') && !safeAction(button.formAction)) return;
    if (button.hasAttribute('formmethod') && button.formMethod !== 'post') return;
    return {username, password, button};
  }

  function safeAction(action) {
    return action === ids || action === location.href ||
      (elrcLogin(location.href) && elrcLogin(action));
  }

  async function run() {
    if (location.origin === portal) {
      document.addEventListener('load', e => {
        if (e.target.id === 'template-container') template();
      }, true);
      template();
      if (!home(location) || Number(sessionStorage.getItem(pauseKey)) > Date.now()) return;
      const {enabled, egateLogin} = await chrome.storage.local.get({enabled:true, egateLogin:true});
      if (!enabled || !egateLogin) return;
      const guest = await waitForStable(guestHeader);
      if (!guest || stopped || !await ask('start')) return;
      if (!stopped && guest === guestHeader()) location.replace(login);
    } else if (loginPage(location.href)) {
      const button = await waitForStable(() => passwordForm()?.button);
      if (!button || stopped) return;
      // Only request the configured account once the intended form is ready.
      const account = await ask('consume');
      if (stopped || !account?.username || !account.password) return;
      const fields = passwordForm();
      if (fields?.button !== button) return;
      for (const id of ['username', 'password']) {
        const input = fields[id];
        input.value = account[id];
        for (const type of ['input', 'change']) input.dispatchEvent(new Event(type, {bubbles:true}));
        const current = passwordForm();
        if (stopped || current?.button !== button || current.username !== fields.username ||
            current.password !== fields.password) return;
      }
      // Never submit values replaced by another extension or the page.
      if (fields.username.value === account.username && fields.password.value === account.password) {
        button.click();
      }
    }
  }
  run().catch(stop);
})();
