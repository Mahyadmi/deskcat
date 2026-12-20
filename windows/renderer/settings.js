const COATS = [
  ['ginger', 'Ginger', '#f5a352'], ['grey', 'Grey', '#8c949f'], ['silver', 'Silver', '#dbe0e6'],
  ['cream', 'Cream', '#f5e3c2'], ['choc', 'Chocolate', '#854f30'], ['black', 'Black', '#29262e'],
];
const $ = (id) => document.getElementById(id);
let s = {};

function renderCoats() {
  const box = $('coats');
  if (!box) return;
  box.innerHTML = '';
  for (const [id, title, color] of COATS) {
    const b = document.createElement('button');
    b.className = 'coat' + (s.coat === id ? ' on' : '');
    b.innerHTML = `<i style="background:${color}"></i>${title}`;
    b.onclick = () => { s.coat = id; window.deskcat.set({ coat: id }); renderCoats(); };
    box.appendChild(b);
  }
}

function bindToggle(id) {
  const el = $(id); if (!el) return;
  el.checked = !!s[id];
  el.onchange = () => { s[id] = el.checked; window.deskcat.set({ [id]: el.checked }); refreshHints(); };
}
function bindRange(id) {
  const el = $(id); if (!el) return;
  el.value = s[id];
  el.oninput = () => { s[id] = parseFloat(el.value); window.deskcat.set({ [id]: s[id] }); };
}
function refreshHints() {
  const n = s.name || 'Your cat';
  if ($('followHint')) $('followHint').textContent = s.follow ? `${n} walks after your cursor.` : `${n} wanders around on its own.`;
  if ($('modelName')) $('modelName').textContent = s.customModel ? 'Your own cat' : 'Built-in cat';
}

async function init() {
  s = await window.deskcat.get();
  const name = $('name');
  if (name) {
    name.value = s.name || '';
    name.oninput = () => { s.name = name.value; window.deskcat.set({ name: name.value }); refreshHints(); };
  }
  renderCoats();
  ['follow', 'alwaysOnTop', 'hearts', 'purr', 'meow', 'openAtLogin'].forEach(bindToggle);
  ['size', 'activity', 'volume'].forEach(bindRange);
  for (const id of ['chooseModel', 'resetModel', 'resetPosition', 'showWelcome', 'testMeow', 'testPurr']) {
    const b = $(id);
    if (b) b.onclick = async () => {
      await window.deskcat.action(id);
      s = await window.deskcat.get(); refreshHints();
    };
  }
  if ($('version')) $('version').textContent = `Version ${s.version}`;
  refreshHints();
  document.querySelectorAll('nav button[data-tab]').forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll('nav button, section').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      $(b.dataset.tab).classList.add('on');
    };
  });
  const done = $('done');
  if (done) done.onclick = () => window.deskcat.action('finishWelcome');
}
init();
