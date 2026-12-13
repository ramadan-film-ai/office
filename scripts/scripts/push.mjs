// Sends a web push when an order row is new or its status changes.
// Nothing private leaves the sheet: the notification says the room and what changed.
const API = process.env.API;
const TOKEN = process.env.TOKEN;
const PUB = process.env.VAPID_PUBLIC;
const PRIV = process.env.VAPID_PRIVATE;
import fs from 'node:fs';
import webpush from 'web-push';

const STATE = '.push-state.json';
const ROOMS = { film: 'الصفر الأخير', invoices: 'مساعد الفواتير', accounting: 'مساعد المحاسبة الذكي', brand: 'مشروع البراند', qc: 'تصحيح الأخطاء' };

function roomName(id) { return ROOMS[id] || 'غرفة'; }

async function getJSON(qs) {
  const r = await fetch(API + '?' + qs + '&token=' + encodeURIComponent(TOKEN) + '&n=' + Date.now(), { cache: 'no-store' });
  return r.json();
}

const orders = (await getJSON('api=status')).orders || [];
const subs = (await getJSON('api=subs')).subs || [];

let state = { seen: {} };
try { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) {}
const first = !Object.keys(state.seen || {}).length;

const changes = [];
for (const o of orders) {
  const prev = state.seen[o.id];
  if (prev === undefined) { if (!first) changes.push({ room: o.room, status: o.status, kind: 'new' }); }
  else if (prev !== o.status) changes.push({ room: o.room, status: o.status, kind: 'status' });
  state.seen[o.id] = o.status;
}

if (first) {
  fs.writeFileSync(STATE, JSON.stringify(state, null, 1));
  console.log('first run: state seeded with ' + orders.length + ' rows, nothing sent');
  process.exit(0);
}

if (!changes.length) { fs.writeFileSync(STATE, JSON.stringify(state, null, 1)); console.log('no changes'); process.exit(0); }
if (!subs.length) { fs.writeFileSync(STATE, JSON.stringify(state, null, 1)); console.log('no subscribers'); process.exit(0); }

webpush.setVapidDetails('mailto:office@example.com', PUB, PRIV);

let sent = 0, gone = 0;
for (const c of changes.slice(0, 5)) {
  const body = c.kind === 'new' ? roomName(c.room) + ': أمر جديد وصل' : roomName(c.room) + ': ' + c.status;
  const payload = JSON.stringify({ title: 'مكتب المشاريع', body, room: c.room, tag: 'office-' + c.room });
  for (const s of subs) {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload); sent++; }
    catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) gone++; }
  }
}
fs.writeFileSync(STATE, JSON.stringify(state, null, 1));
console.log('changes=' + changes.length + ' sent=' + sent + ' gone=' + gone);
