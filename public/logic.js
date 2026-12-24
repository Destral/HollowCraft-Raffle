// Reglas, sorteo y análisis de temas. Sin interfaz: todo son funciones puras.

export const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const userKey = c => c.platform + ':' + c.user.toLowerCase();

const MENTION = /(?<![\p{L}\p{N}_.])@([\p{L}\p{N}_][\p{L}\p{N}_.\-·]*)/gu;

/** Cuántas personas distintas etiqueta un comentario (sin contarse a uno mismo). */
export function countMentions(c) {
  const seen = new Set();
  for (const m of c.text.matchAll(MENTION)) {
    let name = m[1].toLowerCase().replace(/[.\-·]+$/, '');
    if (!name || name === c.user.toLowerCase()) continue;
    // TikTok muestra el nombre visible ("@María López"): se mira también la palabra
    // siguiente para no confundir a dos personas con el mismo nombre de pila.
    if (c.platform === 'tiktok') {
      const next = c.text.slice(m.index + m[0].length).match(/^ ([\p{L}\p{N}_.]+)/u);
      if (next) name += ' ' + next[1].toLowerCase();
    }
    seen.add(name);
  }
  return seen.size;
}

const names = s => (s || '').split(/[\s,;]+/).map(x => x.replace(/^@/, '').toLowerCase()).filter(Boolean);

/**
 * Aplica las reglas. Devuelve cada comentario con su motivo de descarte (null = válido).
 * followers: { plataforma: Set de usuarios en minúsculas }
 */
export function applyRules(comments, rules, followers = {}) {
  const excluded = new Set(names(rules.exclude));
  const words = (rules.words || '').split(',').map(w => fold(w.trim())).filter(Boolean);
  const until = rules.until ? new Date(rules.until).getTime() : null;
  return comments.map(c => {
    let reason = null;
    if (c.owner || excluded.has(c.user.toLowerCase())) reason = 'Cuenta excluida';
    else if (c.reply && !rules.replies) reason = 'Es una respuesta';
    else if (until && !c.date) reason = 'Sin fecha';
    else if (until && new Date(c.date).getTime() > until) reason = 'Fuera de plazo';
    else if (countMentions(c) < rules.mentions) reason = 'Faltan etiquetas';
    else if (words.length && !words.some(w => fold(c.text).includes(w))) reason = 'Sin la palabra pedida';
    else if (rules.follow && followers[c.platform] && !followers[c.platform].has(c.user.toLowerCase())) reason = 'No te sigue';
    return { comment: c, reason };
  });
}

/** Papeletas del sorteo: una por persona, o una por comentario válido. */
export function buildPool(valid, onePerPerson, rejected = new Set()) {
  const pool = [], seen = new Set();
  for (const c of valid) {
    const k = userKey(c);
    if (rejected.has(k) || (onePerPerson && seen.has(k))) continue;
    seen.add(k);
    pool.push(c);
  }
  return pool;
}

/** Índice al azar sin sesgo, con el generador criptográfico del navegador. */
export function randomIndex(n) {
  const max = Math.floor(2 ** 32 / n) * n, buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= max);
  return buf[0] % n;
}

// ---------- temas ----------

const STOP = new Set(fold(`
a al algo alguien algun alguna algunas alguno algunos ahi ahora alla alli and antes aqui asi aun aunque bien cada casi como con contra
cual cuales cualquier cuando cuanto de del desde donde dos e el ella ellas ellos en entre era eran eres es esa esas ese eso esos esta
estan estar estas este esto estos estoy fue fueron ha haber habia han has hasta hay he hoy i igual jaja jajaja jajajaja k la las le les lo los mas me
mejor menos mi mia mio mis mismo mucha muchas mucho muchisimas muchisimo muchos muy nada ni no nos nosotros nuestra nuestro o os otra otras otro otros para pero poco por porque pq
pues que q quien se sea ser si sin sobre solo son soy su sus tal tambien tan tanto te teneis tenemos tener tengo ti tiene tienen
toda todas todo todos tu tus tuyo un una unas uno unos va vais vamos van vas ver vez vosotros voy vuestra vuestro xd xq y ya yo
the an of to in is it for on this that you your my me i we be so or are do can would like love please pls make print want one
quiero quisiera querria quieres gustaria gusta gustan encanta encantan encantaria molaria mola molan necesito pido propongo voto sugiero
imprime imprimes imprimid imprimir imprimas imprimais imprimelo impresion impreso impresa haz hazme haced hacer hagas hagais haces hace hacedme podrias podriais puedes podeis puede
seria estaria favor porfa porfavor porfi plis plz gracias hola buenas saludos sorteo sorteos participo participar participando suerte ganar gano ganador comentario comentarios
video videos post perfil cuenta cuentas sigo siguiendo seguidor seguidora crack genial guapo guapa chulo chula brutal increible top amigo amigos tio bro ojala siempre creo digo idea
`).split(/\s+/).filter(Boolean));
const INNER = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'of', 'the', 'y', 'al', 'a']); // "dragón de komodo"

/** Trocea en frases y palabras; la puntuación corta las frases. */
function tokens(text) {
  return text.replace(/https?:\/\/\S+/g, ' | ').replace(MENTION, ' | ')
    .replace(/#/g, ' ').split(/[^\p{L}\p{N}\s'’\-]+/u)
    .map(part => (part.match(/[\p{L}\p{N}]+/gu) || []).map(raw => ({ raw: raw.toLowerCase(), key: fold(raw) })));
}

/**
 * Temas más repetidos. Cada persona cuenta una vez por tema.
 * merges: [[clave, clave…]] grupos unidos a mano · ignored: claves que no cuentan
 */
export function findTopics(comments, { merges = [], ignored = [] } = {}) {
  const parsed = comments.map(c => ({ c, parts: tokens(c.text) }));
  const vocab = new Set(parsed.flatMap(p => p.parts.flat().map(t => t.key)));
  // plural -> singular, solo si alguien ha escrito el singular
  const single = k => {
    if (k.length >= 4 && k.endsWith('s')) {
      if (vocab.has(k.slice(0, -1))) return k.slice(0, -1);
      if (k.endsWith('es') && k.length >= 5 && vocab.has(k.slice(0, -2))) return k.slice(0, -2);
    }
    return k;
  };
  const skip = new Set(ignored);   // una palabra oculta deja de contar; una frase oculta solo no se muestra
  const isStop = k => STOP.has(k) || skip.has(k) || k.length < 2 || /^\d+$/.test(k) || /^(ja|je|ha){2,}/.test(k);
  const found = new Map();
  const add = (key, label, c) => {
    let t = found.get(key);
    if (!t) found.set(key, t = { key, labels: new Map(), users: new Set() });
    t.labels.set(label, (t.labels.get(label) || 0) + 1);
    t.users.add(userKey(c));
  };
  for (const { c, parts } of parsed) for (const part of parts) {
    const t = part.map(x => ({ ...x, key: single(x.key) }));
    for (let i = 0; i < t.length; i++) {
      if (isStop(t[i].key) || STOP.has(part[i].key)) continue;
      add(t[i].key, t[i].raw, c);
      for (let j = i + 1; j < Math.min(i + 4, t.length); j++) {
        if (isStop(t[j].key)) { if (INNER.has(t[j].key)) continue; else break; }
        const slice = t.slice(i, j + 1);
        if (slice.length - slice.filter(x => INNER.has(x.key)).length > 3) break;
        add(slice.map(x => x.key).join(' '), slice.map(x => x.raw).join(' '), c);
      }
    }
  }
  const label = t => [...t.labels].sort((a, b) => b[1] - a[1])[0][0];
  // Una palabra suelta se oculta si casi siempre va dentro de una frase ("yoda" en "baby yoda"),
  // y una frase se oculta si solo la ha escrito una persona.
  const all = [...found.values()];
  const byLen = all.filter(t => t.key.includes(' ') && t.users.size >= 2)
    .sort((a, b) => b.key.length - a.key.length);
  const hidden = new Set();
  for (const phrase of byLen) {
    if (hidden.has(phrase.key)) continue;
    const words = phrase.key.split(' ');
    for (let i = 0; i < words.length; i++) for (let j = i + 1; j <= words.length; j++) {
      const k = words.slice(i, j).join(' '), part = found.get(k);
      if (k !== phrase.key && part && phrase.users.size >= part.users.size * 0.9) hidden.add(k);
    }
  }
  const out = [];
  for (const group of merges) {
    const members = group.map(k => found.get(k)).filter(Boolean);
    if (!members.length) continue;
    members.sort((a, b) => b.users.size - a.users.size);
    out.push({ key: members[0].key, label: label(members[0]), merged: members.map(label), group,
      users: new Set(members.flatMap(m => [...m.users])) });
    group.forEach(k => found.delete(k));
  }
  for (const t of found.values()) {
    if (hidden.has(t.key) || skip.has(t.key) || (t.key.includes(' ') && t.users.size < 2)) continue;
    out.push({ key: t.key, label: label(t), merged: null, group: [t.key], users: t.users });
  }
  return out.map(t => ({ ...t, count: t.users.size }))
    .sort((a, b) => b.count - a.count || b.key.split(' ').length - a.key.split(' ').length || a.key.localeCompare(b.key));
}

// ---------- archivos ----------

/** Lista de seguidores desde la exportación de Instagram/TikTok (JSON), o TXT/CSV con un usuario por línea. */
export function parseFollowers(text) {
  const out = new Set();
  const put = v => { const u = String(v || '').trim().replace(/^@/, '').toLowerCase(); if (/^[\p{L}\p{N}_.\-]+$/u.test(u)) out.add(u); };
  let data;
  try { data = JSON.parse(text); } catch { /* no es JSON */ }
  if (data && typeof data === 'object') {
    const walk = (n, inside) => {
      if (Array.isArray(n)) {
        n.forEach(x => typeof x === 'string' ? inside && put(x) : walk(x, inside));
      } else if (n && typeof n === 'object') {
        if (Array.isArray(n.string_list_data)) {
          n.string_list_data.forEach(s => put(s.value || (s.href || '').split('/').filter(Boolean).pop()));
          return;
        }
        if (inside && (n.UserName || n.username)) put(n.UserName || n.username);
        for (const [k, v] of Object.entries(n)) if (!/following/i.test(k)) walk(v, inside || /fans|follower/i.test(k));
      }
    };
    walk(data, Array.isArray(data));
  } else {
    const tagged = [...text.matchAll(/^\s*Username:\s*(\S+)/gim)];
    if (tagged.length) tagged.forEach(m => put(m[1]));
    else text.split(/\r?\n/).forEach(l => put(l.split(/[,;\t]/)[0].replace(/"/g, '')));
    ['username', 'usuario', 'user'].forEach(h => out.delete(h));
  }
  return out;
}

export function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const head = text.split('\n')[0];
  const sep = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (ch === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += ch;
  }
  rows.at(-1).push(cell);
  return rows.filter(r => r.some(x => x.trim()));
}

/** Comentarios desde un CSV o JSON exportado con otra herramienta. */
export function parseCommentFile(text, platform) {
  let records;
  try { const d = JSON.parse(text); records = Array.isArray(d) ? d : d.comments; } catch {
    const [head, ...rows] = parseCSV(text);
    records = rows.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), r[i]])));
  }
  if (!Array.isArray(records)) throw new Error('No encuentro comentarios en ese archivo.');
  const pick = (o, ...keys) => {
    for (const k of keys) { const f = Object.keys(o).find(x => fold(x).replace(/[\s_]/g, '') === k); if (f && o[f]) return o[f]; }
  };
  const out = records.filter(r => r && typeof r === 'object').map((r, i) => {
    const user = String(pick(r, 'uniqueid', 'ownerusername', 'username', 'usuario', 'user', 'author', 'autor', 'name', 'nombre') || '').trim().replace(/^@/, '');
    const raw = pick(r, 'createtimeiso', 'timestamp', 'date', 'fecha', 'publishedat');
    const date = raw && !isNaN(new Date(raw)) ? new Date(raw).toISOString() : null;
    return { id: 'archivo-' + i, platform, user, text: String(pick(r, 'text', 'texto', 'comment', 'comentario', 'content') || ''),
      date, likes: 0, reply: !!pick(r, 'repliestoid', 'parentcommentid'), owner: false,
      profile: { tiktok: 'https://www.tiktok.com/@', instagram: 'https://www.instagram.com/', youtube: 'https://www.youtube.com/@' }[platform] + encodeURIComponent(user) };
  }).filter(c => c.user);
  if (!out.length) throw new Error('El archivo necesita una columna de usuario y otra de texto.');
  return out;
}
