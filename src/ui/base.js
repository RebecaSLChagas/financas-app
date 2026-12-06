// ---------- base: estado da tela, utilitários, formatação ----------
const F = window.Fin, S = window.Store;
const $ = s => document.querySelector(s);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (id, cls) => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#${id}"/></svg>`;
const main = $('#main');
let DB = null;
const UI = { view: 'inicio', month: F.today().slice(0, 7), filt: { acc: '', cat: '', kind: '', q: '', review: false }, accOpen: '' };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const mLong = m => MESES[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
const mShort = m => MESES[+m.slice(5, 7) - 1].slice(0, 3) + (m.slice(0, 4) !== F.today().slice(0, 4) ? '/' + m.slice(2, 4) : '');
const dLong = d => { const dt = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); const t = F.today(); if (d === t) return 'Hoje'; if (F.dayDiff(t, d) === 1) return 'Ontem'; return dt.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, c => c.toUpperCase()); };
const dShort = d => d.slice(8, 10) + '/' + d.slice(5, 7);

let toastT;
function toast(msg, undo) {
  document.querySelectorAll('.toast').forEach(x => x.remove());
  clearTimeout(toastT);
  const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status');
  const sp = document.createElement('span'); sp.textContent = msg; t.appendChild(sp);
  if (undo) { const b = document.createElement('button'); b.textContent = 'Desfazer'; b.onclick = () => { t.remove(); undo(); }; t.appendChild(b); }
  document.body.appendChild(t); toastT = setTimeout(() => t.remove(), undo ? 6000 : 3000);
}
async function guard(fn, okMsg, undo) {
  try { await fn(); if (okMsg) toast(okMsg, undo); return true; }
  catch (e) {
    const c = e && e.code;
    toast(c === 'quota_exceeded' ? 'O banco de dados está cheio.' : c === 'invalid_argument' ? 'Não foi possível salvar (sem permissão ou dado inválido).' : 'Não foi possível salvar agora. Tente de novo.');
    console.error(e); return false;
  }
}

// ---------- dados derivados ----------
const rates = () => (S.prefs && S.prefs.rates) || {};
const accById = id => S.accounts.find(a => a.id === id);
const accName = id => (accById(id) || {}).name || '—';
const activeAccs = () => S.accounts.filter(a => !a.archived);
const accCur = id => (accById(id) || {}).cur || 'BRL';
const cat = id => S.cats.find(x => x.id === id);
const catName = id => { const c = cat(id); if (!c) return ''; const p = c.parent && cat(c.parent); return p ? p.name + ' › ' + c.name : c.name; };
const catShort = id => (cat(id) || {}).name || '';
const people = () => [...new Set(S.txs.map(t => t.who).filter(Boolean))].sort();
const review = () => S.txs.filter(t => t.status === 'review');
const sugFor = t => F.suggest(t.desc, S.txs.filter(x => x.id !== t.id));
const ICONS = new Set(['moradia', 'alimentacao', 'transporte', 'saude', 'cuidados', 'vestuario', 'educacao', 'tecnologia', 'lazer', 'presentes', 'familia', 'trabalho', 'financas', 'bolsas', 'vendas', 'rendimentos', 'outras']);
function catIcon(id, kind) {
  if (kind === 'transfer') return ic('i-swap');
  const top = F.topCat(id, S.cats) || '';
  const key = top.replace(/^[gr]:/, '');
  if (ICONS.has(key)) return ic('c-' + key);
  const c = cat(top);
  return c ? `<span>${esc(c.name.slice(0, 2))}</span>` : ic('c-none');
}
const INST = { nubank: '#820ad1', inter: '#ff7a00', sicoob: '#00a091', xp: '#4a4a4a', binance: '#c99400', paypal: '#00457c', nomad: '#d6a400', wise: '#2f6b1a', picpay: '#11a64b', cofrinho: '#a3123f' };
function accAv(a) {
  const key = Object.keys(INST).find(k => F.normDesc((a.inst || '') + ' ' + a.name).includes(k));
  const st = key ? ` style="background:${INST[key]};color:#fff"` : '';
  const inner = a.type === 'cartao' ? ic('i-card') : esc((a.inst || a.name).replace(/^(conta|poupança|cartão)\s+/i, '').slice(0, 2));
  return `<span class="av"${st}>${inner}</span>`;
}
function catOptions(kind, sel, emptyLabel) {
  const tops = S.cats.filter(c => !c.parent && !c.hidden && kind !== 'transfer' && c.kind === (kind === 'in' ? 'in' : 'out'));
  let h = `<option value="">${esc(emptyLabel || 'Sem categoria')}</option>`;
  for (const p of tops) {
    const kids = S.cats.filter(c => c.parent === p.id && !c.hidden);
    if (!kids.length) { h += `<option value="${esc(p.id)}"${p.id === sel ? ' selected' : ''}>${esc(p.name)}</option>`; continue; }
    h += `<optgroup label="${esc(p.name)}"><option value="${esc(p.id)}"${p.id === sel ? ' selected' : ''}>${esc(p.name)} (geral)</option>`;
    for (const k of kids) h += `<option value="${esc(k.id)}"${k.id === sel ? ' selected' : ''}>${esc(k.name)}</option>`;
    h += '</optgroup>';
  }
  if (sel && !cat(sel)) h += `<option value="${esc(sel)}" selected>${esc(sel)}</option>`;
  return h;
}
const accOptions = (sel, empty, filter) => (empty != null ? `<option value="">${esc(empty)}</option>` : '') + activeAccs().filter(filter || (() => true)).map(a => `<option value="${esc(a.id)}"${a.id === sel ? ' selected' : ''}>${esc(a.name)}</option>`).join('');
function signed(t, accId) {
  if (t.kind === 'transfer') return accId ? (t.to === accId ? (t.amt2 || t.amt) : -t.amt) : 0;
  return t.kind === 'in' ? t.amt : -t.amt;
}
function amtHtml(t, accId) {
  const v = signed(t, accId), cur = accCur(t.kind === 'in' ? t.to : t.from);
  if (t.kind === 'transfer' && !accId) return `<span class="amt num">${esc(F.fmtCur(t.amt, cur))}</span>`;
  const c = accId ? accCur(accId) : cur;
  return `<span class="amt num ${v > 0 ? 'in' : ''}">${v > 0 ? '+' : '−'} ${esc(F.fmtCur(Math.abs(v), c))}</span>`;
}
function txSub(t) {
  const acc = t.kind === 'transfer' ? accName(t.from) + ' → ' + accName(t.to) : accName(t.kind === 'in' ? t.to : t.from);
  return [t.kind === 'transfer' ? 'Transferência' : catShort(t.cat) || 'Sem categoria', acc, t.who && 'para ' + t.who].filter(Boolean).join(' · ');
}
function txRow(t, accId) {
  const tags = (t.status === 'review' ? '<span class="tag w">revisar</span> ' : '') + (t.reimb ? '<span class="tag">reembolsável</span> ' : '');
  return `<button class="li" data-a="edit" data-id="${esc(t.id)}"><span class="av">${catIcon(t.cat, t.kind)}</span>
    <span class="t"><b>${esc(t.desc || (t.kind === 'transfer' ? 'Transferência' : '(sem descrição)'))}</b><span>${tags}${esc(txSub(t))}</span></span>
    <span class="r">${amtHtml(t, accId)}<small>${esc(dShort(t.date))}${t.pay ? ' · ' + esc(F.PAY[t.pay]) : ''}</small></span></button>`;
}
// patrimônio em reais (contas em outra moeda pela cotação dos Ajustes)
const balBRL = (a, upTo) => F.toBRL(F.balance(a, S.txs, upTo), a.cur, rates());
const totalNow = () => activeAccs().reduce((s, a) => s + balBRL(a), 0);
