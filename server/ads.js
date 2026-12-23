// Paid ads run from the admin: a campaign filled in under Marketing is created on Meta (Facebook / Instagram)
// or Google Ads through their APIs, can be paused / resumed from here, and its spend, impressions and clicks
// are pulled back every few hours. Nothing is sent anywhere until the account keys are saved in
// Settings → API keys and somebody presses "Launch" on a campaign.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { all, get, run, insert, update, now, localDate, setting, setSetting, db, UPLOADS } from './db.js';
import { bad, staff } from './auth.js';

export const ADS_KEYS = ['meta_ads_token', 'meta_ad_account_id', 'meta_page_id', 'meta_ig_user_id', 'meta_api_version',
  'google_ads_client_id', 'google_ads_client_secret', 'google_ads_refresh_token', 'google_ads_customer_id', 'google_ads_login_customer_id', 'google_ads_developer_token', 'google_ads_api_version'];
export const ADS_SECRETS = ['meta_ads_token', 'google_ads_client_secret', 'google_ads_refresh_token', 'google_ads_developer_token'];
export const ADS_SHAPE = {
  meta_ad_account_id: [/^\d{6,}$/, 'The Meta ad account ID is only the number (without "act_")'], meta_page_id: [/^\d{6,}$/, 'The Facebook Page ID is a number'], meta_ig_user_id: [/^\d{6,}$/, 'The Instagram account ID is a number'],
  meta_api_version: [/^v\d+\.\d+$/, 'The Meta API version looks like v27.0'], google_ads_api_version: [/^v\d+$/, 'The Google Ads API version looks like v26'],
  google_ads_customer_id: [/^\d{10}$/, 'The Google Ads customer ID is the 10-digit number at the top of Google Ads, without dashes'], google_ads_login_customer_id: [/^\d{10}$/, 'The manager account ID is a 10-digit number, without dashes'],
};

{ const have = all('PRAGMA table_info(campaigns)').map((c) => c.name);
  for (const [c, t] of [['auto', 'INTEGER DEFAULT 0'], ['spec', 'TEXT'], ['ext', 'TEXT'], ['ext_status', 'TEXT'], ['ext_error', 'TEXT'], ['synced_at', 'TEXT'], ['impressions', 'INTEGER DEFAULT 0'], ['clicks', 'INTEGER DEFAULT 0'], ['daily_budget', 'INTEGER']])
    if (!have.includes(c)) db.exec(`ALTER TABLE campaigns ADD COLUMN ${c} ${t}`); }

const h = (fn) => async (req, res, next) => { try { const r = await fn(req, res); if (!res.headersSent) res.json(r ?? { ok: true }); } catch (e) { next(e); } };
const int = (v) => Math.round(Number(v) || 0);
const lines = (v) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((x) => String(x).trim()).filter(Boolean);
const metaVer = () => setting('meta_api_version') || 'v27.0';
const gVer = () => setting('google_ads_api_version') || 'v26';
export const adsConnected = () => ({
  meta: !!(setting('meta_ads_token') && setting('meta_ad_account_id') && setting('meta_page_id')),
  google: !!(setting('google_ads_client_id') && setting('google_ads_client_secret') && setting('google_ads_refresh_token') && setting('google_ads_customer_id')),
});

/* ───────── Meta (Facebook + Instagram) ───────── */
async function meta(pathname, { method = 'GET', params = {} } = {}) {
  const url = new URL(`https://graph.facebook.com/${metaVer()}/${pathname}`);
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...params, access_token: setting('meta_ads_token') })) {
    if (v === undefined || v === null || v === '') continue;
    (method === 'GET' ? url.searchParams : body).set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  let res; try { res = await fetch(url, method === 'GET' ? { signal: AbortSignal.timeout(30000) } : { method, body, signal: AbortSignal.timeout(60000) }); } catch { bad('Could not reach Meta. Check the internet connection of the server and try again.', 502); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) { const e = j.error || {}; bad(`Meta: ${e.error_user_msg || e.message || 'request failed'}${e.error_user_title ? ` (${e.error_user_title})` : ''}`, 400); }
  return j;
}
const act = () => 'act_' + setting('meta_ad_account_id');
const META_CTA = ['WHATSAPP_MESSAGE', 'BOOK_NOW', 'LEARN_MORE', 'CONTACT_US', 'GET_QUOTE', 'CALL_NOW'];

async function launchMeta(c, s, live) {
  if (!adsConnected().meta) bad('Add the Meta access token, ad account ID and Page ID in Settings → API keys first.');
  const toWa = s.destination === 'whatsapp';
  if (!lines(s.primary_text).length) bad('Write the ad text (primary text).');
  if (!s.headline) bad('Write a headline for the ad.');
  if (!s.image_file_id) bad('Add a photo for the ad.');
  if (!s.cities?.length) bad('Pick at least one city to show the ad in.');
  if (int(c.daily_budget) < 100) bad('Meta needs a daily budget of at least about ₹100.');
  if (!toWa && !/^https:\/\//.test(s.final_url || '')) bad('The website link of the ad must start with https://');
  const f = get('SELECT * FROM files WHERE id=?', s.image_file_id); if (!f || !/^image\/(jpeg|png)/.test(f.mime)) bad('The ad photo must be a JPG or PNG image.');
  const status = live ? 'ACTIVE' : 'PAUSED'; const ext = {};
  try {
    const img = await meta(`${act()}/adimages`, { method: 'POST', params: { bytes: fs.readFileSync(path.join(UPLOADS, f.path)).toString('base64') } });
    const image_hash = Object.values(img.images || {})[0]?.hash; if (!image_hash) bad('Meta did not accept the photo.');
    ext.campaign_id = (await meta(`${act()}/campaigns`, { method: 'POST', params: { name: c.name, objective: toWa ? 'OUTCOME_ENGAGEMENT' : 'OUTCOME_TRAFFIC', status, special_ad_categories: [], is_adset_budget_sharing_enabled: false } })).id;
    const platforms = (s.placements?.length ? s.placements : ['facebook', 'instagram']).filter((p) => ['facebook', 'instagram'].includes(p));
    const targeting = {
      geo_locations: { cities: s.cities.map((x) => ({ key: String(x.key), radius: Math.min(80, Math.max(17, int(x.radius) || 25)), distance_unit: 'kilometer' })), location_types: ['home', 'recent'] },
      age_min: Math.max(18, int(s.age_min) || 21), age_max: Math.min(65, int(s.age_max) || 55),
      ...(s.gender === 'male' ? { genders: [1] } : s.gender === 'female' ? { genders: [2] } : {}),
      ...(s.interests?.length ? { flexible_spec: [{ interests: s.interests.map((x) => ({ id: String(x.id), name: x.name })) }] } : {}),
      publisher_platforms: platforms, targeting_automation: { advantage_audience: s.advantage_audience ? 1 : 0 },
    };
    ext.adset_id = (await meta(`${act()}/adsets`, { method: 'POST', params: {
      name: c.name + ' · ad set', campaign_id: ext.campaign_id, daily_budget: int(c.daily_budget) * 100, billing_event: 'IMPRESSIONS', optimization_goal: toWa ? 'CONVERSATIONS' : 'LINK_CLICKS', bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      destination_type: toWa ? 'WHATSAPP' : 'WEBSITE', ...(toWa ? { promoted_object: { page_id: setting('meta_page_id') } } : {}), targeting, status,
      start_time: c.start_date && c.start_date > localDate() ? `${c.start_date}T00:00:00+0530` : undefined, end_time: c.end_date ? `${c.end_date}T23:59:59+0530` : undefined } })).id;
    const cta = toWa ? { type: 'WHATSAPP_MESSAGE', value: { app_destination: 'WHATSAPP' } } : { type: META_CTA.includes(s.cta) && s.cta !== 'WHATSAPP_MESSAGE' ? s.cta : 'BOOK_NOW', value: { link: tagged(s.final_url, c) } };
    ext.creative_id = (await meta(`${act()}/adcreatives`, { method: 'POST', params: { name: c.name + ' · creative', object_story_spec: { page_id: setting('meta_page_id'), ...(setting('meta_ig_user_id') && platforms.includes('instagram') ? { instagram_user_id: setting('meta_ig_user_id') } : {}),
      link_data: { name: s.headline, message: lines(s.primary_text).join('\n'), description: s.description || undefined, image_hash, link: toWa ? 'https://api.whatsapp.com/send' : tagged(s.final_url, c), call_to_action: cta } } } })).id;
    ext.ad_id = (await meta(`${act()}/ads`, { method: 'POST', params: { name: c.name + ' · ad', adset_id: ext.adset_id, creative: { creative_id: ext.creative_id }, status } })).id;
  } catch (e) {
    if (ext.campaign_id) await meta(ext.campaign_id, { method: 'DELETE' }).catch(() => {}); // do not leave half a campaign behind
    throw e;
  }
  return { ext, ad_ref: ext.ad_id };
}
async function insightsMeta(c, ext) {
  const since = c.start_date && c.start_date < localDate() ? c.start_date : localDate();
  const r = await meta(`${ext.campaign_id}/insights`, { params: { fields: 'spend,impressions,clicks', time_increment: 1, time_range: { since, until: localDate() }, limit: 500 } });
  const st = await meta(ext.campaign_id, { params: { fields: 'effective_status' } });
  return { days: (r.data || []).map((d) => ({ date: d.date_start, spend: Number(d.spend) || 0, impressions: int(d.impressions), clicks: int(d.clicks) })), ext_status: st.effective_status };
}

/* ───────── Google Ads (Search) ───────── */
let gToken = null;
async function googleToken() {
  if (gToken && gToken.until > Date.now()) return gToken.value;
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', client_id: setting('google_ads_client_id'), client_secret: setting('google_ads_client_secret'), refresh_token: setting('google_ads_refresh_token') }), signal: AbortSignal.timeout(30000) }).catch(() => bad('Could not reach Google.', 502));
  const j = await res.json().catch(() => ({}));
  if (!j.access_token) bad(`Google sign-in failed: ${j.error_description || j.error || 'connect the Google account again in Settings → API keys'}`);
  gToken = { value: j.access_token, until: Date.now() + (int(j.expires_in) - 120) * 1000 };
  return gToken.value;
}
async function google(pathname, body, method = 'POST') {
  const headers = { Authorization: 'Bearer ' + (await googleToken()), 'Content-Type': 'application/json' };
  if (setting('google_ads_developer_token')) headers['developer-token'] = setting('google_ads_developer_token');
  if (setting('google_ads_login_customer_id') && !pathname.startsWith('customers:')) headers['login-customer-id'] = setting('google_ads_login_customer_id');
  let res; try { res = await fetch(`https://googleads.googleapis.com/${gVer()}/${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60000) }); } catch { bad('Could not reach Google Ads.', 502); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = Array.isArray(j) ? j[0]?.error : j.error; const detail = e?.details?.flatMap((d) => d.errors || []).map((x) => x.message).filter(Boolean);
    bad(`Google Ads: ${detail?.length ? [...new Set(detail)].slice(0, 3).join(' · ') : e?.message || 'request failed'}`, 400);
  }
  return j;
}
const cid = () => setting('google_ads_customer_id');
const micros = (rupees) => String(Math.round(Number(rupees) * 100) * 10000);
// "phrase", [exact] or plain text (uses the match type chosen for the campaign)
function keyword(text, fallback = 'PHRASE') {
  const t = text.trim(); let matchType = fallback; let k = t;
  if (/^\[.*\]$/.test(t)) { matchType = 'EXACT'; k = t.slice(1, -1); } else if (/^".*"$/.test(t)) { matchType = 'PHRASE'; k = t.slice(1, -1); }
  return { text: k.replace(/[^\p{L}\p{N}\s&'.+-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80), matchType };
}
function checkGoogle(c, s) {
  const heads = lines(s.headlines); const descs = lines(s.descriptions); const kws = lines(s.keywords);
  if (!/^https:\/\//.test(s.final_url || '')) bad('The website link of the ad must start with https://');
  if (kws.length < 1) bad('Add at least one keyword.');
  if (heads.length < 3 || heads.length > 15) bad('Google needs 3 to 15 headlines.');
  if (descs.length < 2 || descs.length > 4) bad('Google needs 2 to 4 descriptions.');
  const long = heads.find((x) => x.length > 30); if (long) bad(`Headline is longer than 30 characters: "${long}"`);
  const longD = descs.find((x) => x.length > 90); if (longD) bad(`Description is longer than 90 characters: "${longD.slice(0, 40)}…"`);
  if (new Set(heads.map((x) => x.toLowerCase())).size !== heads.length) bad('Two headlines are the same. Each one must be different.');
  if ((s.path1 || '').length > 15 || (s.path2 || '').length > 15) bad('Each display path can be at most 15 characters.');
  if (s.path2 && !s.path1) bad('Fill display path 1 before path 2.');
  if (!s.geo?.length) bad('Pick at least one location to show the ad in.');
  if (int(c.daily_budget) < 50) bad('Set a daily budget of at least ₹50.');
  if (s.bidding === 'manual' && !(Number(s.max_cpc) > 0)) bad('Enter the maximum price per click for manual bidding.');
  return { heads, descs, kws };
}
async function launchGoogle(c, s, live) {
  if (!adsConnected().google) bad('Connect the Google Ads account in Settings → API keys first.');
  const { heads, descs, kws } = checkGoogle(c, s);
  const C = `customers/${cid()}`; const status = live ? 'ENABLED' : 'PAUSED'; const stamp = ` #${c.id}-${Date.now().toString(36)}`;
  const bidding = s.bidding === 'manual' ? { manualCpc: {} } : s.bidding === 'conversions' ? { maximizeConversions: {} } : { targetSpend: Number(s.max_cpc) > 0 ? { cpcBidCeilingMicros: micros(s.max_cpc) } : {} };
  const ops = [
    { campaignBudgetOperation: { create: { resourceName: `${C}/campaignBudgets/-1`, name: c.name + ' budget' + stamp, deliveryMethod: 'STANDARD', amountMicros: micros(c.daily_budget), explicitlyShared: false } } },
    { campaignOperation: { create: { resourceName: `${C}/campaigns/-2`, name: c.name + stamp, status, advertisingChannelType: 'SEARCH', campaignBudget: `${C}/campaignBudgets/-1`, ...bidding, containsEuPoliticalAdvertising: 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
      networkSettings: { targetGoogleSearch: true, targetSearchNetwork: !!s.search_partners, targetContentNetwork: false, targetPartnerSearchNetwork: false }, geoTargetTypeSetting: { positiveGeoTargetType: 'PRESENCE', negativeGeoTargetType: 'PRESENCE' },
      ...(c.start_date && c.start_date > localDate() ? { startDateTime: `${c.start_date} 00:00:00` } : {}), ...(c.end_date ? { endDateTime: `${c.end_date} 23:59:59` } : {}) } } },
    ...s.geo.map((g) => ({ campaignCriterionOperation: { create: { campaign: `${C}/campaigns/-2`, location: { geoTargetConstant: `geoTargetConstants/${g.id}` } } } })),
    ...lines(s.negative_keywords).map((k) => ({ campaignCriterionOperation: { create: { campaign: `${C}/campaigns/-2`, negative: true, keyword: keyword(k, 'BROAD') } } })),
    { adGroupOperation: { create: { resourceName: `${C}/adGroups/-3`, campaign: `${C}/campaigns/-2`, name: c.name + ' · ad group', status: 'ENABLED', type: 'SEARCH_STANDARD', ...(s.bidding === 'manual' ? { cpcBidMicros: micros(s.max_cpc) } : {}) } } },
    ...kws.map((k) => ({ adGroupCriterionOperation: { create: { adGroup: `${C}/adGroups/-3`, status: 'ENABLED', keyword: keyword(k, s.match_type || 'PHRASE') } } })),
    { adGroupAdOperation: { create: { adGroup: `${C}/adGroups/-3`, status: 'ENABLED', ad: { finalUrls: [tagged(s.final_url, c)], responsiveSearchAd: { headlines: heads.map((text) => ({ text })), descriptions: descs.map((text) => ({ text })), ...(s.path1 ? { path1: s.path1 } : {}), ...(s.path2 ? { path2: s.path2 } : {}) } } } } },
  ];
  const r = await google(`${C}/googleAds:mutate`, { mutateOperations: ops });
  const name = r.mutateOperationResponses?.map((x) => x.campaignResult?.resourceName).find(Boolean); if (!name) bad('Google Ads did not return the new campaign.');
  return { ext: { campaign_id: name.split('/').pop() }, ad_ref: null };
}
async function insightsGoogle(c, ext) {
  const since = c.start_date && c.start_date < localDate() ? c.start_date : localDate();
  const q = `SELECT segments.date, campaign.status, metrics.cost_micros, metrics.impressions, metrics.clicks FROM campaign WHERE campaign.id = ${int(ext.campaign_id)} AND segments.date BETWEEN '${since}' AND '${localDate()}'`;
  const r = await google(`customers/${cid()}/googleAds:search`, { query: q });
  const st = await google(`customers/${cid()}/googleAds:search`, { query: `SELECT campaign.status, campaign.primary_status FROM campaign WHERE campaign.id = ${int(ext.campaign_id)}` });
  return { days: (r.results || []).map((x) => ({ date: x.segments.date, spend: Number(x.metrics.costMicros || 0) / 1e6, impressions: int(x.metrics.impressions), clicks: int(x.metrics.clicks) })), ext_status: st.results?.[0]?.campaign?.primaryStatus || st.results?.[0]?.campaign?.status };
}

/* ───────── shared ───────── */
// Every ad link carries the campaign number, so a booking made after the click is counted for this campaign.
function tagged(url, c) { const u = new URL(url); u.searchParams.set('bgc', c.id); u.searchParams.set('utm_source', c.platform); u.searchParams.set('utm_medium', 'paid'); u.searchParams.set('utm_campaign', c.name.slice(0, 60)); return u.toString(); }
const spec = (c) => { try { return JSON.parse(c.spec || '{}'); } catch { return {}; } };
const extOf = (c) => { try { return JSON.parse(c.ext || '{}'); } catch { return {}; } };
const isMeta = (c) => ['facebook', 'instagram', 'meta'].includes(c.platform);

async function setRemoteStatus(c, on) {
  const ext = extOf(c); if (!ext.campaign_id) bad('This campaign has not been launched yet.');
  if (isMeta(c)) await meta(ext.campaign_id, { method: 'POST', params: { status: on ? 'ACTIVE' : 'PAUSED' } });
  else await google(`customers/${cid()}/campaigns:mutate`, { operations: [{ update: { resourceName: `customers/${cid()}/campaigns/${ext.campaign_id}`, status: on ? 'ENABLED' : 'PAUSED' }, updateMask: 'status' }] });
}
// Pulls the numbers of one campaign. Spend is kept as one "ads" expense per day, so it also shows in profit & loss.
async function syncOne(c) {
  const ext = extOf(c); if (!ext.campaign_id) return;
  const r = isMeta(c) ? await insightsMeta(c, ext) : await insightsGoogle(c, ext);
  let spend = 0; let impressions = 0; let clicks = 0;
  for (const d of r.days) {
    impressions += d.impressions; clicks += d.clicks; spend += d.spend; const amount = Math.round(d.spend);
    const e = get(`SELECT id FROM expenses WHERE ref_type='ad_sync' AND ref_id=? AND date=?`, c.id, d.date);
    if (e) run('UPDATE expenses SET amount=? WHERE id=?', amount, e.id);
    else if (amount > 0) insert('expenses', { date: d.date, category: 'ads', campaign_id: c.id, amount, vendor: isMeta(c) ? 'Meta Ads' : 'Google Ads', mode: 'card', note: 'Ad spend (from the ad account)', ref_type: 'ad_sync', ref_id: c.id });
  }
  const patch = { impressions, clicks, ext_status: r.ext_status || c.ext_status, synced_at: now(), ext_error: null };
  // Stop on our side too once the total budget is used up.
  if (c.status === 'running' && c.budget > 0 && spend >= c.budget) { await setRemoteStatus(c, false); patch.status = 'ended'; patch.ext_error = `Stopped automatically: the total budget of ₹${c.budget} is used.`; }
  else if (c.status === 'running' && c.end_date && c.end_date < localDate()) patch.status = 'ended';
  update('campaigns', c.id, patch);
}
export async function syncAds() {
  const rows = all(`SELECT * FROM campaigns WHERE auto=1 AND ext IS NOT NULL AND (status IN('running','paused') OR synced_at IS NULL OR synced_at>=?)`, new Date(Date.now() - 3 * 86400000).toISOString());
  let ok = 0; const errors = [];
  for (const c of rows) { try { await syncOne(c); ok++; } catch (e) { errors.push(`${c.name}: ${e.message}`); update('campaigns', c.id, { ext_error: e.message, synced_at: now() }); } }
  return { synced: ok, errors };
}

// Checks the saved keys against the real account.
export async function testAds(platform) {
  if (platform === 'meta') {
    if (!adsConnected().meta) bad('Save the access token, ad account ID and Page ID first.');
    const a = await meta(act(), { params: { fields: 'name,currency,account_status,amount_spent' } }); const p = await meta(setting('meta_page_id'), { params: { fields: 'name' } });
    if (a.account_status !== 1) bad(`Meta ad account "${a.name}" is not active (status ${a.account_status}). Check billing in Meta Ads Manager.`);
    return { message: `Connected: ad account "${a.name}" (${a.currency}) · Page "${p.name}"` };
  }
  if (!adsConnected().google) bad('Save the client ID and secret, connect the Google account and enter the customer ID first.');
  const r = await google(`customers/${cid()}/googleAds:search`, { query: 'SELECT customer.descriptive_name, customer.currency_code, customer.status FROM customer LIMIT 1' });
  const cu = r.results?.[0]?.customer || {}; return { message: `Connected: Google Ads account "${cu.descriptiveName || cid()}" (${cu.currencyCode || '?'}, ${cu.status || '?'})` };
}

const oauthStates = new Map();
export function mountAds(app, { publicFleet, locationRows, companyInfo }) {
  const edit = staff('marketing.edit'); const view = staff('marketing.view');
  app.get('/api/ads/status', view, h(() => ({ ...adsConnected(), google_signed_in: !!setting('google_ads_refresh_token'), site_url: setting('site_url') })));
  app.post('/api/ads/test/:platform', staff('settings.view'), h((req) => testAds(req.params.platform)));

  // "Connect Google account": the owner signs in once and Google gives us a long-lived token.
  app.post('/api/ads/google/connect', staff('settings.edit'), h((req) => {
    if (!setting('google_ads_client_id') || !setting('google_ads_client_secret')) bad('Save the OAuth client ID and client secret first.');
    const origin = String(req.body.origin || '').replace(/\/+$/, ''); if (!/^https?:\/\//.test(origin)) bad('Open the admin in a browser to connect Google.');
    const state = crypto.randomBytes(18).toString('hex'); const redirect_uri = origin + '/api/ads/google/callback'; oauthStates.set(state, { redirect_uri, until: Date.now() + 600000 });
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    for (const [k, v] of Object.entries({ client_id: setting('google_ads_client_id'), redirect_uri, response_type: 'code', scope: 'https://www.googleapis.com/auth/adwords', access_type: 'offline', prompt: 'consent', state })) u.searchParams.set(k, v);
    return { url: u.toString(), redirect_uri };
  }));
  app.get('/api/ads/google/callback', async (req, res) => {
    const page = (msg) => res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:16px system-ui;background:#0b0b0d;color:#eee;display:grid;place-items:center;height:100vh;margin:0;text-align:center;padding:24px"><div><h2 style="color:#d9b23a">Black Gold</h2><p>${msg}</p><p><a style="color:#d9b23a" href="/admin/settings?tab=keys">Back to API keys</a></p></div></body>`);
    const st = oauthStates.get(String(req.query.state || '')); oauthStates.delete(String(req.query.state || ''));
    if (!st || st.until < Date.now() || !req.query.code) return page('This sign-in link has expired. Go back and press "Connect Google account" again.');
    try {
      const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code: String(req.query.code), client_id: setting('google_ads_client_id'), client_secret: setting('google_ads_client_secret'), redirect_uri: st.redirect_uri }) });
      const j = await r.json();
      if (!j.refresh_token) return page('Google did not give a token. Remove this app under myaccount.google.com → Security → Third-party access and connect again.');
      setSetting('google_ads_refresh_token', j.refresh_token); gToken = null;
      return page('Google account connected. You can close this page.');
    } catch { return page('Could not reach Google. Try again.'); }
  });
  // Pickers for the campaign form.
  app.get('/api/ads/search', view, h(async (req) => {
    const q = String(req.query.q || '').trim(); if (q.length < 2) return [];
    if (req.query.type === 'interest') { if (!adsConnected().meta) bad('Connect Meta first to search interests.'); return (await meta('search', { params: { type: 'adinterest', q, limit: 12 } })).data.map((x) => ({ id: x.id, name: x.name, hint: x.audience_size_upper_bound ? `${Math.round(x.audience_size_upper_bound / 1e5) / 10}M people` : (x.path || []).slice(0, 2).join(' › ') })); }
    if (req.query.type === 'city') { if (!adsConnected().meta) bad('Connect Meta first to search cities.'); return (await meta('search', { params: { type: 'adgeolocation', location_types: ['city'], country_code: 'IN', q, limit: 10 } })).data.map((x) => ({ key: x.key, name: x.name, hint: [x.region, x.country_name || x.country_code].filter(Boolean).join(', ') })); }
    if (req.query.type === 'geo') { if (!adsConnected().google) bad('Connect Google Ads first to search locations.'); const r = await google('geoTargetConstants:suggest', { locale: 'en', countryCode: 'IN', locationNames: { names: [q] } });
      return (r.geoTargetConstantSuggestions || []).filter((x) => x.geoTargetConstant?.status !== 'REMOVAL_PLANNED').slice(0, 10).map((x) => ({ id: x.geoTargetConstant.id || x.geoTargetConstant.resourceName.split('/').pop(), name: x.geoTargetConstant.name, hint: `${x.geoTargetConstant.targetType || ''} · ${(x.geoTargetConstant.canonicalName || '').split(',').slice(1).join(',').trim()}` })); }
    return [];
  }));
  // Ready-made keywords and ad lines from the real fleet, prices and branches.
  app.get('/api/ads/suggest', view, h(() => {
    const info = companyInfo(); const fleet = publicFleet(); const places = locationRows().map((l) => l.city || l.name).filter(Boolean);
    const cities = [...new Set(['Hyderabad', ...places])]; const areas = [...new Set(locationRows().map((l) => l.name).filter(Boolean))];
    const models = [...new Set(fleet.map((v) => `${v.brand} ${v.model}`))].slice(0, 12); const low = fleet.length ? Math.min(...fleet.map((v) => v.daily_rate).filter(Boolean)) : 0;
    const kw = new Set();
    for (const c of cities) for (const t of ['self drive cars in', 'self drive car rental', 'car rental', 'rent a car in', 'car on rent in', 'monthly car rental', 'self drive cars near me']) kw.add(t.includes('near me') ? t : `${t} ${c}`.toLowerCase());
    for (const a of areas) kw.add(`self drive cars ${a}`.toLowerCase());
    for (const m of models) kw.add(`${m} self drive ${cities[0]}`.toLowerCase());
    for (const t of ['7 seater self drive car', 'suv on rent self drive', 'self drive car for outstation', 'weekend car rental self drive']) kw.add(t);
    const brand = info.company_name || 'Black Gold Rent A Car';
    const fit = (list, n) => list.filter((x) => x && x.length <= n);
    return {
      keywords: [...kw].slice(0, 40), negative_keywords: ['driver', 'with driver', 'taxi', 'cab', 'job', 'jobs', 'salary', 'second hand', 'used cars', 'for sale', 'showroom', 'driving school', 'free'],
      headlines: fit([`Self Drive Cars ${cities[0]}`, brand, low ? `Cars From ₹${low}/Day` : 'Affordable Daily Rates', 'Book Online In 2 Minutes', 'No Hidden Charges', 'Hatchback, Sedan, SUV, 7 Seater', 'Daily, Weekly & Monthly Plans', `Car Rental In ${areas[0] || cities[0]}`, 'Clean, Well Maintained Cars', 'Unlimited Km Plans Available', 'Instant Booking Confirmation', '24x7 Roadside Support'], 30),
      descriptions: fit([`Self drive cars in ${cities[0]}${low ? ` from ₹${low} a day` : ''}. Pick your car, pick your dates and book online.`, 'Hatchbacks, sedans, SUVs and 7 seaters. Daily, weekly and monthly plans with clear pricing.', 'Simple KYC with licence and Aadhaar. Sanitised, well maintained cars ready on time.', `Pick up from ${areas.slice(0, 2).join(' or ') || cities[0]}. Call or WhatsApp us for long-term offers.`], 90),
      primary_text: `Self drive cars in ${cities[0]}${low ? ` from ₹${low}/day` : ''} 🚗\nHatchback · Sedan · SUV · 7 seater\nDaily, weekly & monthly plans. No hidden charges.\nBook in 2 minutes.`,
      headline: `Self Drive Cars In ${cities[0]}`, description: low ? `From ₹${low}/day · Book online` : 'Book online in 2 minutes', final_url: setting('site_url') || '',
    };
  }));
  // Save a campaign that will be run through the API (still a draft until launched).
  const saveBody = (b) => {
    if (!b.name) bad('Give the campaign a name.'); if (!['facebook', 'instagram', 'meta', 'google'].includes(b.platform)) bad('Choose Meta or Google.');
    return { name: b.name, platform: b.platform, start_date: b.start_date || localDate(), end_date: b.end_date || null, budget: int(b.budget) || null, daily_budget: int(b.daily_budget), run_by: b.run_by || null, notes: b.notes, auto: 1, spec: JSON.stringify(b.spec || {}) };
  };
  app.post('/api/ads/campaigns', edit, h((req) => ({ id: insert('campaigns', { ...saveBody(req.body), status: 'draft' }) })));
  app.put('/api/ads/campaigns/:id', edit, h((req) => {
    const c = get('SELECT * FROM campaigns WHERE id=? AND auto=1', req.params.id); if (!c) bad('Campaign not found', 404);
    if (c.ext) bad('This campaign is already on the ad platform. Pause it and create a new one to change the ad, or edit it in the ad account.');
    update('campaigns', c.id, saveBody(req.body));
  }));
  app.post('/api/ads/campaigns/:id/launch', edit, h(async (req) => {
    const c = get('SELECT * FROM campaigns WHERE id=? AND auto=1', req.params.id); if (!c) bad('Campaign not found', 404);
    if (c.ext) bad('This campaign has already been launched.');
    const live = req.body.live !== false;
    try {
      const r = isMeta(c) ? await launchMeta(c, spec(c), live) : await launchGoogle(c, spec(c), live);
      update('campaigns', c.id, { ext: JSON.stringify(r.ext), ad_ref: r.ad_ref || c.ad_ref, status: live ? 'running' : 'paused', ext_status: live ? 'IN REVIEW' : 'PAUSED', ext_error: null, synced_at: null });
    } catch (e) { update('campaigns', c.id, { ext_error: e.message }); throw e; }
    return { live };
  }));
  app.post('/api/ads/campaigns/:id/:action(pause|resume)', edit, h(async (req) => {
    const c = get('SELECT * FROM campaigns WHERE id=? AND auto=1', req.params.id); if (!c) bad('Campaign not found', 404);
    const on = req.params.action === 'resume'; await setRemoteStatus(c, on);
    update('campaigns', c.id, { status: on ? 'running' : 'paused', ext_status: on ? 'ACTIVE' : 'PAUSED', ext_error: null });
  }));
  app.post('/api/ads/sync', edit, h(() => syncAds()));
  // Numbers refresh by themselves every 4 hours while a campaign is on a platform.
  setInterval(() => { const c = adsConnected(); if (c.meta || c.google) syncAds().catch(() => {}); }, 4 * 3600000).unref();
}
