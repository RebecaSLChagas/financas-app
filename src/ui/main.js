// ---------- desenho, navegação e ações ----------
function renderChrome() {
  const n = review().length;
  document.querySelectorAll('.dot').forEach(d => { d.hidden = !n; d.textContent = n; });
  document.querySelectorAll('[data-v]').forEach(a => a.classList.toggle('on', a.dataset.v === UI.view || (UI.view === 'revisar' && a.dataset.v === 'transacoes' && a.closest('#tabs'))));
  const st = $('#status');
  const ds = DB.status(), bad = ds.state === 'error';
  st.className = bad ? 'bad' : '';
  st.textContent = S.error ? 'Erro ao ler os dados deste aparelho' : statusText(ds, DB.pending());
  st.title = bad ? 'Abra Ajustes para ver e sincronizar' : '';
  $('#title').textContent = VIEWS[UI.view][1];
}
function render() {
  renderChrome();
  if (!S.isReady() && !S.error) return;
  const y = scrollY, focus = document.activeElement && document.activeElement.id, sel = focus && document.activeElement.selectionStart;
  observers.splice(0).forEach(o => o.disconnect());
  main.innerHTML = VIEWS[UI.view][0]();
  if (VIEWS[UI.view][2]) VIEWS[UI.view][2]();
  scrollTo(0, y);
  if (focus && main.querySelector('#' + CSS.escape(focus))) { const el = main.querySelector('#' + CSS.escape(focus)); el.focus(); try { if (sel != null) el.setSelectionRange(sel, sel); } catch (e) {} }
}
let rT;
const soon = () => { clearTimeout(rT); rT = setTimeout(render, 30); };

async function exportFile(kind) {
  const stamp = F.today();
  const data = kind === 'json' ? JSON.stringify({ exportado: new Date().toISOString(), contas: S.accounts, categorias: S.cats, contasFixas: S.recs, orcamento: S.budgets, preferencias: S.prefs, transacoes: S.txs }, null, 1)
    : F.toCSV(kind === 'month' ? S.txs.filter(t => F.monthKey(t.date) === UI.month) : S.txs, accName, catName);
  const filename = kind === 'json' ? `financas-backup-${stamp}.json` : kind === 'month' ? `transacoes-${UI.month}.csv` : `transacoes-${stamp}.csv`;
  const blob = new Blob([kind === 'json' ? data : '\ufeff' + data], { type: kind === 'json' ? 'application/json' : 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Arquivo baixado: ' + filename);
}
async function copyText(text, msg) { try { await navigator.clipboard.writeText(text); toast(msg); } catch (e) { toast('Não foi possível copiar.'); } }

async function setupAccounts() {
  const date = $('#sdate').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { $('#serr').textContent = 'Escolha a data de início.'; return; }
  const list = [];
  for (let i = 0; i < SETUP.length; i++) {
    if (!$('#s' + i).checked) continue;
    const [name, inst, type, cur] = SETUP[i], v = $('#sv' + i).value.trim(), op = v ? F.parseMoney(v) : 0;
    if (op == null) { $('#serr').textContent = 'Saldo inválido em ' + name + '. Use, por exemplo, 1.234,56.'; return; }
    list.push({ id: F.newId() + i, name, inst, type, cur, opening: op, openingDate: date, archived: false, checks: [], order: i });
  }
  if (!list.length) { $('#serr').textContent = 'Marque pelo menos uma conta.'; return; }
  const card = list.find(a => a.type === 'cartao'), nu = list.find(a => a.type === 'corrente');
  if (card && nu) card.payFrom = nu.id;
  await guard(async () => { for (const a of list) await S.saveAccount(a); if (!S.cats.length) await S.saveCats(F.defaultCategories()); }, list.length + ' contas criadas. Agora é só enviar extratos e prints.');
}

main.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const act = el.dataset.a, id = el.dataset.id != null ? el.dataset.id : (el.closest('[data-id]') || {}).dataset && el.closest('[data-id]').dataset.id;
  const t = id && S.txs.find(x => x.id === id), a = id && accById(id);
  if (el.tagName === 'A' && act !== 'fcat') e.preventDefault();
  switch (act) {
    case 'mprev': case 'mnext': UI.month = F.addMonths(UI.month + '-01', act === 'mprev' ? -1 : 1).slice(0, 7); render(); break;
    case 'plus': openPlus(); break;
    case 'edit': if (t) openTx(t); break;
    case 'ok': if (t) { const box = el.closest('[data-id]'), g = f => box.querySelector(`[data-f="${f}"]`); await guard(() => S.saveTx({ ...t, cat: g('cat') ? g('cat').value : t.cat, who: g('who') ? g('who').value.trim() : t.who, reimb: g('reimb') ? g('reimb').checked : t.reimb, status: 'ok' })); } break;
    case 'del': if (t) { if (!el.dataset.sure) { el.dataset.sure = 1; el.textContent = 'Excluir mesmo?'; break; } await guard(() => S.deleteTx(t), 'Excluído', () => guard(() => S.saveTx(t))); } break;
    case 'okall': {
      const list = review().map(x => { const s = !x.cat && sugFor(x); return { ...x, cat: x.cat || (s && s.cat) || '', who: x.who || (s && s.who) || '' }; }).filter(x => x.cat || x.kind === 'transfer');
      await guard(() => S.saveTxs(list.map(x => ({ ...x, status: 'ok' }))), list.length + ' confirmado(s)'); break;
    }
    case 'autocat': autoCat(); break;
    case 'connect': connectGitHub(el); break;
    case 'localonly': DB.useLocal(); location.hash = 'inicio'; route(); break;
    case 'cancelconn': location.hash = 'ajustes'; break;
    case 'toconn': location.hash = 'conectar'; break;
    case 'syncnow': DB.syncNow().then(() => { const st = DB.status(); toast(st.state === 'synced' ? 'Tudo sincronizado' : statusText(st, DB.pending())); }); render(); break;
    case 'unlink': {
      if (DB.pending()) { toast('Há alterações ainda não enviadas. Sincronize antes de desconectar.'); break; }
      if (!el.dataset.sure) { el.dataset.sure = 1; el.textContent = 'Apagar os dados deste aparelho? O GitHub mantém tudo.'; break; }
      DB.disconnect(true); location.hash = 'conectar'; location.reload(); break;
    }
    case 'fkind': UI.filt.kind = id; UI.filt.review = false; render(); break;
    case 'frev': UI.filt.review = !UI.filt.review; render(); break;
    case 'fclear': UI.filt = { acc: '', cat: '', kind: '', q: '', review: false }; render(); break;
    case 'fcat': e.preventDefault(); UI.filt = { acc: '', cat: id, kind: '', q: '', review: false }; location.hash = 'transacoes'; break;
    case 'fwho': UI.filt = { acc: '', cat: '', kind: '', q: '', review: false, who: id }; location.hash = 'transacoes'; break;
    case 'facc': UI.filt = { acc: id, cat: '', kind: '', q: '', review: false }; location.hash = 'transacoes'; break;
    case 'openacc': UI.accOpen = id; if (UI.view !== 'contas') location.hash = 'contas'; else render(); scrollTo(0, 0); break;
    case 'closeacc': UI.accOpen = ''; render(); break;
    case 'check': if (a) openCheck(a); break;
    case 'acc': if (a) openAccount(a); break;
    case 'newacc': openAccount(); break;
    case 'payinv': if (a) payInvoice(a, el.dataset.m); break;
    case 'setup': setupAccounts(); break;
    case 'seedcats': await guard(() => S.saveCats(F.defaultCategories()), 'Categorias criadas'); break;
    case 'cat': { const c = cat(id); if (c) openCat(c); break; }
    case 'sub': { const p = cat(id); if (p) openCat(null, p); break; }
    case 'newcat': openCat(); break;
    case 'rec': { const r = S.recs.find(x => x.id === id); if (r) openRec(r); break; }
    case 'newrec': openRec(); break;
    case 'addsug': { const r = F.detectRecurring(S.txs, UI.month, S.recs)[+id]; if (r) openRec(null, { name: r.name, amt: r.amt, day: r.day, cat: r.cat, acc: r.acc }); break; }
    case 'csv': exportFile('month'); break;
    case 'csvall': exportFile('csv'); break;
    case 'json': exportFile('json'); break;
  }
});
main.addEventListener('change', async e => {
  const el = e.target;
  if (el.id === 'restore' && el.files[0]) { restoreBackup(el.files[0]); el.value = ''; return; }
  if (el.id === 'fa') { UI.filt.acc = el.value; render(); }
  if (el.id === 'fc') { UI.filt.cat = el.value; render(); }
  if (el.dataset.budget) { const v = el.value.trim() ? F.parseMoney(el.value) : 0; if (v == null) { toast('Valor inválido.'); return; } await guard(() => S.saveBudget(el.dataset.budget, Math.abs(v)), v ? 'Limite salvo' : 'Limite removido'); }
  if (el.dataset.rate) { const v = el.value.trim() ? parseFloat(el.value.replace(/\./g, '').replace(',', '.')) : 0; if (isNaN(v)) { toast('Cotação inválida.'); return; } await guard(() => S.savePrefs({ rates: { ...rates(), [el.dataset.rate]: v || null } }), 'Cotação salva'); }
});
let qT;
main.addEventListener('input', e => { if (e.target.id === 'fq') { clearTimeout(qT); qT = setTimeout(() => { UI.filt.q = e.target.value; render(); }, 250); } });
document.addEventListener('click', e => {
  const b = e.target.closest('#side [data-a=plus], #tabs [data-a=plus]'); if (b) openPlus();
  const v = e.target.closest('#side [data-v], #tabs [data-v]');
  if (v && location.hash === '#' + v.dataset.v) { UI.accOpen = ''; if (v.dataset.v === 'transacoes') UI.filt = { acc: '', cat: '', kind: '', q: '', review: false }; render(); scrollTo(0, 0); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && sheetClose) { sheetClose(); return; }
  const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') || ov.innerHTML || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'n') { e.preventDefault(); openTx(); }
  if (e.key === 'e') { e.preventDefault(); openPlus(); }
});

function autoCat() {
  const upd = [];
  for (const t of review()) {
    if (t.kind === 'transfer' || t.cat || sugFor(t)) continue;
    const c = F.guessCat(t.desc, t.kind, S.cats);
    if (c) upd.push({ ...t, cat: c });
  }
  if (!upd.length) { toast('Não achei palavras conhecidas nas que faltam. Escolha a categoria e o app aprende.'); return; }
  guard(() => S.saveTxs(upd), `Sugeri ${upd.length} categoria(s) pelas palavras. Confira e confirme.`);
}
async function connectGitHub(btn) {
  const repo = $('#crepo').value.trim(), token = $('#ctoken').value.trim(), err = $('#cerr');
  err.textContent = '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo.replace(/^https?:\/\/github\.com\//, '').replace(/\.git$|\/$/g, ''))) { err.textContent = 'Escreva o repositório assim: seu-usuario/financas-dados'; return; }
  if (token.length < 20) { err.textContent = 'Cole a chave inteira, que começa com github_pat_.'; return; }
  btn.disabled = true; btn.textContent = 'Conectando…';
  try {
    await DB.connect(repo, token);
    const st = DB.status();
    if (st.state === 'error') throw new Error(st.msg);
    toast('Conectado. Seus dados agora ficam no GitHub.');
    location.hash = 'inicio'; route();
  } catch (e) { err.textContent = e.message || 'Não consegui conectar.'; btn.disabled = false; btn.textContent = 'Conectar'; }
}
async function restoreBackup(file) {
  let d;
  try { d = JSON.parse(await file.text()); } catch (e) { toast('Esse arquivo não é uma cópia de segurança do app.'); return; }
  if (!d || !Array.isArray(d.transacoes) || !Array.isArray(d.contas)) { toast('Esse arquivo não é uma cópia de segurança do app.'); return; }
  await guard(async () => {
    for (const a of d.contas) await S.saveAccount(a);
    if (Array.isArray(d.categorias) && d.categorias.length) await S.saveCats(d.categorias);
    for (const r of d.contasFixas || []) await S.saveRec(r);
    for (const [k, v] of Object.entries(d.orcamento || {})) await S.saveBudget(k, v);
    if (d.preferencias) await S.savePrefs(d.preferencias);
    await S.saveTxs(d.transacoes);
  }, `Cópia restaurada: ${d.contas.length} conta(s) e ${d.transacoes.length} transação(ões).`);
}

function route() {
  const h = location.hash.slice(1);
  const v = !DB.isSetup() ? 'conectar' : VIEWS[h] ? h : 'inicio';
  if (v !== 'contas') UI.accOpen = '';
  UI.view = v; render();
}
addEventListener('hashchange', () => { route(); scrollTo(0, 0); });

DB = GitDB.create();
DB.onStatus(() => { if (!main) return; renderChrome(); if (UI.view === 'ajustes') soon(); });
S.init(DB, () => soon());
route();
DB.syncNow();
addEventListener('online', () => DB.syncNow());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') DB.syncNow(); else if (DB.pending()) DB.syncNow(); });
setInterval(() => { if (document.visibilityState === 'visible') DB.syncNow(); }, 60000);
addEventListener('beforeunload', e => { if (DB.config() && DB.pending()) { DB.syncNow(); e.preventDefault(); e.returnValue = ''; } });
if ('serviceWorker' in navigator && window.isSecureContext && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
