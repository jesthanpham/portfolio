/** Opens a photo of Mocha over the page. A click anywhere or Esc closes it, and focus goes back where it was. */
export async function showPhoto(src: string): Promise<void> {
  const img = new Image();
  img.src = src;
  img.alt = 'Mocha, a small fluffy white and tan dog';
  await img.decode();

  document.querySelector('dialog.photo')?.remove();
  const box = document.createElement('dialog');
  box.className = 'photo';
  box.setAttribute('aria-label', 'Photo of Mocha');
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Close';
  box.append(img, close);
  box.addEventListener('click', () => box.close());
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
}
