(() => {
  const prototype = HTMLMediaElement.prototype;
  const currentTime = Object.getOwnPropertyDescriptor(prototype, 'currentTime');
  if (!currentTime?.configurable || !currentTime.set) return;

  function extensionControlsTime(video) {
    return video instanceof HTMLVideoElement &&
      video.ownerDocument.documentElement?.classList.contains('elrc-wide') &&
      video.matches('.player_group .player_item video') &&
      video.closest('.multi_view_player_container')?.dataset.elrcTimeline === location.href;
  }

  // While the extension controls playback, the site's sync clock must not seek the recordings.
  Object.defineProperty(prototype, 'currentTime', {
    ...currentTime,
    set(value) {
      if (!extensionControlsTime(this)) currentTime.set.call(this, value);
    },
  });

  const fastSeek = Object.getOwnPropertyDescriptor(prototype, 'fastSeek');
  if (fastSeek?.configurable && typeof fastSeek.value === 'function') {
    Object.defineProperty(prototype, 'fastSeek', {
      ...fastSeek,
      value(time) {
        if (!extensionControlsTime(this)) fastSeek.value.call(this, time);
      },
    });
  }

  // The extension normally seeks from its isolated world, with a native setter fallback.
  document.addEventListener('elrc-set-recording-time', event => {
    if (extensionControlsTime(event.target) && Number.isFinite(event.detail)) {
      currentTime.set.call(event.target, event.detail);
    }
  }, true);

})();
