const $ = (id) => document.getElementById(id), PLACE = { mussoorie: 'Mussoorie', shimla: 'Shimla', rishikesh: 'Rishikesh', raiwala: 'Raiwala', meadow: 'Meadow circuit', ridge: 'Lake and ridge run', works: 'Concrete works', summit: 'Summit cruise' }, TIME = { autumn: 'Autumn', golden: 'Golden hour', midday: 'Midday', overcast: 'Overcast', winterline: 'Winterline', night: 'Night' };
let days = 7, timer, at = 0;
/** Every value goes in as text, never as HTML: names come from strangers. */
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k !== null)); return e; };
const S = (tag, a, text) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) e.setAttribute(k, a[k]); if (text !== undefined) e.textContent = text; return e; };
const place = (p) => PLACE[p] || p || 'None', len = (s) => (s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`), ago = (t) => len(Math.max(0, (Date.now() - new Date(t)) / 1000));
const when = (t) => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const tiles = (id, list) => $(id).replaceChildren(...list.map(([v, l]) => el('div', '', el('b', '', String(v)), el('span', '', l))));
function table(id, heads, rows, none) {
  if (!rows.length) { $(id).replaceChildren(el('p', 'none', none)); return; }
  const cell = (tag, v) => (v instanceof Node ? el(tag, '', v) : Array.isArray(v) ? el(tag, v[1], String(v[0])) : el(tag, '', String(v)));
  $(id).replaceChildren(el('table', '', el('thead', '', el('tr', '', ...heads.map((h) => cell('th', h)))), el('tbody', '', ...rows.map((r) => el('tr', '', ...r.map((v) => cell('td', v)))))));
}
function hover(node, text) { const t = $('tip'); node.addEventListener('pointermove', (e) => { t.textContent = text; t.hidden = false; t.style.left = Math.min(e.clientX + 14, innerWidth - t.offsetWidth - 8) + 'px'; t.style.top = e.clientY - 40 + 'px'; }); node.addEventListener('pointerleave', () => { t.hidden = true; }); }

function columns(id, data) {
  const W = 620, H = 230, L = 30, B = 24, top = Math.max(4, ...data.map((d) => d.visitors)), step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => top / s <= 4) || 5000, max = Math.ceil(top / step) * step, y = (v) => 8 + (H - B - 8) * (1 - v / max), w = (W - L) / data.length, bw = Math.min(26, Math.max(2, w - 2)), svg = S('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Visitors per day' });
  for (let v = 0; v <= max; v += step) svg.append(S('line', { class: 'g', x1: L, x2: W, y1: y(v), y2: y(v) }), S('text', { x: 0, y: y(v) + 4 }, v));
  const every = Math.ceil(data.length / 7), day = (d) => new Date(d + 'T12:00').toLocaleDateString([], { day: 'numeric', month: 'short' });
  data.forEach((d, i) => { const x = L + w * i + (w - bw) / 2, h = y(0) - y(d.visitors), r = Math.min(4, h, bw / 2), hit = S('rect', { class: 'hit', x: L + w * i, y: 0, width: w, height: H - B }); hover(hit, `${day(d.day)}\n${d.visitors} ${d.visitors === 1 ? 'visitor' : 'visitors'}`); svg.append(hit); if (h > 0) svg.append(S('path', { class: 'm', 'pointer-events': 'none', d: `M${x} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z` })); if ((data.length - 1 - i) % every === 0) svg.append(S('text', { x: L + w * (i + 0.5), y: H - 5, 'text-anchor': i === data.length - 1 && data.length > 1 ? 'end' : 'middle' }, day(d.day))); });
  $(id).replaceChildren(svg);
}
function bars(id, data) {
  if (!data.length) { $(id).replaceChildren(el('p', 'none', 'Nobody has flown in this period yet.')); return; }
  const W = 480, R = 36, L = 138, max = Math.max(...data.map((d) => d.visitors)), svg = S('svg', { viewBox: `0 0 ${W} ${data.length * R}`, role: 'img', 'aria-label': 'Visitors by place' });
  data.forEach((d, i) => { const y = i * R + 9, w = Math.max(3, (W - L - 118) * d.visitors / max), r = Math.min(4, w / 2), hit = S('rect', { class: 'hit', x: 0, y: i * R, width: W, height: R }); hover(hit, `${place(d.place)}\n${d.visitors} visitors, ${d.sessions} visits\n${len(d.flown)} in the air`); svg.append(hit, S('path', { class: 'm', 'pointer-events': 'none', d: `M${L} ${y}h${w - r}q${r} 0 ${r} ${r}v${16 - 2 * r}q0 ${r} ${-r} ${r}h${-(w - r)}z` }), S('text', { class: 'v', x: 0, y: y + 13 }, place(d.place)), S('text', { x: L + w + 9, y: y + 13 }, `${d.visitors} ${d.visitors === 1 ? 'visitor' : 'visitors'}, ${len(d.flown)}`)); });
  $(id).replaceChildren(svg);
}

async function get(url) { const r = await fetch(url, { credentials: 'same-origin', cache: 'no-store' }); if (r.status === 401) { signIn(); throw new Error('signed out'); } const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; }
async function live() {
  try {
    const d = await get('/admin/live'), fly = d.players.filter((p) => p.flying).length; at = Date.now();
    tiles('now', [[d.players.length, 'on the site'], [fly, 'flying'], [d.rooms.length, 'open rooms'], [d.rooms.reduce((a, r) => a + r.pilots.length, 0), 'pilots in rooms']]);
    table('players', ['Name', 'Doing', 'Place', 'Device', 'Controls', ['Here for', 'n'], ['In the air', 'n']], d.players.map((p) => [p.name, el('span', 'dot' + (p.flying ? ' on' : ''), p.flying ? 'Flying' : 'In the menu'), place(p.place), p.device, p.radio ? 'Transmitter' : p.device === 'Computer' ? 'Keyboard' : 'Touch', [ago(p.since), 'n'], [len(p.flown), 'n']]), 'Nobody is playing right now.');
    $('rooms').replaceChildren(...(d.rooms.length ? d.rooms.map((r) => el('article', 'room', el('header', '', el('b', '', r.code), el('span', '', `open ${ago(r.opened)}`)), el('div', '', `${place(r.place)}, ${TIME[r.time] || r.time}`), el('ul', '', ...(r.pilots.length ? r.pilots.map((p) => el('li', '', el('i', 'c' + p.id), p.name + (p.host ? ' (host)' : ''), el('em', '', ago(p.joined)))) : [el('li', 'none', 'Empty, closing soon')])))) : [el('p', 'none', 'No rooms are open.')]));
    $('fresh').textContent = d.saving ? 'Live' : 'Live. History is not being saved' + (d.problem ? ': ' + d.problem : '');
  } catch (e) { if (e.message !== 'signed out') $('fresh').textContent = `No answer. Last update ${at ? ago(at) + ' ago' : 'never'}`; }
}
async function history() {
  for (const b of document.querySelectorAll('.seg button')) { b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(+b.dataset.d === days)); }
  try {
    const h = await get('/admin/history?days=' + days); if (!h.totals) { tiles('totals', []); for (const i of ['daily', 'places', 'sessions', 'past']) $(i).replaceChildren(el('p', 'none', 'No database is connected.')); return; }
    tiles('totals', [[h.totals.visitors, 'visitors'], [h.totals.sessions, 'visits'], [len(h.totals.flown), 'in the air']]); columns('daily', h.daily); bars('places', h.places);
    table('sessions', ['Name', 'Started', 'Last place', 'Device', ['Stayed', 'n'], ['In the air', 'n']], h.sessions.map((s) => [s.name, when(s.started_at), place(s.place), s.device, [len((new Date(s.last_seen) - new Date(s.started_at)) / 1000), 'n'], [len(s.flown), 'n']]), 'No visits yet.');
    table('past', ['Code', 'Opened', 'Host', 'Place', ['Most pilots', 'n'], ['Open for', 'n'], 'Pilots'], h.rooms.map((r) => [r.code, when(r.opened_at), r.host, place(r.place), [r.peak, 'n'], [r.closed_at ? len((new Date(r.closed_at) - new Date(r.opened_at)) / 1000) : 'still open', 'n'], [r.pilots.join(', '), 'wide']]), 'No rooms yet.');
  } catch (e) { if (e.message !== 'signed out') $('totals').replaceChildren(el('p', 'none', 'History could not be loaded: ' + e.message)); }
}
const KIND = { idea: 'Idea', map: 'New map', problem: 'Problem' };
async function notes() {
  try {
    const all = await get('/admin/feedback'); $('count').textContent = all.length || '';
    $('notes').replaceChildren(...(all.length ? all.map((f) => {
      const b = el('button', '', 'Delete'); let sure = false;
      b.addEventListener('click', async () => {
        if (!sure) { sure = true; b.textContent = 'Delete for good?'; setTimeout(() => { sure = false; b.textContent = 'Delete'; }, 4000); return; }
        b.disabled = true; const r = await fetch('/admin/feedback/delete', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: f.id }) }).catch(() => null); if (r?.status === 401) signIn(); else if (r?.ok) notes(); else { b.disabled = false; b.textContent = 'Not deleted. Try again'; }
      });
      return el('article', 'say ' + (KIND[f.kind] ? f.kind : ''), el('header', '', el('b', '', KIND[f.kind] || f.kind), el('span', '', `${f.name}, ${f.place ? place(f.place) + ', ' : ''}${f.device}, ${when(f.at)}`), b), el('p', '', f.text));
    }) : [el('p', 'none', 'No suggestions yet.')]));
  } catch (e) { if (e.message !== 'signed out') $('notes').replaceChildren(el('p', 'none', 'Suggestions could not be loaded: ' + e.message)); }
}
let lib, renew;
const google = () => (lib ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok; s.onerror = () => { lib = null; s.remove(); no(new Error('no google')); }; document.head.append(s); }));
/** Shows Google's button with a fresh one-time code, and renews it before it runs out. */
async function button() {
  clearTimeout(renew); if ($('login').hidden) return;
  try {
    const [r] = await Promise.all([fetch('/admin/start', { credentials: 'same-origin', cache: 'no-store' }), google()]); if (!r.ok) throw new Error('no code'); const { clientId, nonce } = await r.json(), g = window.google.accounts.id;
    g.initialize({ client_id: clientId, nonce, callback: enter, auto_select: false, ux_mode: 'popup' }); g.disableAutoSelect(); $('google').replaceChildren(); g.renderButton($('google'), { theme: 'filled_black', size: 'large', text: 'signin_with', width: 280 }); renew = setTimeout(button, 8 * 60000);
  } catch { $('msg').textContent = 'Google sign-in could not be loaded. Trying again shortly.'; renew = setTimeout(() => { $('msg').textContent = ''; button(); }, 15000); }
}
async function enter({ credential }) {
  $('msg').textContent = 'Checking';
  try { const r = await fetch('/admin/login', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential }) }); if (r.ok) { $('msg').textContent = ''; open(); return; } $('msg').textContent = (await r.json()).error; } catch { $('msg').textContent = 'The server did not answer. Try again.'; }
  button();
}
function signIn() { clearInterval(timer); const was = $('login').hidden; $('panel').hidden = true; $('login').hidden = false; for (const i of ['now', 'players', 'rooms', 'notes', 'count', 'totals', 'daily', 'places', 'sessions', 'past']) $(i).replaceChildren(); if (was) button(); }
async function open() { clearTimeout(renew); $('login').hidden = true; $('panel').hidden = false; clearInterval(timer); let n = 0; timer = setInterval(() => { if (document.hidden) return; live(); if (++n % 12 === 0) { history(); if (!$('notes').contains(document.activeElement)) notes(); } }, 5000); await Promise.all([live(), notes(), history()]); }

$('out').addEventListener('click', async () => { await fetch('/admin/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {}); signIn(); });
document.querySelector('.seg').addEventListener('click', (e) => { if (e.target.dataset.d) { days = +e.target.dataset.d; history(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('panel').hidden) live(); });
fetch('/admin/live', { credentials: 'same-origin', cache: 'no-store' }).then((r) => (r.ok ? open() : signIn())).catch(signIn);
