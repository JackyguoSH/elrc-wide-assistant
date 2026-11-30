(() => {
  const prototype = HTMLMediaElement.prototype;
  const volume = Object.getOwnPropertyDescriptor(prototype, 'volume');
  if (!volume?.configurable || !volume.set) return;

  // Apply the chosen level before the site's writes can emit a competing volumechange.
  Object.defineProperty(prototype, 'volume', {
    ...volume,
    set(value) {
      if (this instanceof HTMLVideoElement &&
          this.ownerDocument.documentElement?.classList.contains('elrc-wide') &&
          this.matches('.player_group .player_item video')) {
        const player = this.closest('.multi_view_player_container[data-elrc-volume]');
        if (player) {
          const level = Number(player.dataset.elrcVolume);
          if (Number.isFinite(level) && level >= 0 && level <= 1) {
            volume.set.call(this, level);
            return;
          }
        }
      }
      volume.set.call(this, value);
    },
  });
})();
