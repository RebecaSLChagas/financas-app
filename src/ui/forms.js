// ---------- folhas (diálogos) e formulários ----------
const ov = $('#ov');
let sheetClose = null;
function sheet(title, body, foot, opts) {
  ov.innerHTML = `<div class="ov"><form class="sheet${opts && opts.wide ? ' wide' : ''}" novalidate><div class="hd"><h2>${esc(title)}</h2><button type="button" class="iconbtn" data-x aria-label="Fechar">${ic('i-x')}</button></div><div class="body">${body}</div>${foot ? `<div class="foot">${foot}</div>` : ''}</form></div>`;
  const f = ov.querySelector('form');
  sheetClose = () => { ov.innerHTML = ''; sheetClose = null; if (opts && opts.onClose) opts.onClose(); };
  ov.onclick = e => { if (e.target.closest('[data-x]') || e.target.classList.contains('ov')) { sheetClose(); return; } if (opts && opts.onClick) opts.onClick(e); };
  ov.onsubmit = e => { e.preventDefault(); if (opts && opts.onSubmit) opts.onSubmit(new FormData(f), f); };
  ov.onchange = e => opts && opts.onChange && opts.onChange(e);
  ov.oninput = e => opts && opts.onInput && opts.onInput(e);
  const first = f.querySelector('[autofocus]'); if (first) setTimeout(() => first.focus(), 40);
  return f;
}
const ferr = msg => { const e = ov.querySelector('.ferr'); if (e) e.textContent = msg; };
const ERR = '<p class="ferr neg" role="alert"></p>';

// ---------- lançamento ----------
function openTx(tx, preset) {
  const isNew = !tx;
  const t = tx ? { ...tx } : { id: F.newId(), date: F.today(), desc: '', amt: 0, kind: 'out', from: (activeAccs().find(a => a.type !== 'cartao') || activeAccs()[0] || {}).id || '', to: '', cat: '', pay: '', who: '', reimb: false, tags: [], note: '', status: 'ok', src: 'manual', ...(preset || {}) };
  const prevDate = tx && tx.date;
  let parts = 1;
  const draw = () => {
    const fa = accById(t.from), ta = accById(t.to), cross = t.kind === 'transfer' && fa && ta && (fa.cur || 'BRL') !== (ta.cur || 'BRL');
    const card = t.kind === 'out' && fa && fa.type === 'cartao';
    sheet(isNew ? 'Novo lançamento' : 'Editar lançamento', `
      <div class="seg" style="margin-bottom:16px">${[['out', 'Saída'], ['in', 'Entrada'], ['transfer', 'Transferência']].map(([k, n]) => `<button type="button" data-k="${k}" class="${t.kind === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="fields">
        <label>Valor${fa && t.kind !== 'in' && fa.cur && fa.cur !== 'BRL' ? ' (' + fa.cur + ')' : ''}<input id="xamt" inputmode="decimal" autofocus value="${t.amt ? esc(F.fmtPlain(t.amt)) : ''}" placeholder="0,00" style="font-size:22px;font-weight:700"></label>
        <label>Data<input id="xdate" type="date" value="${esc(t.date)}"></label>
      </div>
      <label style="margin-top:12px">Descrição<input id="xdesc" value="${esc(t.desc)}" placeholder="Ex.: almoço, mercado, Uber" list="descs"></label>
      <div class="fields" style="margin-top:12px">
        ${t.kind !== 'in' ? `<label>${t.kind === 'transfer' ? 'Sai de' : 'Conta ou cartão'}<select id="xfrom">${accOptions(t.from)}</select></label>` : ''}
        ${t.kind !== 'out' ? `<label>${t.kind === 'transfer' ? 'Entra em' : 'Conta'}<select id="xto">${accOptions(t.to)}</select></label>` : ''}
        ${cross ? `<label>Valor recebido (${esc(ta.cur || 'BRL')})<input id="xamt2" inputmode="decimal" value="${t.amt2 ? esc(F.fmtPlain(t.amt2)) : ''}" placeholder="0,00"></label>` : ''}
        ${t.kind !== 'transfer' ? `<label>Categoria<select id="xcat">${catOptions(t.kind, t.cat)}</select></label>` : ''}
        <label>Forma de pagamento<select id="xpay"><option value="">—</option>${Object.entries(F.PAY).map(([k, n]) => `<option value="${k}"${(t.pay || (card ? 'credito' : '')) === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        ${card && isNew ? `<label>Parcelas<select id="xparts">${Array.from({ length: 24 }, (_, i) => `<option value="${i + 1}"${parts === i + 1 ? ' selected' : ''}>${i ? (i + 1) + 'x' : 'À vista'}</option>`).join('')}</select></label>` : ''}
        ${t.kind !== 'transfer' ? `<label>Para quem<input id="xwho" list="ppl2" value="${esc(t.who)}" placeholder="Eu"></label>` : ''}
        <label>Tags<input id="xtags" value="${esc((t.tags || []).join(', '))}" placeholder="viagem-2027, presente"></label>
      </div>
      ${t.inst ? `<p class="small">Parcela ${t.inst.i} de ${t.inst.n}.</p>` : ''}
      ${t.kind !== 'transfer' ? `<label class="chk"><input type="checkbox" id="xreimb" ${t.reimb ? 'checked' : ''}>${t.kind === 'out' ? 'Vão me devolver este valor' : 'É um reembolso que recebi'}</label>` : ''}
      <label>Observação<textarea id="xnote" rows="2">${esc(t.note)}</textarea></label>${ERR}
      <datalist id="ppl2">${people().map(p => `<option value="${esc(p)}">`).join('')}</datalist>
      <datalist id="descs">${[...new Set(S.txs.slice(0, 300).map(x => x.desc).filter(Boolean))].slice(0, 80).map(d => `<option value="${esc(d)}">`).join('')}</datalist>`,
    `${isNew ? '' : `<button type="button" class="danger" id="xdel">Excluir</button>`}<span class="sp"></span><button class="pri" type="submit">${isNew ? 'Lançar' : t.status === 'review' ? 'Salvar e confirmar' : 'Salvar'}</button>`,
    { onClick, onSubmit, onChange });
  };
  const read = () => {
    const g = id => { const e = ov.querySelector('#' + id); return e ? e.value : undefined; };
    if (g('xamt') !== undefined) t.amt = Math.abs(F.parseMoney(g('xamt')) || 0);
    if (g('xamt2') !== undefined) t.amt2 = Math.abs(F.parseMoney(g('xamt2')) || 0); else delete t.amt2;
    if (g('xdate')) t.date = g('xdate');
    if (g('xdesc') !== undefined) t.desc = g('xdesc').trim();
    if (g('xfrom') !== undefined) t.from = g('xfrom');
    if (g('xto') !== undefined) t.to = g('xto');
    if (g('xcat') !== undefined) t.cat = g('xcat');
    if (g('xpay') !== undefined) t.pay = g('xpay');
    if (g('xparts') !== undefined) parts = +g('xparts');
    if (g('xwho') !== undefined) t.who = g('xwho').trim();
    if (g('xtags') !== undefined) t.tags = g('xtags').split(',').map(s => s.trim().replace(/^#/, '')).filter(Boolean);
    const r = ov.querySelector('#xreimb'); if (r) t.reimb = r.checked;
    if (g('xnote') !== undefined) t.note = g('xnote');
  };
  async function onClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.k) {
      read(); t.kind = b.dataset.k;
      const first = (activeAccs()[0] || {}).id || '';
      if (t.kind === 'out') { t.from = t.from || t.to || first; t.to = ''; }
      if (t.kind === 'in') { t.to = t.to || t.from || first; t.from = ''; }
      if (t.kind === 'transfer') { t.cat = ''; t.who = ''; t.reimb = false; t.from = t.from || t.to || first; t.to = activeAccs().map(a => a.id).find(id => id !== t.from) || ''; }
      draw();
    }
    if (b.id === 'xdel') {
      if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Excluir mesmo?'; return; }
      sheetClose(); await guard(() => S.deleteTx(tx), 'Lançamento excluído', () => guard(() => S.saveTx(tx)));
    }
  }
  function onChange(e) {
    if (['xfrom', 'xto'].includes(e.target.id)) { read(); draw(); }
    if (e.target.id === 'xdesc' && isNew && !t.cat) { const s = F.suggest(e.target.value, S.txs); if (s && ov.querySelector('#xcat')) { ov.querySelector('#xcat').value = s.cat; if (s.who && ov.querySelector('#xwho') && !ov.querySelector('#xwho').value) ov.querySelector('#xwho').value = s.who; } }
  }
  async function onSubmit() {
    read();
    const fa = accById(t.from), ta = accById(t.to);
    const err = !t.amt ? 'Digite um valor maior que zero.' : !/^\d{4}-\d{2}-\d{2}$/.test(t.date) ? 'Data inválida.'
      : (t.kind !== 'in' && !t.from) || (t.kind !== 'out' && !t.to) ? 'Escolha a conta.' : t.kind === 'transfer' && t.from === t.to ? 'As duas contas da transferência são iguais.'
      : t.kind === 'transfer' && fa && ta && (fa.cur || 'BRL') !== (ta.cur || 'BRL') && !t.amt2 ? 'Digite o valor que chegou na outra moeda.' : '';
    if (err) { ferr(err); return; }
    t.status = 'ok'; sheetClose();
    if (isNew && parts > 1) await guard(() => S.saveTxs(F.splitInstallments(t, parts)), parts + ' parcelas lançadas, uma por fatura');
    else await guard(() => S.saveTx(t, prevDate), isNew ? 'Lançado' : 'Salvo', isNew ? () => guard(() => S.deleteTx(t)) : null);
  }
  draw();
}

// ---------- conta ----------
function openAccount(a) {
  const x = a ? { ...a } : { id: F.newId(), name: '', inst: '', type: 'corrente', cur: 'BRL', opening: 0, openingDate: '2027-01-01', archived: false, checks: [], order: S.accounts.length };
  const draw = () => sheet(a ? 'Editar conta' : 'Nova conta', `<div class="fields">
    <label>Nome<input name="name" autofocus value="${esc(x.name)}" placeholder="Ex.: Nubank"></label>
    <label>Banco ou instituição<input name="inst" value="${esc(x.inst || '')}" placeholder="Ex.: Nubank, Inter, Sicoob"></label>
    <label>Tipo<select name="type" id="atype">${Object.entries(F.ACCOUNT_TYPES).map(([k, n]) => `<option value="${k}"${x.type === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <label>Moeda<select name="cur">${Object.keys(F.CUR).map(k => `<option${(x.cur || 'BRL') === k ? ' selected' : ''}>${k}</option>`).join('')}</select></label>
    <label>${x.type === 'cartao' ? 'Compras não pagas no início (use menos)' : 'Saldo inicial'}<input name="opening" inputmode="decimal" value="${esc(F.fmtPlain(x.opening))}"></label>
    <label>Saldo válido a partir de<input name="openingDate" type="date" value="${esc(x.openingDate)}"></label>
    <label>Últimos 4 dígitos (ajuda a reconhecer extratos)<input name="tail" inputmode="numeric" maxlength="4" value="${esc(x.tail || '')}"></label>
    ${x.type === 'cartao' ? `<label>Dia do fechamento<input name="closeDay" type="number" min="1" max="31" value="${esc(x.closeDay || '')}"></label>
      <label>Dia do vencimento<input name="dueDay" type="number" min="1" max="31" value="${esc(x.dueDay || '')}"></label>
      <label>Limite (R$)<input name="limit" inputmode="decimal" value="${x.limit ? esc(F.fmtPlain(x.limit)) : ''}"></label>
      <label>Fatura paga pela conta<select name="payFrom">${accOptions(x.payFrom, '—', y => y.type !== 'cartao')}</select></label>` : ''}
    </div><label class="chk"><input type="checkbox" name="archived" ${x.archived ? 'checked' : ''}>Arquivada (some das listas, o histórico fica)</label>${ERR}`,
  '<span class="sp"></span><button class="pri" type="submit">Salvar</button>', {
    onChange: e => { if (e.target.id === 'atype') { Object.assign(x, readAcc(new FormData(ov.querySelector('form')))); draw(); } },
    onSubmit: async fd => {
      const v = readAcc(fd);
      if (!v.name) return ferr('Dê um nome à conta.');
      if (v.opening == null) return ferr('Saldo inicial inválido. Use, por exemplo, 1.234,56 ou -50,00.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v.openingDate || '')) return ferr('Escolha a data do saldo inicial.');
      sheetClose(); await guard(() => S.saveAccount({ ...x, ...v }), 'Conta salva');
    } });
  const readAcc = fd => {
    const n = k => { const s = String(fd.get(k) || '').trim(); return s ? +s : null; };
    const v = { name: String(fd.get('name') || '').trim(), inst: String(fd.get('inst') || '').trim(), type: fd.get('type'), cur: fd.get('cur') || 'BRL', opening: F.parseMoney(fd.get('opening') || '0'), openingDate: fd.get('openingDate'), tail: String(fd.get('tail') || '').replace(/\D/g, ''), archived: !!fd.get('archived') };
    if (fd.get('type') === 'cartao' && fd.has('closeDay')) Object.assign(v, { closeDay: n('closeDay'), dueDay: n('dueDay'), limit: F.parseMoney(fd.get('limit') || '') || 0, payFrom: fd.get('payFrom') || '' });
    return v;
  };
  draw();
}
function openCheck(a) {
  sheet('Conferir ' + a.name, `<p class="sub">Digite o saldo que o banco mostra${a.type === 'cartao' ? ' (total usado no cartão, com sinal de menos)' : ''}. O app compara com o que ele calculou até esse dia.</p>
    <div class="fields"><label>Saldo no banco<input name="bal" inputmode="decimal" autofocus></label><label>Na data<input name="date" type="date" value="${F.today()}"></label></div>${ERR}`,
  '<span class="sp"></span><button class="pri" type="submit">Conferir</button>', { onSubmit: async fd => {
    const bal = F.parseMoney(fd.get('bal')); if (bal == null) return ferr('Valor inválido.');
    const date = fd.get('date'), comp = F.balance(a, S.txs, date), diff = comp - bal;
    sheetClose();
    await guard(() => S.saveAccount({ ...a, checks: [...(a.checks || []), { date, bal }].slice(-24) }), diff === 0 ? 'Bateu certinho com o banco' : 'Diferença de ' + F.fmtCur(diff, a.cur) + ': falta lançar algo ou há algo a mais');
  } });
}
function openCat(c, parent) {
  const isNew = !c;
  const x = c || { id: '', name: '', parent: parent ? parent.id : '', kind: parent ? parent.kind : 'out' };
  sheet(isNew ? (parent ? 'Nova subcategoria de ' + parent.name : 'Nova categoria') : 'Categoria', `
    <label>Nome<input name="name" autofocus value="${esc(x.name)}"></label>
    ${isNew && !parent ? '<label style="margin-top:12px">Tipo<select name="kind"><option value="out">Gasto</option><option value="in">Receita</option></select></label>' : ''}
    ${isNew ? '' : `<label class="chk"><input type="checkbox" name="hidden" ${x.hidden ? 'checked' : ''}>Ocultar (some das escolhas, o histórico fica)</label>`}${ERR}`,
  '<span class="sp"></span><button class="pri" type="submit">Salvar</button>', { onSubmit: async fd => {
    const name = String(fd.get('name')).trim(); if (!name) return ferr('Dê um nome.');
    const list = S.cats.map(k => ({ ...k }));
    if (isNew) {
      const kind = parent ? parent.kind : fd.get('kind');
      const id = (parent ? parent.id + '/' : (kind === 'in' ? 'r:' : 'g:')) + F.slug(name);
      if (list.find(k => k.id === id)) return ferr('Já existe uma categoria com esse nome.');
      list.push({ id, name, parent: parent ? parent.id : '', kind });
    } else { const k = list.find(k => k.id === x.id); k.name = name; k.hidden = !!fd.get('hidden'); }
    sheetClose(); await guard(() => S.saveCats(list), 'Categorias salvas');
  } });
}
function openRec(r, preset) {
  const isNew = !r;
  const x = r ? { ...r } : { id: F.newId(), name: '', amt: 0, day: 10, kind: 'out', acc: '', cat: '', active: true, ...(preset || {}) };
  sheet(isNew ? 'Nova conta fixa' : 'Conta fixa', `<div class="fields">
    <label>Nome (como aparece no extrato)<input name="name" autofocus value="${esc(x.name)}" placeholder="Ex.: Netflix, aluguel"></label>
    <label>Valor por mês<input name="amt" inputmode="decimal" value="${x.amt ? esc(F.fmtPlain(x.amt)) : ''}"></label>
    <label>Dia do vencimento<input name="day" type="number" min="1" max="31" value="${esc(x.day)}"></label>
    <label>Paga com<select name="acc">${accOptions(x.acc, '—')}</select></label>
    <label>Categoria<select name="cat">${catOptions('out', x.cat)}</select></label></div>
    <label class="chk"><input type="checkbox" name="active" ${x.active !== false ? 'checked' : ''}>Ativa</label>
    <p class="small">O app marca como paga quando encontra no mês um lançamento com esse nome, ou da mesma categoria com valor parecido.</p>${ERR}`,
  `${isNew ? '' : '<button type="button" class="danger" id="rdel">Excluir</button>'}<span class="sp"></span><button class="pri" type="submit">Salvar</button>`, {
    onClick: async e => { const b = e.target.closest('#rdel'); if (!b) return; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Excluir mesmo?'; return; } sheetClose(); await guard(() => S.deleteRec(x), 'Conta fixa excluída'); },
    onSubmit: async fd => {
      const amt = F.parseMoney(fd.get('amt')), name = String(fd.get('name')).trim(), day = +fd.get('day');
      if (!name) return ferr('Dê um nome.'); if (!amt) return ferr('Digite o valor.'); if (!(day >= 1 && day <= 31)) return ferr('Dia entre 1 e 31.');
      sheetClose(); await guard(() => S.saveRec({ ...x, name, amt: Math.abs(amt), day, acc: fd.get('acc') || '', cat: fd.get('cat') || '', active: !!fd.get('active') }), 'Conta fixa salva');
    } });
}
function payInvoice(card, month) {
  const v = F.invoices(card, S.txs).find(i => i.month === month); if (!v) return;
  const from = card.payFrom || (activeAccs().find(a => a.type === 'corrente') || {}).id || '';
  openTx(null, { kind: 'transfer', from, to: card.id, amt: v.open, desc: 'Pagamento da fatura ' + mLong(month), date: F.today() < v.due ? F.today() : v.due, pay: '' });
}
