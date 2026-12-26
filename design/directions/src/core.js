/* Shared by the three directions: content, the card in Discord's field order, and the draft / live state. */
const VARS = { project: 'atlas-web', file: 'Welcome flow' };
const VERB = { Playing: 'Playing', Listening: 'Listening to', Watching: 'Watching', Competing: 'Competing in' };
const PROFILES = {
  coding:    { label: 'Coding', alt: ['Four peaks at night', 'TypeScript'], links: ['https://github.com/mara', 'https://atlas.example'],    type: 'Playing',   name: 'Visual Studio Code', details: 'Refactoring the parser', state: 'Working on {project}', party: [2, 4], elapsed: 2537, buttons: ['View repository', 'Join session'], small: 'brackets-curly', app: 'VS Code' },
  designing: { label: 'Designing', alt: ['Curve over a red sun', 'Pen tool'], links: ['https://figma.example/w', 'https://mara.example'], type: 'Playing',   name: 'Figma', details: 'Onboarding, third pass', state: 'In {file}', party: [2, 4], elapsed: 4328, buttons: ['Open the file', 'Portfolio'], small: 'pen-nib', app: 'Figma' },
  studying:  { label: 'Studying', alt: ['Desk lamp and a book', 'Do not disturb'], links: ['', ''],  type: 'Playing',   name: 'Exam prep', details: 'Linear algebra, chapter 6', state: 'Back at 18:00', left: 2832, buttons: [], small: 'book-open', app: 'Obsidian' },
  gaming:    { label: 'Gaming', alt: ['Sunset over the ruins', 'Level 14'], links: ['https://moss.example', ''],    type: 'Playing',   name: 'Moss & Ember', details: 'The Drowned Library', state: 'Looking for one more', party: [3, 4], elapsed: 6110, buttons: ['Join us'], small: 'game-controller', app: 'Any game' },
  music:     { label: 'Music', alt: ['Low Season cover', 'High quality'], links: ['https://longwave.example', ''],     type: 'Listening', name: 'Longwave', details: 'Slow Tide', state: 'Paper Harbour', caption: 'Low Season, side A', progress: [94, 248], buttons: ['Play this'], small: 'headphones', app: 'Longwave' },
  streaming: { label: 'Streaming', alt: ['Camera lens', 'On air'], links: ['https://mara.example/live', 'https://mara.example/kb'], type: 'Watching',  name: 'mara, live', details: 'Building a keyboard from scratch', state: 'Soldering, take two', elapsed: 1504, buttons: ['Watch', 'Parts list'], small: 'broadcast', app: 'OBS Studio' },
};
const state = { live: 'designing', draft: 'coding', reason: 'Because Figma is in front', paused: false, hidden: false };
const icon = (n, c = '') => `<svg class="i ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const art = (id, c = '') => `<svg class="art ${c}" viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><use href="#art-${id}"/></svg>`;
const clock = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return (h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`).replaceAll(':', '<i class="cln">:</i>'); };
const plain = (s) => clock(s).replace(/<[^>]+>/g, '');
const fill = (t) => t.replace(/\{(\w+)\}/g, (_, k) => VARS[k] ?? `{${k}}`);
const timer = (p) => p.progress
  ? `<div class="pc-bar"><time>${clock(p.progress[0])}</time><span role="img" aria-label="${plain(p.progress[0])} of ${plain(p.progress[1])}"><i style="transform:scaleX(${p.progress[0] / p.progress[1]})"></i></span><time>${clock(p.progress[1])}</time></div>`
  : p.left ? `<p class="pc-time"><time data-left="${p.left}">${clock(p.left)}</time> left</p>`
  : `<p class="pc-time"><time data-up="${p.elapsed}">${clock(p.elapsed)}</time> elapsed</p>`;
/* Playing leads with the name; the other types name it in the type line and lead with the details (docs/research/discord.md 3.3). */
function card(id) {
  const p = PROFILES[id], play = p.type === 'Playing';
  const party = p.party ? ` <span class="pc-party">(${p.party[0]} of ${p.party[1]})</span>` : '';
  return `<div class="pc" data-profile="${id}">
    <p class="pc-type">${VERB[p.type]}${play ? '' : ' ' + p.name}</p>
    <div class="pc-main"><div class="pc-art">${art(id)}<span class="pc-small">${icon(p.small)}</span></div>
      <div class="pc-text"><p class="pc-name">${play ? p.name : p.details}</p>${play ? `<p class="pc-details">${p.details}</p>` : ''}
        <p class="pc-state">${fill(p.state)}${party}</p>${p.caption ? `<p class="pc-details">${p.caption}</p>` : ''}${timer(p)}</div></div>
    ${p.buttons.length ? `<div class="pc-btns">${p.buttons.map((b) => `<span>${b}</span>`).join('')}</div>` : ''}</div>`;
}
const compact = (id) => { const p = PROFILES[id];
  return `<div class="cc" data-profile="${id}"><span class="cc-av" aria-hidden="true">m</span><span class="cc-t"><b>mara</b><span>${VERB[p.type]} <em>${p.name}</em></span></span>${art(id, 'cc-art')}</div>`; };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
function render() {
  const root = document.documentElement;
  root.dataset.live = state.live; root.dataset.draft = state.draft;
  root.dataset.status = state.hidden ? 'private' : state.paused ? 'paused' : 'live';
  $$('[data-card]').forEach((e) => { e.innerHTML = card(state[e.dataset.card] ?? e.dataset.card); });
  $$('[data-compact]').forEach((e) => { e.innerHTML = compact(state[e.dataset.compact] ?? e.dataset.compact); });
  $$('[data-label]').forEach((e) => { e.textContent = PROFILES[state[e.dataset.label]].label; });
  $$('[data-reason]').forEach((e) => { e.textContent = state.hidden ? 'Private. Nobody sees an activity' : state.paused ? 'Paused. Nobody sees an activity' : state.reason; });
  $$('[data-status-word]').forEach((e) => { e.textContent = state.hidden ? 'Private' : state.paused ? 'Paused' : 'Live'; });
  $$('[data-who]').forEach((e) => { e.textContent = state.hidden || state.paused ? 'Nobody sees this' : 'Others see this now'; });
  $$('[data-act=take]').forEach((e) => { e.setAttribute('aria-disabled', state.draft === state.live && root.dataset.status === 'live' && (state.draft !== 'designing' || !!state.sent || !root.dataset.edits)); });
  $$('[data-act=pause]').forEach((e) => { e.setAttribute('aria-pressed', state.paused); });
  $$('[data-act=private]').forEach((e) => { e.setAttribute('aria-pressed', state.hidden); });
  $$('[data-pick]').forEach((e) => { const id = e.dataset.pick; e.classList.toggle('is-live', id === state.live); e.setAttribute('aria-pressed', id === state.draft); const t = $('.pick-tag', e); if (t) t.textContent = id === state.live ? (state.paused || state.hidden ? 'Off' : 'Live') : id === state.draft ? 'Draft' : ''; });
  const d = PROFILES[state.draft];
  $$('[data-field]').forEach((e) => { const v = d[e.dataset.field]; if (v !== undefined && 'value' in e) e.value = v; });
  $$('[data-alt]').forEach((e) => { e.value = d.alt[e.dataset.alt]; }); $$('[data-link]').forEach((e) => { e.value = d.links[e.dataset.link]; }); $$('[data-party]').forEach((e) => { e.value = d.party?.[e.dataset.party] ?? ''; });
  $$('[data-timer]').forEach((e) => { e.checked = e.value === (d.left ? 'Countdown' : 'Elapsed'); });
  $$('[data-type]').forEach((e) => { e.checked = e.value === d.type; });
  $$('[data-count]').forEach((e) => { const f = e.dataset.count, v = f.startsWith('b') ? d.buttons[+f[1]] ?? '' : d[f]; e.textContent = `${v.length}/${f.startsWith('b') ? 32 : 128}`; });
  window.after?.();
}
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-pick],[data-act]'); if (!t) return;
  if (t.dataset.pick) state.draft = t.dataset.pick;
  const a = t.dataset.act;
  if (a === 'take') { if (t.getAttribute('aria-disabled') === 'true') return; state.sent = true; state.live = state.draft; state.paused = state.hidden = false; state.reason = 'Because you chose it'; $('#say').textContent = `${PROFILES[state.live].label} is live`; }
  if (a === 'pause') state.paused = !state.paused;
  if (a === 'private') state.hidden = !state.hidden;
  if (a === 'theme') { const r = document.documentElement; r.classList.add('no-anim'); r.dataset.theme = r.dataset.theme === 'dark' ? 'light' : 'dark'; setTimeout(() => r.classList.remove('no-anim'), 50); return; }
  render();
});
document.addEventListener('keydown', (ev) => { if (ev.ctrlKey && ev.key === 'Enter') $('[data-act=take]')?.click(); });
document.addEventListener('input', (ev) => { const f = ev.target.dataset?.field; if (!f) return;
  PROFILES[state.draft][f] = ev.target.value; const c = $(`[data-count=${f}]`); if (c) c.textContent = `${ev.target.value.length}/128`;
  $$('[data-card=draft]').forEach((e) => { e.innerHTML = card(state.draft); }); });
document.addEventListener('change', (ev) => { if (ev.target.matches('[data-type]')) { PROFILES[state.draft].type = ev.target.value; render(); } });
if (location.hash.includes('light')) document.documentElement.dataset.theme = 'light';
render();
setInterval(() => { $$('[data-up]').forEach((e) => { e.dataset.up++; e.innerHTML = clock(+e.dataset.up); }); $$('[data-left]').forEach((e) => { e.dataset.left--; e.innerHTML = clock(+e.dataset.left); }); }, 1000);
