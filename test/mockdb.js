// Banco falso em memória e Claude falso, para testar a interface fora do claude.ai.
window.__mock = { docs: {}, subs: [], prompts: [], saved: [] };
(function () {
  const M = window.__mock;
  const clone = o => JSON.parse(JSON.stringify(o));
  const merge = (a, b) => { for (const [k, v] of Object.entries(b)) { if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) merge(a[k], v); else a[k] = v; } return a; };
  const snapDoc = p => ({ id: p.split('/').pop(), exists: p in M.docs, data: () => M.docs[p] && clone(M.docs[p]), metadata: { fromCache: false, hasPendingWrites: false } });
  const notify = () => setTimeout(() => M.subs.forEach(s => s()), 0);
  const doc = p => ({ id: p.split('/').pop(), path: p,
    get: async () => snapDoc(p),
    set: async d => { M.docs[p] = clone(d); notify(); },
    update: async d => { if (!(p in M.docs)) throw { code: 'invalid_argument' }; merge(M.docs[p], clone(d)); notify(); },
    delete: async () => { delete M.docs[p]; notify(); },
    onSnapshot(next) { const f = () => next(snapDoc(p)); M.subs.push(f); setTimeout(f, 5); return () => {}; } });
  const coll = c => ({ path: c, doc: id => doc(c + '/' + id),
    onSnapshot(next) { const f = () => { const docs = Object.keys(M.docs).filter(k => k.startsWith(c + '/') && k.split('/').length === c.split('/').length + 1).sort().map(snapDoc); next({ docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } }); }; M.subs.push(f); setTimeout(f, 5); return () => {}; } });
  const db = { doc, collection: coll };
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const sample = async () => ({ text: '' });
  sample.limits = async () => ({ images: 5 });
  sample.json = async (prompt, opts) => {
    M.prompts.push({ prompt, images: opts && opts.images ? opts.images.length : 0, tier: opts && opts.modelTier });
    if (/Lançamentos:\n/.test(prompt)) { const l = JSON.parse(prompt.match(/Lançamentos:\n(.*)$/s)[1]); const o = {}; l.forEach(x => o[x.i] = /uber/i.test(x.descricao) ? 'g:transporte/transporte-publico-e-apps' : ''); return o; }
    const accs = JSON.parse(prompt.match(/Contas dela \(use o id\):\n(.*)\n/)[1]);
    const accFor = s => (accs.find(a => s.toLowerCase().includes(a.nome.toLowerCase().split(' ').pop())) || {}).id || '';
    if (opts && opts.images) return { account: '', transactions: [{ date: today(), description: 'Padaria Pão Quente', amount: -18.5, account: accFor('nubank'), payment: 'debito', confidence: 'alta', category: 'g:alimentacao/delivery-e-lanches' }] };
    const doc = (prompt.match(/<<<\n([\s\S]*)\n>>>/) || [, ''])[1];
    const out = [];
    for (const line of doc.split('\n')) {
      const m = /^(?:(\d{2})\/(\d{2})\s+)?(.+?)\s+(-?\d[\d.]*,\d{2}|-?\d+)(?:\s|$)/.exec(line.trim());
      if (!m || /saldo/i.test(line)) continue;
      const date = m[1] ? '2027-' + m[2] + '-' + m[1] : today();
      const v = parseFloat(m[4].replace(/\./g, '').replace(',', '.'));
      const inc = /recebi|sal[aá]rio|recebido|rendimento/i.test(line);
      out.push({ date, description: m[3], amount: inc ? Math.abs(v) : -Math.abs(v), account: accFor(line) || '', category: /almo/i.test(line) ? 'g:alimentacao/refeicoes-fora' : '', payment: /cr[eé]dito/i.test(line) ? 'credito' : '', confidence: /\?/.test(line) ? 'baixa' : 'alta' });
    }
    return { account: accFor(doc.slice(0, 200)), transactions: out };
  };
  const downloads = { save: async f => { M.saved.push(f); return true; } };
  window.claude = { use: async n => n === 'db' ? db : n === 'sample' ? sample : n === 'downloads' ? downloads : null };
})();
