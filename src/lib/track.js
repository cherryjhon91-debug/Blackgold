// Google Analytics, Google Ads and Meta Pixel on the customer site. Nothing loads until the IDs are
// entered in Admin → Settings → API keys.
let started = '';
const add = (src) => { const s = document.createElement('script'); s.async = true; s.src = src; document.head.appendChild(s); };

export function startTracking(t) {
  const key = JSON.stringify(t || {}); if (!t || started === key) return; started = key;
  const ids = [t.ga4_id, t.google_ads_id].filter(Boolean);
  if (ids.length && !window.gtag) {
    window.dataLayer = window.dataLayer || []; window.gtag = function gtag() { window.dataLayer.push(arguments); };
    window.gtag('js', new Date()); ids.forEach((id) => window.gtag('config', id));
    add('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(ids[0]));
  }
  if (t.meta_pixel_id && !window.fbq) {
    const f = (window.fbq = function fbq() { f.callMethod ? f.callMethod.apply(f, arguments) : f.queue.push(arguments); });
    f.push = f; f.loaded = true; f.version = '2.0'; f.queue = [];
    add('https://connect.facebook.net/en_US/fbevents.js'); window.fbq('init', t.meta_pixel_id); window.fbq('track', 'PageView');
  }
  window.__bgTrack = t;
}
export const trackPage = (path) => { window.gtag?.('event', 'page_view', { page_path: path }); };
// A customer finished a booking: counted as a conversion for the ads.
export function trackBooking(value, id) {
  const t = window.__bgTrack || {};
  window.gtag?.('event', 'purchase', { value, currency: 'INR', transaction_id: String(id || '') });
  if (t.google_ads_id && t.google_ads_label) window.gtag?.('event', 'conversion', { send_to: `${t.google_ads_id}/${t.google_ads_label}`, value, currency: 'INR', transaction_id: String(id || '') });
  window.fbq?.('track', 'Purchase', { value, currency: 'INR' });
}

// A visitor who arrives from one of our paid ads carries ?bgc=<campaign number>. It is remembered for 30 days
// so the booking they make is counted for that campaign in Admin → Marketing.
try { const id = new URLSearchParams(location.search).get('bgc'); if (/^d+$/.test(id || '')) localStorage.setItem('bg_campaign', JSON.stringify({ id: Number(id), at: Date.now() })); } catch { /* private mode */ }
export function adCampaign() { try { const c = JSON.parse(localStorage.getItem('bg_campaign') || 'null'); return c && Date.now() - c.at < 30 * 86400000 ? c.id : undefined; } catch { return undefined; } }
