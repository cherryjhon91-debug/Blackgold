// WhatsApp link, the same way WhatsApp Web works: scan a QR once with the business phone and this
// server becomes a "linked device". Incoming chats are handed to onMessage() and turn into leads.
// No Cloud API, no templates. The session is kept in data/wa-auth so a restart does not need a new scan.
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import { DATA, setting } from './db.js';

const AUTH_DIR = path.join(DATA, 'wa-auth');
const MAX_QR = 6; // stop offering QR codes after ~2 minutes if nobody scans

const state = { status: 'disconnected', qr: null, me: null, error: null, since: null, received: 0, lastMessageAt: null };
let sock = null;
let handlers = { onMessage: () => {}, onSent: () => {}, onStore: () => {} };
let qrCount = 0;
let wantConnected = false;
let retryTimer = null;

export const hasSession = () => fs.existsSync(path.join(AUTH_DIR, 'creds.json'));
export const whatsappStatus = () => ({ ...state, linked: hasSession() });
const digits = (jid) => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const silent = { level: 'silent', child: () => silent, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} };

// Pulls readable text and any "came from an ad" details out of a WhatsApp message.
function readMessage(m) {
  let c = m.message || {};
  c = c.ephemeralMessage?.message || c.viewOnceMessage?.message || c.viewOnceMessageV2?.message || c.documentWithCaptionMessage?.message || c;
  const text = c.conversation || c.extendedTextMessage?.text || c.imageMessage?.caption || c.videoMessage?.caption || c.documentMessage?.caption
    || c.buttonsResponseMessage?.selectedDisplayText || c.listResponseMessage?.title || c.templateButtonReplyMessage?.selectedDisplayText
    || (c.imageMessage ? '[Photo]' : c.videoMessage ? '[Video]' : c.audioMessage ? '[Voice message]' : c.documentMessage ? `[Document] ${c.documentMessage.fileName || ''}`.trim()
      : c.locationMessage ? '[Location]' : c.contactMessage ? `[Contact] ${c.contactMessage.displayName || ''}`.trim() : c.stickerMessage ? '[Sticker]' : null);
  const ctx = c.extendedTextMessage?.contextInfo || c.imageMessage?.contextInfo || c.videoMessage?.contextInfo;
  const ad = ctx?.externalAdReply;
  const referral = ad && (ad.sourceUrl || ad.sourceId || ad.title) ? { headline: ad.title, source_url: ad.sourceUrl, source_id: ad.sourceId, body: ad.body } : undefined;
  return { text, referral };
}

// live = a message arriving right now. Older messages (history after linking) are only kept for the inbox.
function handleMessages(messages, live) {
  for (const m of messages || []) {
    try {
      const jid = m.key?.remoteJid || '';
      if (!m.message || jid.endsWith('@g.us') || jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) continue;
      // Newer accounts are addressed by a private id (@lid); the real phone number then comes in remoteJidAlt.
      const phoneJid = jid.endsWith('@s.whatsapp.net') ? jid : m.key.remoteJidAlt || m.key.senderPn || '';
      const phone = digits(phoneJid);
      if (phone.length < 10) continue;
      const { text, referral } = readMessage(m);
      if (!text) continue;
      const payload = { id: m.key.id, from: phone, jid, name: m.pushName, text, referral, at: m.messageTimestamp ? new Date(Number(m.messageTimestamp) * 1000).toISOString() : undefined };
      handlers.onStore({ ...payload, fromMe: !!m.key.fromMe, live });
      if (!live) continue;
      if (m.key.fromMe) handlers.onSent(payload);
      else { handlers.onMessage(payload); state.received++; state.lastMessageAt = new Date().toISOString(); }
    } catch (e) { console.error('whatsapp message', e.message); }
  }
}

async function open() {
  clearTimeout(retryTimer);
  const { makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers } = await import('baileys');
  const { state: auth, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  state.status = hasSession() ? 'connecting' : 'starting'; state.error = null;
  sock = makeWASocket({ auth, logger: silent, browser: Browsers.appropriate('Black Gold'), syncFullHistory: false, markOnlineOnConnect: false, generateHighQualityLinkPreview: false });
  const mine = sock;
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('messages.upsert', ({ messages, type }) => handleMessages(messages, type === 'notify'));
  sock.ev.on('messaging-history.set', ({ messages }) => handleMessages(messages, false)); // recent chats, sent by the phone right after linking
  sock.ev.on('connection.update', async (u) => {
    if (mine !== sock) return;
    if (u.qr) {
      if (++qrCount > MAX_QR) { state.error = 'The QR code was not scanned in time. Click Link WhatsApp to try again.'; return stop(); }
      state.qr = await QRCode.toDataURL(u.qr, { margin: 2, width: 320, color: { dark: '#0b0b0d', light: '#ffffff' } });
      state.status = 'qr';
    }
    if (u.connection === 'open') {
      qrCount = 0;
      Object.assign(state, { status: 'connected', qr: null, error: null, since: new Date().toISOString(), me: { number: digits(sock.user?.id), name: sock.user?.name || sock.user?.verifiedName || '' } });
      console.log(`WhatsApp linked: +${state.me.number}`);
    }
    if (u.connection === 'close') {
      const code = u.lastDisconnect?.error?.output?.statusCode;
      sock = null;
      if (code === DisconnectReason.loggedOut) { // unlinked from the phone
        fs.rmSync(AUTH_DIR, { recursive: true, force: true });
        Object.assign(state, { status: 'disconnected', qr: null, me: null, error: 'This device was removed from WhatsApp on the phone. Link again to continue.' });
        wantConnected = false;
      } else if (wantConnected) { // network drop, or the normal restart right after scanning
        if (state.status !== 'qr') state.status = 'connecting';
        retryTimer = setTimeout(() => open().catch(fail), code === DisconnectReason.restartRequired ? 300 : 4000);
      }
    }
  });
}
const fail = (e) => { console.error('whatsapp', e.message); state.error = 'Could not reach WhatsApp. Check the internet connection of this computer.'; state.status = 'disconnected'; if (wantConnected) retryTimer = setTimeout(() => open().catch(fail), 15000); };

function stop() {
  wantConnected = false; clearTimeout(retryTimer);
  const s = sock; sock = null;
  try { s?.end(undefined); } catch { /* already closed */ }
  Object.assign(state, { status: 'disconnected', qr: null });
}

export function initWhatsApp(h) {
  handlers = { ...handlers, ...h };
  if (hasSession()) connectWhatsApp(); // resume the saved link on server start
}
export function connectWhatsApp() {
  if (sock || ['starting', 'connecting', 'qr', 'connected'].includes(state.status)) return;
  wantConnected = true; qrCount = 0; state.status = 'starting'; state.error = null;
  open().catch(fail);
}
export async function logoutWhatsApp() {
  wantConnected = false; clearTimeout(retryTimer);
  const s = sock; sock = null;
  try { await s?.logout(); } catch { try { s?.end(undefined); } catch { /* ignore */ } }
  fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  Object.assign(state, { status: 'disconnected', qr: null, me: null, error: null, since: null });
}
export async function sendWhatsApp(to, text) {
  if (!sock || state.status !== 'connected') throw new Error('WhatsApp is not linked');
  const jid = String(to).includes('@') ? to : `${digits(to).replace(/^(\d{10})$/, '91$1')}@s.whatsapp.net`;
  const sent = await sock.sendMessage(jid, { text });
  return sent?.key?.id;
}

/* ───────── WhatsApp Business API (Meta) ───────── */
export const waApiReady = () => !!(setting('wa_access_token') && setting('wa_phone_number_id'));
export async function sendWhatsAppApi(to, text) {
  const r = await fetch(`https://graph.facebook.com/v21.0/${setting('wa_phone_number_id')}/messages`, { method: 'POST', signal: AbortSignal.timeout(20000), headers: { Authorization: `Bearer ${setting('wa_access_token')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: digits(to).replace(/^(\d{10})$/, '91$1'), type: 'text', text: { body: text } }) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error?.code === 131047 ? 'the customer last wrote more than 24 hours ago, and WhatsApp then allows only approved template messages' : data.error?.message || 'WhatsApp API ' + r.status);
  return data.messages?.[0]?.id;
}
export const canSendWhatsApp = () => state.status === 'connected' || waApiReady();
// The linked phone when there is one, otherwise the official API.
export const sendWhatsAppAny = (to, text) => (state.status !== 'connected' && waApiReady() ? sendWhatsAppApi(to, text) : sendWhatsApp(to, text));
