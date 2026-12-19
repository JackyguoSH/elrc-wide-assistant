(() => {
  const responses = new Map();
  let enabled = false;
  document.addEventListener('elrc-enable-subtitles', () => { enabled = true; }, {once: true});

  function subtitleLanguage(input) {
    if (!enabled) return;
    let url;
    try {
      url = new URL(input instanceof Request ? input.url : input, location.href);
    } catch {
      return;
    }
    if (url.origin !== location.origin || url.pathname.replace(/\/$/, '') !== '/rman/v1/search/webvtt') return;
    const language = (url.searchParams.get('lang') || url.searchParams.get('language') || '').trim();
    if (/^source$/i.test(language)) return 'source';
    if (/^(en(?:[-_][a-z0-9]+)*|eng|english)$/i.test(language)) return 'english';
  }

  function publish(page, language, body) {
    if (page !== location.href || typeof body !== 'string' || !body.trim()) return;
    const detail = JSON.stringify({page, language, body});
    responses.set(language, {page, detail});
    document.dispatchEvent(new CustomEvent('elrc-subtitle-response', {detail}));
  }

  function publishXHR(xhr, page, language) {
    if (xhr.status < 200 || xhr.status >= 300) return;
    if (!xhr.responseType || xhr.responseType === 'text') {
      publish(page, language, xhr.responseText);
    } else if (xhr.responseType === 'json') {
      publish(page, language, JSON.stringify(xhr.response));
    } else if (xhr.responseType === 'blob') {
      xhr.response?.text().then(text => publish(page, language, text)).catch(() => {});
    } else if (xhr.responseType === 'arraybuffer' && xhr.response) {
      publish(page, language, new TextDecoder().decode(xhr.response));
    }
  }

  const requests = new WeakMap();
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (...args) {
    const result = open.apply(this, args);
    const language = subtitleLanguage(args[1]);
    if (language) requests.set(this, {page: location.href, language});
    else requests.delete(this);
    return result;
  };
  XMLHttpRequest.prototype.send = function (...args) {
    const request = requests.get(this);
    if (request) {
      this.addEventListener('load', () => {
        publishXHR(this, request.page, request.language);
      }, {once: true});
    }
    return send.apply(this, args);
  };

  const fetch = window.fetch;
  window.fetch = function (...args) {
    const request = fetch.apply(this, args);
    const language = subtitleLanguage(args[0]);
    if (language) {
      const page = location.href;
      request.then(response => {
        if (response.ok) return response.clone().text().then(text => publish(page, language, text));
      }).catch(() => {});
    }
    return request;
  };

  document.addEventListener('elrc-request-subtitle-responses', () => {
    for (const response of responses.values()) {
      if (response.page === location.href) {
        document.dispatchEvent(new CustomEvent('elrc-subtitle-response', {detail: response.detail}));
      }
    }
  });
})();
