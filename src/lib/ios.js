// iPhone and iPad. A newer iPad says it is a Mac, but a Mac has no touch screen.
export const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const ON_HOME_SCREEN = navigator.standalone === true;

// iPhones before iOS 15.4 do not have .at()
if (!Array.prototype.at) Object.defineProperty(Array.prototype, 'at', { configurable: true, writable: true, value(n) { const i = Math.trunc(n) || 0; return this[i < 0 ? this.length + i : i]; } });

// An iPhone gives a site the camera and the location only over https. Move there, but only after the secure address has answered.
export function goSecure() {
  if (!IOS || location.protocol !== 'http:' || window.Capacitor || /^(localhost|127\.)/.test(location.hostname)) return;
  const probe = new Image(); const secure = 'https://' + location.hostname;
  probe.onload = () => location.replace(secure + location.pathname + location.search + location.hash);
  probe.src = secure + '/icons/favicon.png?' + Date.now();
}

// Safari blocks a new window that is opened after waiting for the server. The link then opens in the same window. (The Android app opens it outside by itself.)
export const openLink = (url) => { const w = window.open(url, '_blank'); if (!w && !window.Capacitor) location.href = url; };
