/* Banco de dados do app sem depender de ninguém: cópia completa no aparelho (localStorage)
   e sincronização com um repositório privado do GitHub da dona (um arquivo JSON por documento). */
(function (root) {
  'use strict';
  const F = root.Fin;
  const KEY = 'fin.v1';
  const API = 'https://api.github.com';
  const clone = o => o == null ? o : JSON.parse(JSON.stringify(o));
  const now = () => new Date().toISOString();
  const b64 = s => { const b = new TextEncoder().encode(s); let x = ''; for (let i = 0; i < b.length; i += 0x8000) x += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(x); };
  const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

  function create(storage) {
    const st = storage || root.localStorage;
    let state = { cfg: null, docs: {}, meta: {} };
    try { const raw = st.getItem(KEY); if (raw) state = Object.assign(state, JSON.parse(raw)); } catch (e) {}
    const subs = [], statusSubs = [];
    let status = { state: state.cfg ? 'idle' : 'local', msg: '', last: state.last || '' }, timer = null, running = null, again = false;

    const persist = () => { try { st.setItem(KEY, JSON.stringify(state)); } catch (e) { setStatus('error', 'Sem espaço para guardar neste aparelho.'); } };
    const setStatus = (s, msg) => { status = { state: s, msg: msg || '', last: state.last || '' }; statusSubs.forEach(f => f(status)); };
    const alive = d => d && !d._deleted;
    const snapDoc = p => ({ id: p.split('/').pop(), exists: alive(state.docs[p]), data: () => alive(state.docs[p]) ? clone(view(state.docs[p])) : undefined, metadata: { fromCache: false, hasPendingWrites: !!(state.meta[p] && state.meta[p].dirty) } });
    // o que a tela vê: sem marcas de exclusão dentro dos meses
    const view = d => { if (!d || !d.items) return d; const items = {}; for (const [k, v] of Object.entries(d.items)) if (v && !v._del) items[k] = v; return { ...d, items }; };
    const notify = () => { for (const s of subs) s(); };
    let nq = false;
    const notifySoon = () => { if (nq) return; nq = true; setTimeout(() => { nq = false; notify(); }, 0); };

    function write(p, data) {
      data._upd = now();
      state.docs[p] = data;
      state.meta[p] = { ...(state.meta[p] || {}), dirty: true };
      persist(); notifySoon(); schedule(2500);
    }
    const doc = p => ({
      id: p.split('/').pop(), path: p,
      get: async () => snapDoc(p),
      set: async d => write(p, clone(d)),
      update: async patch => {
        const cur = state.docs[p];
        if (!alive(cur)) throw { code: 'invalid_argument', message: 'documento não existe' };
        const next = clone(cur), t = now();
        for (const [k, v] of Object.entries(clone(patch))) {
          if (k === 'items' && v && typeof v === 'object') { next.items = next.items || {}; for (const [id, it] of Object.entries(v)) next.items[id] = it === null ? { _del: t } : { ...it, upd: it.upd || t }; }
          else if (k === 'map' && v && typeof v === 'object') { next.map = { ...(next.map || {}) }; for (const [id, x] of Object.entries(v)) { if (x == null) delete next.map[id]; else next.map[id] = x; } }
          else if (v && typeof v === 'object' && !Array.isArray(v) && next[k] && typeof next[k] === 'object') next[k] = { ...next[k], ...v };
          else next[k] = v;
        }
        write(p, next);
      },
      delete: async () => write(p, { _deleted: true }),
      onSnapshot(next) { const f = () => next(snapDoc(p)); subs.push(f); setTimeout(f, 0); return () => subs.splice(subs.indexOf(f), 1); },
    });
    const collection = c => ({
      path: c, doc: id => doc(c + '/' + id),
      onSnapshot(next) {
        const f = () => { const docs = Object.keys(state.docs).filter(k => k.startsWith(c + '/') && k.split('/').length === 2 && alive(state.docs[k])).sort().map(snapDoc); next({ docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } }); };
        subs.push(f); setTimeout(f, 0); return () => subs.splice(subs.indexOf(f), 1);
      },
    });

    // ---------- GitHub ----------
    async function gh(method, path, body) {
      const c = state.cfg;
      let r;
      try { r = await fetch(API + path, { method, headers: { Authorization: 'Bearer ' + c.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' }); }
      catch (e) { throw Object.assign(new Error('Sem internet.'), { offline: true }); }
      const txt = await r.text(); let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) {}
      if (!r.ok) { const e = new Error((j && j.message) || ('HTTP ' + r.status)); e.status = r.status; throw e; }
      return j;
    }
    const filePath = p => 'dados/' + p + '.json';
    async function pullAll() {
      const c = state.cfg;
      let tree = [];
      try { tree = (await gh('GET', `/repos/${c.repo}/git/trees/${encodeURIComponent(c.branch)}?recursive=1`)).tree || []; }
      catch (e) { if (e.status === 409 || e.status === 404) tree = []; else throw e; }
      let changed = false;
      for (const t of tree) {
        const m = /^dados\/(.+)\.json$/.exec(t.path); if (!m || t.type !== 'blob') continue;
        const p = m[1], meta = state.meta[p] || {};
        if (meta.sha === t.sha) continue;
        const blob = await gh('GET', `/repos/${c.repo}/git/blobs/${t.sha}`);
        const remote = JSON.parse(unb64(blob.content));
        const local = state.docs[p];
        const merged = meta.dirty ? F.mergeDoc(p, local, remote) : remote;
        state.docs[p] = merged;
        state.meta[p] = { sha: t.sha, dirty: !!meta.dirty && JSON.stringify(merged) !== JSON.stringify(remote) };
        changed = true;
      }
      return changed;
    }
    async function pushOne(p) {
      const c = state.cfg;
      for (let attempt = 0; attempt < 3; attempt++) {
        const meta = state.meta[p] || {};
        const content = JSON.stringify(state.docs[p], null, 1) + '\n';
        try {
          const r = await gh('PUT', `/repos/${c.repo}/contents/${filePath(p)}`, { message: 'app: ' + p, content: b64(content), branch: c.branch, ...(meta.sha ? { sha: meta.sha } : {}) });
          state.meta[p] = { sha: r.content.sha, dirty: false };
          return;
        } catch (e) {
          if (e.status !== 409 && e.status !== 422) throw e;
          // alguém (outro aparelho) mudou antes: busca, junta e tenta de novo
          const cur = await gh('GET', `/repos/${c.repo}/contents/${filePath(p)}?ref=${encodeURIComponent(c.branch)}`).catch(x => x.status === 404 ? null : Promise.reject(x));
          if (cur) { state.docs[p] = F.mergeDoc(p, state.docs[p], JSON.parse(unb64(cur.content))); state.meta[p] = { sha: cur.sha, dirty: true }; }
          else state.meta[p] = { dirty: true };
        }
      }
      throw new Error('Não consegui salvar ' + p + ' depois de 3 tentativas.');
    }
    async function syncNow() {
      if (!state.cfg) { setStatus('local'); return; }
      if (running) { again = true; return running; }
      running = (async () => {
        setStatus('syncing');
        try {
          const changed = await pullAll();
          for (const p of Object.keys(state.meta).filter(p => state.meta[p].dirty)) await pushOne(p);
          state.last = now(); persist();
          if (changed) notify();
          setStatus('synced');
        } catch (e) {
          persist();
          setStatus(e.offline ? 'offline' : 'error', e.status === 401 ? 'A chave do GitHub expirou ou foi revogada. Conecte de novo em Ajustes.' : e.status === 404 ? 'Não encontrei o repositório de dados.' : e.message);
        } finally {
          running = null;
          if (again) { again = false; schedule(500); }
        }
      })();
      return running;
    }
    function schedule(ms) { if (!state.cfg) return; clearTimeout(timer); timer = setTimeout(syncNow, ms); }

    return {
      doc, collection, syncNow, schedule,
      onStatus(f) { statusSubs.push(f); f(status); },
      status: () => status,
      config: () => state.cfg ? { repo: state.cfg.repo, branch: state.cfg.branch } : null,
      isSetup: () => !!state.cfg || !!state.localOnly,
      pending: () => Object.values(state.meta).filter(m => m.dirty).length,
      async connect(repo, token) {
        const prev = state.cfg;
        state.cfg = { repo: repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, ''), token: token.trim(), branch: 'main' };
        try {
          const info = await gh('GET', `/repos/${state.cfg.repo}`);
          if (info.permissions && !info.permissions.push) throw new Error('Essa chave não pode escrever no repositório. Dê permissão de escrita em Contents.');
          state.cfg.branch = info.default_branch || 'main';
          state.localOnly = false;
          // tudo que já está no aparelho sobe junto na primeira sincronização
          for (const p of Object.keys(state.docs)) state.meta[p] = { ...(state.meta[p] || {}), dirty: true, sha: undefined };
          persist();
        } catch (e) {
          state.cfg = prev;
          throw new Error(e.status === 401 ? 'Chave inválida.' : e.status === 404 ? 'Repositório não encontrado ou a chave não tem acesso a ele.' : e.message);
        }
        await syncNow();
        notify();
      },
      useLocal() { state.localOnly = true; persist(); setStatus('local'); notify(); },
      disconnect(wipe) { state.cfg = null; if (wipe) { state.docs = {}; state.meta = {}; state.localOnly = false; } persist(); setStatus('local'); notify(); },
      dump: () => clone(state.docs),
    };
  }
  root.GitDB = { create, _b64: b64, _unb64: unb64 };
})(this);
