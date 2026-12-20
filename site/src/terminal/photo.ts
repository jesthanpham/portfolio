let audio: AudioContext | undefined;
/** The oldest photo comes down when there are more than this. */
const MAX_PHOTOS = 22;

/** Must be called while the visitor's key press still counts, or the browser keeps the sound off. */
function wakeAudio(): void {
  try {
    audio ??= new AudioContext();
    void audio.resume().catch(() => {});
  } catch {
    // No sound in this browser. The photo still shows.
  }
}

/** A short rising "whoop". */
function whoop(): void {
  if (audio?.state !== 'running') return;
  const t = audio.currentTime;
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.frequency.setValueAtTime(170, t);
  tone.frequency.exponentialRampToValueAtTime(880, t + 0.14);
  volume.gain.setValueAtTime(0.0001, t);
  volume.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
  volume.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
  tone.connect(volume).connect(audio.destination);
  tone.start(t);
  tone.stop(t + 0.21);
}

/**
 * Tapes a photo of Mocha to a random spot on the screen. It stays there, above everything and through scrolling,
 * until the page is reloaded. Clicks go through it, so the page underneath still works.
 */
export async function stickPhoto(src: string, random: () => number = Math.random): Promise<void> {
  wakeAudio();
  const img = new Image();
  img.src = src;
  img.alt = 'Mocha, a small fluffy white and tan dog';
  await img.decode();

  const photo = document.createElement('div');
  photo.className = 'mocha';
  // Fractions of the free space, so the photo stays on screen when the window changes size.
  photo.style.setProperty('--x', String(random()));
  photo.style.setProperty('--y', String(random()));
  photo.style.setProperty('--tilt', `${(random() * 24 - 12).toFixed(1)}deg`);
  photo.style.setProperty('--shape', String(img.naturalWidth / img.naturalHeight));
  photo.append(img);
  document.body.append(photo);
  const all = document.querySelectorAll('.mocha');
  if (all.length > MAX_PHOTOS) all[0].remove();
  whoop();
}
