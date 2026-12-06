/* Acesso ao banco de dados do artifact. Uma assinatura por coleção; escrita em fila por documento. */
(function (root) {
  'use strict';
  const F = root.Fin;
  const S = { db: null, accounts: [], months: {}, txs: [], cats: [], recs: [], budgets: {}, prefs: {}, ready: { accounts: false, tx: false, cats: false, recs: false, budgets: false, prefs: false }, error: null };
  const queues = {};
  let listener = () => {};

  function enqueue(path, fn) {
    const prev = queues[path] || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    queues[path] = next;
    return next;
  }
  function rebuildTxs() {
    const all = [];
    for (const items of Object.values(S.months)) for (const t of Object.values(items || {})) if (t && t.id) all.push(t);
    all.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (a.created < b.created ? 1 : -1)));
    S.txs = all;
  }
  const fail = e => { S.error = e; listener('error'); };

  S.init = function (db, onChange) {
    S.db = db; listener = onChange;
    db.collection('accounts').onSnapshot(snap => {
      S.accounts = snap.docs.map(d => d.data()).filter(Boolean).sort((a, b) => (a.order || 0) - (b.order || 0) || (a.name < b.name ? -1 : 1));
      if (!snap.metadata.fromCache) S.ready.accounts = true;
      listener('accounts');
    }, fail);
    db.collection('tx').onSnapshot(snap => {
      const m = {};
      for (const d of snap.docs) m[d.id] = (d.data() || {}).items || {};
      S.months = m; rebuildTxs();
      if (!snap.metadata.fromCache) S.ready.tx = true;
      listener('tx');
    }, fail);
    db.doc('config/categories').onSnapshot(snap => {
      S.cats = snap.exists ? (snap.data().list || []) : [];
      if (!snap.metadata.fromCache) S.ready.cats = true;
      listener('cats');
    }, fail);
    db.collection('recurring').onSnapshot(snap => {
      S.recs = snap.docs.map(d => d.data()).filter(Boolean).sort((a, b) => (a.day || 0) - (b.day || 0));
      if (!snap.metadata.fromCache) S.ready.recs = true;
      listener('recs');
    }, fail);
    db.doc('config/budgets').onSnapshot(snap => {
      S.budgets = snap.exists ? (snap.data().map || {}) : {};
      if (!snap.metadata.fromCache) S.ready.budgets = true;
      listener('budgets');
    }, fail);
    db.doc('config/prefs').onSnapshot(snap => {
      S.prefs = snap.exists ? (snap.data() || {}) : {};
      if (!snap.metadata.fromCache) S.ready.prefs = true;
      listener('prefs');
    }, fail);
  };
  S.isReady = () => Object.values(S.ready).every(Boolean);

  function clean(tx) {
    return {
      id: tx.id, date: tx.date, desc: tx.desc || '', amt: tx.amt | 0, kind: tx.kind,
      from: tx.from || '', to: tx.to || '', cat: tx.cat || '', pay: tx.pay || '', who: tx.who || '',
      reimb: !!tx.reimb, tags: tx.tags || [], note: tx.note || '', status: tx.status || 'ok',
      src: tx.src || 'manual', ext: tx.ext || '', created: tx.created || new Date().toISOString(), upd: new Date().toISOString(),
      ...(tx.amt2 ? { amt2: tx.amt2 | 0 } : {}), ...(tx.inst ? { inst: tx.inst } : {}),
    };
  }
  function writeItems(month, items) {
    const path = 'tx/' + month;
    return enqueue(path, async () => {
      const ref = S.db.doc(path);
      const snap = await ref.get();
      if (snap.exists) await ref.update({ items });
      else await ref.set({ items: Object.fromEntries(Object.entries(items).filter(([, v]) => v)) });
    });
  }
  S.saveTx = async function (tx, prevDate) {
    const t = clean(tx), m = F.monthKey(t.date);
    if (prevDate && F.monthKey(prevDate) !== m) await writeItems(F.monthKey(prevDate), { [t.id]: null });
    await writeItems(m, { [t.id]: t });
  };
  S.saveTxs = async function (list) {
    const by = {};
    for (const tx of list) { const t = clean(tx); (by[F.monthKey(t.date)] = by[F.monthKey(t.date)] || {})[t.id] = t; }
    for (const [m, items] of Object.entries(by)) await writeItems(m, items);
  };
  S.deleteTx = tx => writeItems(F.monthKey(tx.date), { [tx.id]: null });
  S.saveAccount = acc => enqueue('accounts/' + acc.id, () => S.db.doc('accounts/' + acc.id).set(JSON.parse(JSON.stringify(acc))));
  S.saveRec = r => enqueue('recurring/' + r.id, () => S.db.doc('recurring/' + r.id).set(JSON.parse(JSON.stringify(r))));
  S.deleteRec = r => enqueue('recurring/' + r.id, () => S.db.doc('recurring/' + r.id).delete());
  S.saveBudget = (cat, cents) => enqueue('config/budgets', async () => {
    const ref = S.db.doc('config/budgets'), snap = await ref.get();
    if (snap.exists) await ref.update({ map: { [cat]: cents || null } });
    else await ref.set({ map: cents ? { [cat]: cents } : {} });
  });
  S.savePrefs = patch => enqueue('config/prefs', async () => {
    const ref = S.db.doc('config/prefs'), snap = await ref.get();
    if (snap.exists) await ref.update(patch); else await ref.set(patch);
  });
  S.replaceTx = async (oldTx, tx) => { await writeItems(F.monthKey(oldTx.date), { [oldTx.id]: null }); await S.saveTx(tx); };
  S.saveCats = list => enqueue('config/categories', () => S.db.doc('config/categories').set({ list }));

  root.Store = S;
})(this);
