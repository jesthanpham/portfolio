// The sound level, shared by Control Center (the slider) and Music (the previews). Saved between visits.
const KEY = 'volume';
const DEFAULT = 0.7;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

export function getVolume(): number {
  try {
    const v = localStorage.getItem(KEY);
    if (v !== null && v !== '' && Number.isFinite(Number(v))) return clamp(Number(v));
  } catch { /* storage blocked */ }
  return DEFAULT;
}

/** Sets the level (0 to 1) and tells everyone listening for `volumechange` on document. */
export function setVolume(v: number) {
  const level = clamp(Number.isFinite(v) ? v : DEFAULT);
  try { localStorage.setItem(KEY, String(level)); } catch { /* lasts for this visit */ }
  document.dispatchEvent(new CustomEvent('volumechange', { detail: level }));
}
