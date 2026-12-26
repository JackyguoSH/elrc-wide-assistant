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

// Use the same published sections and source paragraphs as the native replay menu.
// Only accept menu positions, never caller-provided resource IDs or request URLs.
(() => {
  const running = new Map();
  const voiceType = 'model_sobey_smart_voice_';
  function menu() {
    return document.querySelector('.review_student .menu_drawer_body .left_menu_sufe')?.__vue__;
  }
  function overlaps(a, b) {
    const range = value => String(value).split(/[-,]/).map(Number);
    const x = range(a), y = range(b);
    return [...x, ...y].every(n => Number.isInteger(n) && n > 0) &&
      Math.min(...x) <= Math.max(...y) && Math.max(...x) >= Math.min(...y);
  }
  async function paragraphs(vm, week, section, signal) {
    if (!section || section.recordingDisposed || section.is_hidden || section.ifStart == 0 ||
        section.isPublic === 0 || section.ifHolidays == 1 || vm.isSectionPlayDisabled?.(section)) return '';
    const cameras = (section.videoInfoList || []).filter(v => v.videoId && v.scheduleId && v.ifPublic != 0);
    if (!cameras.length) return '';
    const relation = await API.reqNewVideoreviewSections({
      courseId:vm.course_info.courseNumber, courseNo:vm.course_info.serialNumber,
      week:week.week, weekDay:section.weekDay, section:section.section,
      scheduleIds:cameras.map(v => v.scheduleId), isGetCut:true,
    }, {signal});
    signal.throwIfAborted();
    if (!relation?.success || !Array.isArray(relation.data?.data)) throw Error();
    const seen = new Set();
    // Several camera angles normally carry the same audio. Use the first available track.
    for (const resource of relation.data.data) {
      const id = resource.contentId_;
      if (!id || seen.has(id) || resource.ifPublic == 0) continue;
      if (!cameras.some(v => [id, resource.source_contentId, resource.copyFrom_].includes(v.videoId))) continue;
      if (!overlaps(resource.section, section.section)) continue;
      seen.add(id);
      const response = await API.reqVoiceTextList({contentid:id, metadataType:voiceType}, {signal});
      signal.throwIfAborted();
      const rows = response?.data?.data?.find(v => v.type === voiceType)?.metadata;
      if (!Array.isArray(rows)) continue;
      const text = rows.map(row => typeof row.text === 'string' ? row.text.trim() : '').filter(Boolean).join('\n\n');
      if (text) return text;
    }
    return '';
  }
  document.addEventListener('elrc-batch-stop', e => running.get(e.detail)?.abort());
  document.addEventListener('elrc-batch-read', async e => {
    const {id, key} = e.detail || {};
    if (typeof id !== 'string' || running.has(id)) return;
    const controller = new AbortController();
    running.set(id, controller);
    const timer = setTimeout(() => controller.abort(), 15000);
    let text = '', failed = true;
    try {
      const vm = menu();
      if (!vm || running.size > 4) return;
      // The native menu can include pending entries without a numbered lesson.
      // Match its rendered key instead of assuming that array indices line up.
      const matches = [];
      for (const week of vm.week_list) {
        if (String(week.week) !== key.split('|')[0]) continue;
        for (const section of week.recordInfoDetailList || []) {
          const label = vm.sectionNameFormat(section, vm.is_cau).replace(/\s/g,'').match(/第(\d+(?:-\d+)?)节/)?.[1];
          if (!label) continue;
          const day = section.weekDay?.replace('周天','周日');
          if ([week.week, day, label.replace(/^(\d+)-\1$/, '$1')].join('|') === key) matches.push({week, section});
        }
      }
      if (matches.length !== 1) return;
      const [{week, section}] = matches;
      const page = location.href;
      const result = await paragraphs(vm, week, section, controller.signal);
      if (page !== location.href || vm !== menu() || controller.signal.aborted) return;
      text = result;
      failed = false;
    } catch { /* Report a missing lesson without exposing response details. */ }
    finally {
      running.delete(id);
      clearTimeout(timer);
      document.dispatchEvent(new CustomEvent('elrc-batch-result', {detail:{id, text, failed}}));
    }
  });
})();
