/**
 * Copies text to the clipboard. `navigator.clipboard` only exists in secure contexts (HTTPS or localhost);
 * on a LAN address over plain HTTP (Local Tournament Server, UAT) it falls back to a hidden textarea.
 * Returns false when the browser refuses both (the value stays selectable on screen).
 */
export async function copyText(value: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      /* fall through to the legacy path */
    }
  }
  const area = document.createElement('textarea');
  area.value = value;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  area.style.pointerEvents = 'none';
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(area);
  }
}
