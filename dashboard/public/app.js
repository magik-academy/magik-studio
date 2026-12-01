// Magik Studio dashboard. Plain JS, no build step.
const $ = s => document.querySelector(s);
const api = path => fetch(path, {cache: 'no-store'}).then(r => r.ok ? r.json() : null);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));

const SETUP_STEPS = ['base-tools', 'python-asr', 'python-vision-lite', 'model-faster-whisper-large-v3-turbo', 'model-yunet',
  'model-mediapipe-face-landmarker', 'model-mediapipe-hand-landmarker', 'model-light-asd-talkset', 'hyperframes', 'skills', 'smoke-test'];
const LABELS = {'base-tools': 'Base tools (FFmpeg, Node, uv)', 'python-asr': 'Speech-to-text engine', 'python-vision-lite': 'Face framing engine',
  'model-faster-whisper-large-v3-turbo': 'Transcription model (1.6 GB)', 'model-yunet': 'Face detector', 'model-mediapipe-face-landmarker': 'Face landmarks',
  'model-mediapipe-hand-landmarker': 'Hand landmarks', 'model-light-asd-talkset': 'Who-is-speaking model', hyperframes: 'Titles and motion graphics',
  skills: 'Editing skills for your agent', 'smoke-test': 'Test render'};

let lessonsCache = [];

async function renderSetup() {
  const s = await api('/api/state'); if (!s) return;
  $('#version').textContent = `v${s.studioVersion}`;
  const steps = s.setup.steps || {};
  const done = SETUP_STEPS.filter(k => steps[k]?.status === 'done').length;
  const complete = steps.setup?.status === 'done';
  $('#setup-bar').style.width = `${complete ? 100 : Math.round(done / SETUP_STEPS.length * 100)}%`;
  $('#setup-title').textContent = complete ? `Your studio is ready${s.user ? ', ' + s.user : ''}` : 'Setting up your studio';
  $('#setup-next').innerHTML = steps.setup?.status === 'failed'
    ? `Setup stopped: ${esc(steps.setup.detail)}<br>Say <b>I'm stuck</b> to your agent.`
    : !complete ? 'Your agent is installing. You can leave this page open; it updates by itself.'
    : !s.pack ? 'Last step: unlock your course pack below.'
    : s.segment?.startsWith('practice-') ? 'Next: say <b>make my first practice video</b> to your agent.'
    : 'Next: drop a video into the chat and say <b>start lesson 1</b>.';
  $('#setup-steps').innerHTML = SETUP_STEPS.map(k => {
    const st = steps[k]?.status || 'waiting';
    return `<li><span>${esc(LABELS[k] || k)}</span><span class="${st}">${esc(st === 'running' ? steps[k].detail || 'working' : st)}</span></li>`;
  }).join('');
  $('#features').innerHTML = Object.values(s.features).map(f => `<li><span>${esc(f.title)}</span><span class="${f.installed ? 'done' : 'muted'}">${f.installed ? 'installed' : 'on first use'}</span></li>`).join('');
  $('#pack-status').textContent = s.pack ? `Course pack ${s.pack.version}, license ending ${s.pack.keyHint}, updates until ${s.pack.updatesUntil?.slice(0, 10)}` : 'Course pack locked.';
  $('#activate').hidden = Boolean(s.pack) && !['waiting', 'installing', 'error'].includes(activationState);
  await renderActivation();
  await renderFirstVideo(s);
}

// First video for practices: the five presets from the paid pack (pack/presets/practices/presets.json).
async function renderFirstVideo(s) {
  const box = $('#first-video');
  const show = Boolean(s.pack) && s.segment?.startsWith('practice-');
  box.hidden = !show; if (!show || box.dataset.ready) return;
  const data = await api('/api/presets'); if (!data?.presets) { box.hidden = true; return; }
  $('#preset-list').innerHTML = data.presets.sort((a, b) => a.order - b.order).map(x => `<li><b>${esc(x.title)}</b>${x.id === data.recommendedFirst ? ' <span class="muted">(recommended first)</span>' : ''}<br><span class="muted">${esc(x.purpose)} ${esc(x.length)}.</span></li>`).join('');
  box.dataset.ready = '1';
}

// Activation: Sign in with Whop opens Whop in this tab; Whop sends the buyer back here with ?whop=<result>.
let activationState = 'idle';
async function renderActivation() {
  const a = await api('/api/activate/status'); if (!a) return;
  activationState = a.state;
  const msg = $('#activate-msg');
  const busy = a.state === 'waiting' || a.state === 'installing';
  $('#whop-signin').disabled = busy; $('#key-activate').disabled = busy;
  if (a.state === 'idle') {
    const back = new URLSearchParams(location.search).get('whop');
    msg.hidden = !back || back === 'ok';
    if (back && back !== 'ok') msg.textContent = back === 'no_purchase'
      ? 'We could not find a Magik Studio purchase on that Whop account. Sign in with the account you bought with, or use your license key.'
      : 'Whop sign-in did not finish. Try again, or use your license key.';
    return;
  }
  msg.hidden = false;
  msg.textContent = a.message || '';
  msg.className = a.state === 'error' ? 'next error' : 'next';
}
$('#whop-signin').onclick = async () => {
  const r = await fetch('/api/activate/whop', {method: 'POST', headers: {'content-type': 'application/json'}, body: '{}'}).then(x => x.json()).catch(() => null);
  if (r?.authorizeUrl) location.href = r.authorizeUrl;
  else renderActivation();
};
$('#key-activate').onclick = async () => {
  const key = $('#license-key').value.trim(); if (!key) return;
  await fetch('/api/activate/key', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({key})});
  $('#license-key').value = '';
  renderActivation();
};

async function renderLessons(id) {
  lessonsCache = await api('/api/lessons') || [];
  const lesson = lessonsCache.find(l => l.id === id) || lessonsCache.find(l => !l.done) || lessonsCache[0];
  if (!lesson) return;
  $('#lesson-title').textContent = `Lesson ${lesson.id}: ${lesson.title}`;
  const video = $('#lesson-video');
  video.hidden = !lesson.hasVideo; $('#lesson-novideo').hidden = lesson.hasVideo;
  if (lesson.hasVideo && video.dataset.id !== lesson.id) { video.src = `/media/lesson/${lesson.id}`; video.dataset.id = lesson.id; }
  $('#lesson-say').textContent = lesson.say;
  $('#lesson-needs').textContent = lesson.requires.length ? `This lesson downloads an extra tool the first time: ${lesson.requires.join(', ')}.` : '';
  $('#copy-say').onclick = () => navigator.clipboard.writeText(lesson.say).then(() => { $('#copy-say').textContent = 'Copied'; });
  $('#stuck').onclick = async () => {
    await fetch('/api/notes', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({kind: 'stuck', where: `lesson ${lesson.id}`, text: `Stuck on lesson ${lesson.id}`})});
    $('#stuck').textContent = 'Your agent will see this. Say "I\'m stuck" in the chat.';
  };
  $('#lesson-list').innerHTML = lessonsCache.map(l => `<li><a href="#lesson-${l.id}" class="${l.id === lesson.id ? 'on' : ''}"><span>${l.done ? '<span class="check">&#10003;</span> ' : ''}${l.id} ${esc(l.title)}</span><span class="muted">${l.duration}</span></a></li>`).join('');
}

async function renderProjects() {
  const list = await api('/api/projects') || [];
  $('#project-list').innerHTML = list.length ? list.map(p => `<div class="project"><h2>${esc(p.name)}</h2>${p.exports.length
    ? `<video controls preload="metadata" src="${p.exports[0].url}"></video><p class="muted">${p.exports.map(e => esc(e.file)).join(' &middot; ')}</p>`
    : '<p class="muted">No finished version yet.</p>'}</div>`).join('') : '<p class="muted">No projects yet. Start with lesson 1.</p>';
}

let playbookText = null;
async function renderPlaybook() {
  if (playbookText === null) playbookText = (await api('/api/playbook'))?.markdown ?? '';
  const q = $('#playbook-search').value.trim().toLowerCase();
  if (!playbookText) { $('#playbook').textContent = 'The playbook unlocks with your license key.'; return; }
  const parts = playbookText.split(/\n(?=#{1,3} )/);
  $('#playbook').textContent = (q ? parts.filter(x => x.toLowerCase().includes(q)) : parts).join('\n\n').slice(0, 200000) || 'No match.';
}
$('#playbook-search').addEventListener('input', renderPlaybook);

function route() {
  const h = location.hash.slice(1);
  const tab = h.startsWith('lesson') ? 'lessons' : h.startsWith('project') ? 'projects' : ['setup', 'lessons', 'projects', 'playbook'].includes(h) ? h : 'setup';
  for (const t of ['setup', 'lessons', 'projects', 'playbook']) $(`#tab-${t}`).hidden = t !== tab;
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
  if (tab === 'setup') renderSetup();
  if (tab === 'lessons') renderLessons(/^lesson-(\d{2})$/.exec(h)?.[1]);
  if (tab === 'projects') renderProjects();
  if (tab === 'playbook') renderPlaybook();
}
addEventListener('hashchange', route);
route();
setInterval(() => { if (!$('#tab-setup').hidden) renderSetup(); if (!$('#tab-projects').hidden) renderProjects(); }, 3000);
