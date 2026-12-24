import { applyRules, buildPool, randomIndex, findTopics, parseFollowers, parseCommentFile, userKey } from './logic.js';
import { fetchComments } from './fuentes.js';

const $ = id => document.getElementById(id);
const NET = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube' };
const num = n => n.toLocaleString('es-ES');
const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e) e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.filter(x => x != null));
  return e;
}
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('sorteo.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sorteo.' + k, JSON.stringify(v)); } catch { /* sin espacio: solo se pierde al recargar */ } },
};

// ---------- estado ----------
const posts = store.get('posts', [{}, {}, {}]).map(p => ({ url: '', comments: null, ...p, busy: false }));
const followers = Object.fromEntries(Object.entries(store.get('followers', {})).map(([k, v]) => [k, new Set(v)]));
let topicEdits = store.get('topicEdits', { merges: [], ignored: [] });
let rejected = new Map();   // persona -> motivo
let winner = null, confirmed = false, spinning = false, stage = false;
let keys = store.get('claves', {}), demo = store.get('demo', false);
let checked = [], valid = [], pool = [], topics = [], shown = 100, topicsShown = 10;

function platformOf(url) {
  if (/(^|[/.])tiktok\.com\//i.test(url)) return 'tiktok';
  if (/(^|[/.])instagram\.com\//i.test(url)) return 'instagram';
  if (/(^|[/.])(youtube\.com|youtu\.be)\//i.test(url)) return 'youtube';
  return null;
}
const allComments = () => {
  const seen = new Set();   // el mismo post pegado dos veces no duplica papeletas
  return posts.flatMap((p, i) => (p.comments || []).filter(c => {
    const k = c.id.startsWith('archivo-') ? i + c.id : c.platform + c.id;
    return !seen.has(k) && seen.add(k);
  }));
};
const savePosts = () => store.set('posts', posts.map(({ busy, ...p }) => p));

// ---------- posts ----------
function renderRows() {
  $('rows').replaceChildren(...posts.map((p, i) => {
    const net = p.platform || platformOf(p.url);
    let text = net ? NET[net] : 'TikTok, Instagram o YouTube', cls = '';
    if (p.busy) text = `Leyendo ${NET[net] || ''}… puede tardar unos minutos`;
    else if (p.error) { text = p.error; cls = 'bad'; }
    else if (p.comments) { text = `${NET[net]}: ${plural(p.comments.length, 'comentario', 'comentarios')}`; cls = 'good'; }
    const file = el('input', { type: 'file', accept: '.csv,.json,.txt', hidden: true, onchange: e => importFile(i, e.target.files[0]) });
    const state = el('span', { className: 'state ' + cls, role: 'status' }, text);
    return el('div', { className: 'row' },
      el('input', { type: 'url', className: 'url', value: p.url, disabled: p.busy, placeholder: 'Pega la URL del post', 'aria-label': `URL del post ${i + 1}`,
        oninput: e => {
          const had = p.comments;
          Object.assign(p, { url: e.target.value.trim(), comments: null, error: null, platform: null, truncated: false, total: null, demo: false });
          state.className = 'state';
          state.textContent = platformOf(p.url) ? NET[platformOf(p.url)] : p.url ? 'URL no reconocida' : 'TikTok, Instagram o YouTube';
          savePosts();
          if (had) { reset(); refresh(); }
        } }),
      state,
      el('span', {}, file, el('button', { type: 'button', className: 'link', disabled: p.busy, onclick: () => file.click() }, 'Usar un archivo')));
  }));
}

async function importFile(i, file) {
  if (!file) return;
  const p = posts[i], platform = platformOf(p.url);
  if (!platform) p.error = 'Pega antes la URL del post para saber de qué red es.';
  else try {
    const comments = parseCommentFile(await file.text(), platform);
    leaveDemo();
    Object.assign(p, { comments, platform, error: null, truncated: false, total: null });
  } catch (e) { p.error = e.message; }
  reset(); savePosts(); renderRows(); refresh();
}

function leaveDemo() {
  if (!demo) return;
  demo = false; store.set('demo', false);
  posts.forEach(p => { if (p.demo) Object.assign(p, { url: '', comments: null, platform: null, demo: false }); });
}

$('load').onclick = async () => {
  leaveDemo();
  const todo = posts.filter(p => p.url);
  if (!todo.length) { renderRows(); refresh(); return notice('Pega al menos una URL.'); }
  notice('');
  $('load').disabled = $('demo').disabled = true;
  reset();
  await Promise.all(todo.map(async p => {
    Object.assign(p, { busy: true, error: null, comments: null }); renderRows(); refresh();
    try {
      const r = await fetchComments({ url: p.url, limit: +$('limit').value, replies: rules().replies }, keys);
      Object.assign(p, r, { withReplies: rules().replies });
    } catch (e) { p.error = e.message; }
    p.busy = false; renderRows(); refresh();
  }));
  savePosts();
  $('load').disabled = $('demo').disabled = false;
  refresh();
};

function notice(text) { $('notice').textContent = text; $('notice').hidden = !text; }

// ---------- reglas ----------
const form = $('rules');
function rules() {
  const f = form.elements;
  return { mentions: +f.mentions.value || 0, follow: f.follow.checked, onePerPerson: f.onePerPerson.checked,
    replies: f.replies.checked, words: f.words.value, until: f.until.value, exclude: f.exclude.value };
}
for (const [k, v] of Object.entries(store.get('rules', {}))) {
  const f = form.elements[k]; if (f) f.type === 'checkbox' ? f.checked = v : f.value = v;
}
form.addEventListener('submit', e => e.preventDefault());
form.addEventListener('input', e => { if (e.target.type === 'file') return; store.set('rules', rules()); reset(); refresh(); });

function renderFollow() {
  $('followBox').hidden = !rules().follow;
  $('followLists').replaceChildren(...Object.entries(NET).map(([k, name]) => {
    const file = el('input', { type: 'file', accept: '.json,.txt,.csv', multiple: true, hidden: true, onchange: async e => {
      const set = new Set();
      for (const f of e.target.files) for (const u of parseFollowers(await f.text())) set.add(u);
      if (!set.size) return notice(`No encuentro seguidores en ese archivo de ${name}.`);
      followers[k] = set; saveFollowers();
    } });
    return el('div', { className: 'item' }, el('span', {}, followers[k] ? `${name}: ${num(followers[k].size)} seguidores` : name), file,
      followers[k] ? el('button', { type: 'button', className: 'link', onclick: () => { delete followers[k]; saveFollowers(); } }, 'Quitar lista')
        : el('button', { type: 'button', className: 'link', onclick: () => file.click() }, 'Subir lista'));
  }));
}
function saveFollowers() {
  store.set('followers', Object.fromEntries(Object.entries(followers).map(([k, v]) => [k, [...v]])));
  notice(''); reset(); refresh();
}

// ---------- sorteo ----------
function reset() { winner = null; confirmed = false; rejected = new Map(); }

function refresh() {
  const r = rules(), all = allComments();
  checked = applyRules(all, r, followers);
  valid = checked.filter(x => !x.reason).map(x => x.comment);
  pool = buildPool(valid, r.onePerPerson, new Set(rejected.keys()));
  topics = findTopics($('topicScope').value === 'all' ? all : valid, topicEdits);
  shown = 100;
  renderFollow(); renderDraw(); renderTopics(); renderList(); renderWarnings(r);
}

function renderWarnings(r) {
  const msgs = [];
  if (demo) msgs.push('Estás viendo comentarios inventados de ejemplo.');
  const failed = posts.filter(p => p.url && p.error);
  if (failed.length) msgs.push(`${plural(failed.length, 'post no se ha podido leer y no entra', 'posts no se han podido leer y no entran')} en el sorteo.`);
  const cut = posts.filter(p => p.truncated);
  if (cut.length) msgs.push(`Se ha llegado al máximo en ${cut.map(p => NET[p.platform]).join(' y ')}: faltan comentarios por leer. Sube el máximo y vuelve a leer antes de sortear.`);
  for (const p of posts) if (!p.truncated && p.total && p.comments && r.replies && p.comments.length < p.total * 0.9)
    msgs.push(`${NET[p.platform]} indica ${num(p.total)} comentarios y se han podido leer ${num(p.comments.length)}.`);
  if (r.replies && posts.some(p => p.comments && p.withReplies === false)) msgs.push('Vuelve a leer los comentarios para incluir las respuestas.');
  notice(msgs.join(' '));
}

function renderDraw() {
  $('poolCount').textContent = num(pool.length);
  $('poolLabel').textContent = pool.length === 1 ? 'participación' : 'participaciones';
  const total = checked.length, reasons = {};
  for (const x of checked) if (x.reason) reasons[x.reason] = (reasons[x.reason] || 0) + 1;
  const people = new Set(valid.map(userKey)).size;
  $('funnel').replaceChildren(...(total ? [`${plural(total, 'comentario leído', 'comentarios leídos')}`,
    ...Object.entries(reasons).map(([k, n]) => `${k}: ${num(n)}`),
    `${plural(valid.length, 'válido', 'válidos')} de ${plural(people, 'persona', 'personas')}`,
    rejected.size ? `${plural(rejected.size, 'persona descartada', 'personas descartadas')} tras el sorteo` : null]
    .filter(Boolean).map(t => el('span', {}, t)) : []));
  const busy = posts.some(p => p.busy);
  $('readyCount').textContent = num(pool.length);
  $('readyLabel').textContent = pool.length === 1 ? 'participación' : 'participaciones';
  $('readyWhy').textContent = busy ? 'Leyendo comentarios…' : !total ? 'Pega tus URLs y lee los comentarios para empezar.'
    : !pool.length ? 'Nadie cumple las reglas. Prueba a quitar alguna.' : 'Revisa los datos y pasa a la pantalla de sorteo cuando vayas a grabar.';
  $('prepare').disabled = busy || !pool.length;
  $('back').hidden = !winner;
  document.body.dataset.view = stage ? 'stage' : 'setup';
  document.body.dataset.drawn = !!winner;
  if (spinning) return;
  const body = $('ticketBody');
  if (!winner) {
    body.replaceChildren(pool.length ? el('button', { type: 'button', className: 'primary big', onclick: draw }, 'Ver ganador')
      : el('p', {}, 'No quedan más participantes que cumplan las reglas.'));
    return;
  }
  const c = winner, needs = rules().follow && !followers[c.platform] && !confirmed;
  body.replaceChildren(
    el('p', { className: 'meta' }, needs ? 'Comprueba que te sigue antes de anunciarlo' : 'Gana el sorteo'),
    el('p', { className: 'name' }, '@' + c.user),
    el('p', { className: 'quote' }, `«${c.text}»`),
    el('p', { className: 'meta' }, el('b', {}, '@' + c.user), ' en ' + NET[c.platform] + (c.date ? `, ${new Date(c.date).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}` : '') + '. ',
      demo ? null : el('a', { href: c.profile, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir su perfil')),
    el('div', { className: 'actions' }, ...(needs ? [
      el('button', { type: 'button', className: 'primary', onclick: () => { confirmed = true; renderDraw(); } }, 'Sí, me sigue'),
      el('button', { type: 'button', className: 'quiet', onclick: () => redraw('no te sigue') }, 'No me sigue, sacar otro')] : [
      el('button', { type: 'button', className: 'primary', onclick: copyResult }, 'Copiar resultado'),
      el('button', { type: 'button', className: 'quiet', onclick: () => redraw('descartado a mano') }, 'Descartar y sacar otro')])));
}

// ---------- pantalla de sorteo ----------
function setStage(on) {
  stage = on;
  $('search').value = ''; $('show').value = on ? 'ok' : 'all';
  if (on) renderSummary();
  refresh();
  scrollTo(0, 0);
}
function renderSummary() {
  const r = rules(), or = new Intl.ListFormat('es', { type: 'disjunction' }), and = new Intl.ListFormat('es');
  const words = r.words.split(',').map(w => w.trim()).filter(Boolean);
  const out = r.exclude.split(/[\s,;]+/).map(u => u.replace(/^@/, '')).filter(Boolean);
  const nets = [...new Set(posts.filter(p => p.comments).map(p => NET[p.platform]))];
  $('summary').replaceChildren(...[
    `Comentar en ${and.format(nets)}`,
    r.follow ? 'Seguir la cuenta' : null,
    r.mentions ? `Etiquetar al menos a ${plural(r.mentions, 'persona', 'personas')}` : null,
    words.length ? `Incluir ${or.format(words.map(w => `«${w}»`))}` : null,
    r.until ? `Comentar antes del ${new Date(r.until).toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' })}` : null,
    r.onePerPerson ? 'Una participación por persona' : 'Cada comentario válido es una participación',
    r.replies ? 'Las respuestas también cuentan' : null,
    out.length ? `No participa${out.length > 1 ? 'n' : ''} ${and.format(out.map(u => '@' + u))}` : null,
    demo ? 'Datos de ejemplo' : null,
  ].filter(Boolean).map(t => el('li', {}, t)));
}
$('prepare').onclick = () => { reset(); setStage(true); };
$('back').onclick = () => setStage(true);
$('edit').onclick = () => setStage(false);

async function draw() {
  if (spinning || !pool.length) return;
  const chosen = pool[randomIndex(pool.length)], from = pool.length;   // el resultado se decide aquí; lo demás es animación
  spinning = true;
  lock(true);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const name = el('p', { className: 'name', 'aria-hidden': 'true' });
    $('ticketBody').replaceChildren(name);
    for (let d = 45; d < 330; d *= 1.13) {
      name.textContent = '@' + pool[randomIndex(pool.length)].user;
      await new Promise(r => setTimeout(r, d));
    }
  }
  spinning = false; confirmed = false;
  winner = { ...chosen, from, at: new Date() };
  lock(false);
  renderDraw();
  renderTopics();
}
function lock(on) {   // nada puede cambiar las papeletas a mitad del sorteo
  document.querySelectorAll('.posts, .rules, #edit').forEach(e => e.inert = on);
  document.body.dataset.spinning = on;
}
function redraw(why) {
  rejected.set(userKey(winner), { user: winner.user, why });
  winner = null; refresh();
  if (pool.length) draw();
}
async function copyResult(e) {
  const b = e.target, r = rules(), c = winner;
  const lines = [`Ganador: @${c.user} (${NET[c.platform]})`, `Comentario: «${c.text}»`,
    `Sorteado el ${c.at.toLocaleString('es-ES')} entre ${plural(c.from, 'participación', 'participaciones')}`,
    r.mentions ? `Mínimo de personas etiquetadas: ${r.mentions}` : null, r.follow ? 'Había que seguir la cuenta' : null,
    r.words.trim() ? `Palabras pedidas: ${r.words}` : null, r.until ? `Plazo: ${new Date(r.until).toLocaleString('es-ES')}` : null,
    rejected.size ? `Descartados antes: ${[...rejected.values()].map(x => `@${x.user} (${x.why})`).join(', ')}` : null,
    demo ? 'DATOS DE EJEMPLO' : null];
  try { await navigator.clipboard.writeText(lines.filter(Boolean).join('\n')); b.textContent = 'Resultado copiado'; }
  catch { b.textContent = 'No se ha podido copiar'; }
}

// ---------- temas ----------
function renderTopics() {
  const box = $('topics');
  const edited = topicEdits.merges.length || topicEdits.ignored.length;
  const undo = edited ? el('button', { type: 'button', className: 'link', onclick: () => setEdits({ merges: [], ignored: [] }), id: 'undoTopics' }, 'Deshacer uniones y temas ocultos') : null;
  if (!topics.length) {
    box.replaceChildren(el('p', { className: 'empty' }, checked.length ? 'No hay ningún tema en estos comentarios.' : 'Aquí verás qué te pide más tu comunidad.'), undo || '');
    return;
  }
  const max = topics[0].count, ties = topics.filter(t => t.count === max);
  const merge = el('button', { type: 'button', className: 'quiet', disabled: true, onclick: () => {
    const sel = picked(), groups = sel.map(t => t.group).flat();
    setEdits({ ...topicEdits, merges: [...topicEdits.merges.filter(g => !g.some(k => groups.includes(k))), groups] });
  } }, 'Unir marcados');
  const hide = el('button', { type: 'button', className: 'quiet', disabled: true, onclick: () => {
    const groups = picked().map(t => t.group).flat();
    setEdits({ merges: topicEdits.merges.filter(g => !g.some(k => groups.includes(k))), ignored: [...topicEdits.ignored, ...groups] });
  } }, 'Ocultar marcados');
  const picked = () => [...box.querySelectorAll('input:checked')].map(i => topics.find(t => t.key === i.value));
  const rows = topics.slice(0, topicsShown).map((t, i) => el('div', { className: 'topic', title: `${t.label}: ${plural(t.count, 'persona', 'personas')}` },
    el('input', { type: 'checkbox', className: 'setup-only', id: 'topic' + i, value: t.key, onchange: () => { const n = picked().length; merge.disabled = n < 2; hide.disabled = !n; } }),
    el('label', { htmlFor: 'topic' + i }, t.label, t.merged && t.merged.length > 1 ? el('small', {}, 'con ' + t.merged.slice(1).join(', ')) : null),
    el('div', { className: 'track' }, el('span', { className: 'bar', style: `width:calc((100% - 48px) * ${t.count / max})` }), num(t.count)),
    el('button', { type: 'button', className: 'link', onclick: () => {
      $('search').value = t.label; $('show').value = 'all'; shown = 100; renderList(); $('h-list').scrollIntoView({ block: 'start' });
    } }, 'Ver')));
  box.replaceChildren(
    el('p', { className: 'topline' }, el('b', {}, ties.length > 1 ? `Empate: ${ties.slice(0, 3).map(t => t.label).join(', ')}${ties.length > 3 ? '…' : ''}` : ties[0].label), el('br'),
      `${plural(max, 'persona lo menciona', 'personas lo mencionan')}. Cada persona cuenta una vez por tema.`),
    ...rows,
    el('div', { className: 'actions topic-actions' }, merge, hide,
      topics.length > topicsShown ? el('button', { type: 'button', className: 'link', onclick: () => { topicsShown += 20; renderTopics(); } }, 'Ver más temas') : null, undo));
}
function setEdits(e) { topicEdits = e; store.set('topicEdits', e); refresh(); }
$('topicScope').onchange = refresh;

// ---------- lista ----------
const plain = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function renderList() {
  const q = plain($('search').value.trim()), show = $('show').value;
  const rows = checked.filter(x => (show === 'all' || (show === 'ok') === !x.reason) && (!q || plain(x.comment.user + ' ' + x.comment.text).includes(q)));
  $('list').replaceChildren(...(rows.length ? rows.slice(0, shown).map(({ comment: c, reason }) => el('div', { className: 'c' },
    el('b', {}, '@' + c.user, el('small', {}, NET[c.platform])), el('p', {}, c.text),
    el('span', { className: 'tag' + (reason ? ' no' : '') }, reason || 'Válido')))
    : [el('p', { className: 'empty' }, checked.length ? 'Ningún comentario coincide con la búsqueda.' : 'Todavía no hay comentarios.')]),
    rows.length > shown ? el('button', { type: 'button', className: 'link', onclick: () => { shown += 200; renderList(); } }, `Ver más (quedan ${num(rows.length - shown)})`) : '');
}
$('search').oninput = $('show').onchange = () => { shown = 100; renderList(); };

// ---------- conexiones ----------
function renderKeys() {
  document.querySelectorAll('[data-state]').forEach(e => e.textContent = keys[e.dataset.state] ? '(conectado)' : '');
  for (const k of ['youtube', 'apify', 'instagram']) $('keysForm').elements[k].placeholder = keys[k] ? 'Escribe otra para cambiarla' : 'Pega aquí la clave';
  $('dropKeys').hidden = !Object.keys(keys).length;
}
$('openKeys').onclick = () => { $('keysError').textContent = ''; $('keysForm').reset(); $('keys').showModal(); };
$('dropKeys').onclick = () => { keys = {}; localStorage.removeItem('sorteo.claves'); renderKeys(); };
$('keysForm').addEventListener('submit', e => {
  if (e.submitter?.value === 'cancel') return;
  e.preventDefault();
  const body = Object.fromEntries([...new FormData(e.target)].map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
  const next = { ...keys, ...body };
  try { localStorage.setItem('sorteo.claves', JSON.stringify(next)); }
  catch { $('keysError').textContent = 'El navegador no deja guardar las claves. Revisa si estás en una ventana privada.'; return; }
  keys = next; renderKeys(); $('keysForm').reset(); $('keys').close();
});

// ---------- ejemplo ----------
$('demo').onclick = () => {
  const names = 'lucia,marcos,nerea,hugo,alba,dani,sara,ivan,carla,pablo,noa,adri,irene,leo,marta,joel,ainhoa,raul,eva,nico'.split(',');
  const ideas = [['un dragón articulado', 6], ['dragones', 2], ['Baby Yoda', 5], ['un porta mandos', 3], ['la espada de Zelda', 3], ['un pulpo', 2], ['Pikachu', 2], ['maceta de Groot', 2]].flatMap(([t, n]) => Array(n).fill(t));
  const say = [t => `Quiero ${t}!! 🔥`, t => `${t} porfa 🙏`, t => `Imprime ${t}`, t => `Yo voto por ${t}, sigo la cuenta`, t => t];
  demo = true; store.set('demo', true);
  ['tiktok', 'instagram', 'youtube'].forEach((platform, p) => {
    const comments = Array.from({ length: 45 }, (_, i) => {
      const at = names.slice((i * 3) % 17).slice(0, i % 4).map(n => ` @${n}_amigo`).join('');
      return { id: `demo-${p}-${i}`, platform, user: `${names[(i * 7 + p) % 20]}_ejemplo${i % 40}`, text: say[(i + p) % 5](ideas[(i * 11 + p * 4) % ideas.length]) + at,
        date: new Date(Date.now() - (i + 1) * 36e5).toISOString(), likes: 0, reply: i % 15 === 14, owner: false, profile: '' };
    });
    Object.assign(posts[p], { url: '', comments, platform, error: null, demo: true, truncated: false, total: null, withReplies: true });
  });
  reset(); savePosts(); renderRows(); refresh();
};

renderRows(); refresh();
renderKeys();
