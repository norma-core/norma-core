export async function copyToClipboard(text: string, container: HTMLElement = document.body): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;

  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '0';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  textarea.style.fontSize = '16px';

  textarea.readOnly = true;

  // A modal makes fields outside the dialog inert. Some browsers still
  // return true from execCommand even when no selected text was copied.
  const previous = document.activeElement;
  let handled = false;
  textarea.addEventListener('copy', event => {
    if (!event.clipboardData) return;
    event.clipboardData.setData('text/plain', text);
    event.preventDefault();
    handled = true;
  }, { once: true });
  container.appendChild(textarea);
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    if (document.activeElement !== textarea || !document.execCommand('copy') || !handled) {
      throw new Error('Copy command failed');
    }
  } finally {
    textarea.remove();
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
  }
}
