// Lee los comentarios de cada red directamente desde el navegador. Las claves no salen de aquí salvo hacia su propia API.
const HARD_LIMIT = 20000;
const params = o => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null)).toString();

async function api(url, service, { body, headers = {} } = {}) {
  let r;
  try {
    r = await fetch(url, { method: body ? 'POST' : 'GET', referrerPolicy: 'no-referrer', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json', ...headers } : headers, body: body && JSON.stringify(body) });
  } catch { throw new Error(`No se ha podido conectar con ${service}. Revisa tu conexión.`); }
  const data = await r.json().catch(() => null);
  if (r.ok && data) return data;
  const err = data?.error || {}, reason = err.errors?.[0]?.reason;
  if (reason === 'commentsDisabled') throw new Error('Este vídeo tiene los comentarios desactivados.');
  if (reason === 'quotaExceeded') throw new Error('Has agotado la cuota diaria gratuita de YouTube. Se renueva mañana.');
  if (r.status === 401) throw new Error(`${service} no acepta la clave. Revísala en Conexiones.`);
  throw new Error(`${service} ha respondido con un error: ${String(err.message || 'HTTP ' + r.status).replace(/<[^>]+>/g, '')}`);
}

// ---------- URLs ----------
export function parsePost(raw) {
  const bad = new Error('Esta URL no parece un post de TikTok, Instagram o YouTube.');
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : 'https://' + raw.trim()); } catch { throw bad; }
  const on = d => u.hostname === d || u.hostname.endsWith('.' + d);
  const video = id => /^[\w-]{11}$/.test(id || '') ? { platform: 'youtube', id } : null;
  let m, found = null;
  if (on('youtu.be')) found = video(u.pathname.split('/')[1]);
  else if (on('youtube.com')) found = video(u.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{11})(?:\/|$)/)?.[1] || u.searchParams.get('v'));
  else if (on('instagram.com')) { if ((m = u.pathname.match(/\/(?:p|reel|reels|tv)\/([\w-]+)/))) found = { platform: 'instagram', id: m[1] }; }
  else if (on('tiktok.com')) {
    if (['vm.tiktok.com', 'vt.tiktok.com'].includes(u.hostname) || u.pathname.startsWith('/t/'))
      throw new Error('Este es un enlace corto de TikTok. Ábrelo en el navegador y pega aquí la dirección larga.');
    if ((m = u.pathname.match(/\/@([^/]*)\/(?:video|photo)\/(\d+)/))) found = { platform: 'tiktok', id: m[2], owner: m[1] };
  }
  if (!found) throw bad;
  return found;
}

const PROFILE = { tiktok: u => 'https://www.tiktok.com/@' + u, instagram: u => `https://www.instagram.com/${u}/`, youtube: u => 'https://www.youtube.com/@' + u };
function comment(platform, id, user, text, date, likes, reply = false, owner = false, profile = null) {
  user = String(user || '').replace(/^@+/, '');
  return { id: String(id), platform, user, text: text || '', date: date || null, likes: likes || 0, reply, owner,
    profile: profile || PROFILE[platform](encodeURIComponent(user)) };
}

// ---------- YouTube ----------
async function youtube(id, limit, replies, key) {
  const yt = (path, q) => api(`https://www.googleapis.com/youtube/v3/${path}?${params(q)}`, 'YouTube', { headers: { 'X-Goog-Api-Key': key } });
  const video = (await yt('videos', { part: 'snippet,statistics', id })).items?.[0];
  if (!video) throw new Error('YouTube no encuentra este vídeo. ¿Es privado?');
  const convert = (c, reply) => {
    const s = c.snippet, author = s.authorChannelId?.value;
    return comment('youtube', c.id, s.authorDisplayName, s.textOriginal || s.textDisplay, s.publishedAt, s.likeCount, reply,
      author === video.snippet.channelId, author ? 'https://www.youtube.com/channel/' + author : null);
  };
  const out = [];
  let page;
  do {
    const data = await yt('commentThreads', { part: replies ? 'snippet,replies' : 'snippet', videoId: id, maxResults: 100, order: 'time', textFormat: 'plainText', pageToken: page });
    for (const th of data.items || []) {
      out.push(convert(th.snippet.topLevelComment, false));
      const count = th.snippet.totalReplyCount || 0;
      if (!replies || !count) continue;
      let list = th.replies?.comments || [];
      if (count > list.length) {   // el hilo solo trae unas pocas respuestas
        list = [];
        let rp;
        do {
          const d = await yt('comments', { part: 'snippet', parentId: th.id, maxResults: 100, textFormat: 'plainText', pageToken: rp });
          list.push(...d.items || []); rp = d.nextPageToken;
        } while (rp);
      }
      out.push(...list.map(c => convert(c, true)));
    }
    page = data.nextPageToken;
  } while (page && out.length < limit);
  return { comments: out.slice(0, limit), total: +video.statistics?.commentCount || null, truncated: !!page || out.length > limit };
}

// ---------- Instagram oficial (solo posts propios) ----------
async function instagramOfficial(code, limit, replies, token) {
  const root = 'https://graph.instagram.com/v27.0/';
  const ig = url => {
    if (!url.startsWith('https://graph.instagram.com/')) throw new Error('Respuesta inesperada de Instagram.');
    return api(url, 'Instagram');
  };
  const me = (await ig(root + 'me?' + params({ fields: 'username', access_token: token }))).username;
  let url = root + 'me/media?' + params({ fields: 'id,permalink,comments_count', limit: 100, access_token: token }), media;
  while (url && !media) {
    const d = await ig(url);
    media = (d.data || []).find(m => ((m.permalink || '') + '/').includes(`/${code}/`));
    url = d.paging?.next;
  }
  if (!media) return null;
  const convert = (c, reply) => {
    const user = c.username || c.from?.username;
    return comment('instagram', c.id, user, c.text, c.timestamp, c.like_count, reply, !!user && user === me);
  };
  const base = 'id,text,username,timestamp,like_count', out = [];
  url = `${root}${media.id}/comments?` + params({ fields: replies ? `${base},replies{${base}}` : base, limit: 50, access_token: token });
  while (url && out.length < limit) {
    const d = await ig(url);
    for (const c of d.data || []) {
      out.push(convert(c, false));
      for (let rep = c.replies; rep; rep = rep.paging?.next ? await ig(rep.paging.next) : null) out.push(...(rep.data || []).map(r => convert(r, true)));
    }
    url = d.paging?.next;
  }
  const hint = 'Revisa que tu token tenga el permiso instagram_business_manage_comments.';
  if (!out.length && media.comments_count) throw new Error(`Instagram dice que hay ${media.comments_count} comentarios pero no los entrega. ${hint}`);
  if (out.length && !out.some(c => c.user)) throw new Error(`Instagram no entrega los nombres de usuario. ${hint}`);
  return { comments: out.slice(0, limit), total: media.comments_count ?? null, truncated: !!url || out.length > limit };
}

// ---------- Apify (TikTok e Instagram) ----------
async function apify(actor, body, token) {
  const root = 'https://api.apify.com/v2/', headers = { Authorization: 'Bearer ' + token };
  let run = (await api(`${root}acts/${actor}/runs`, 'Apify', { body, headers })).data;
  const deadline = Date.now() + 15 * 60e3;
  while (['READY', 'RUNNING', 'TIMING-OUT', 'ABORTING'].includes(run.status)) {
    if (Date.now() > deadline) throw new Error('Apify tarda demasiado. Mira la ejecución en tu panel de Apify antes de repetirla.');
    run = (await api(`${root}actor-runs/${run.id}?waitForFinish=30`, 'Apify', { headers })).data;
  }
  if (run.status !== 'SUCCEEDED') throw new Error(`Apify no ha podido terminar la lectura (${run.status}). Puede que se haya acabado tu crédito.`);
  const items = [];
  for (let page; !page || page.length === 5000;) {
    page = await api(`${root}datasets/${run.defaultDatasetId}/items?clean=true&limit=5000&offset=${items.length}`, 'Apify', { headers });
    items.push(...page);
  }
  return items;
}
function apifyResult(items, comments, limit) {
  const err = !comments.length && items.find(i => i.error || i.errorCode);
  if (err) throw new Error(`No se han podido leer los comentarios: ${err.errorDescription || err.error || err.errorCode}`);
  return { comments, total: null, truncated: comments.length >= limit };
}
async function tiktok(id, owner, limit, replies, token) {
  const items = await apify('clockworks~tiktok-comments-scraper',
    { postURLs: [`https://www.tiktok.com/@${owner}/video/${id}`], commentsPerPost: limit, maxRepliesPerComment: replies ? 100 : 0 }, token);
  return apifyResult(items, items.filter(i => i.uniqueId && i.cid).map(i => comment('tiktok', i.cid, i.uniqueId, i.text, i.createTimeISO, i.diggCount,
    !!i.repliesToId, !!owner && String(i.uniqueId).toLowerCase() === owner.toLowerCase())), limit);
}
async function instagramApify(code, limit, replies, token) {
  const items = await apify('apify~instagram-comment-scraper',
    { directUrls: [`https://www.instagram.com/p/${code}/`], resultsLimit: limit, ...(replies && { includeNestedComments: true }) }, token);
  const one = (i, reply) => comment('instagram', i.id, i.ownerUsername, i.text, i.timestamp, i.likesCount, reply);
  return apifyResult(items, items.filter(i => i.ownerUsername).flatMap(i => [one(i, !!(i.parentCommentId || i.repliedToCommentId)),
    ...(replies ? i.replies || [] : []).filter(r => r.ownerUsername).map(r => one(r, true))]), limit);
}

export async function fetchComments({ url, limit, replies }, keys) {
  const { platform, id, owner } = parsePost(url || '');
  limit = Math.max(1, Math.min(Math.trunc(limit) || 1000, HARD_LIMIT));
  let res = null;
  if (platform === 'youtube') {
    if (!keys.youtube) throw new Error('Falta la clave de YouTube. Añádela en Conexiones.');
    res = await youtube(id, limit, replies, keys.youtube);
  } else if (platform === 'tiktok') {
    if (!keys.apify) throw new Error('Falta la clave de Apify para leer TikTok. Añádela en Conexiones.');
    res = await tiktok(id, owner, limit, replies, keys.apify);
  } else {
    if (keys.instagram) res = await instagramOfficial(id, limit, replies, keys.instagram);
    if (!res && !keys.apify) throw new Error(keys.instagram ? 'Este post no está en la cuenta de Instagram conectada.' : 'Falta conectar Instagram. Añade tu clave en Conexiones.');
    res ||= await instagramApify(id, limit, replies, keys.apify);
  }
  return { ...res, platform, comments: [...new Map(res.comments.map(c => [c.id, c])).values()] };
}
