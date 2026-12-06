// ---------- telas ----------
const monthNav = () => `<div class="month"><button data-a="mprev" aria-label="Mês anterior">${ic('i-left')}</button><b>${esc(mLong(UI.month))}</b><button data-a="mnext" aria-label="Próximo mês">${ic('i-right')}</button></div>`;
const isCur = () => UI.month === F.today().slice(0, 7);
const monthEnd = m => m + '-' + String(F.lastDay(m)).padStart(2, '0');
const reviewBanner = () => { const n = review().length; return n ? `<a class="banner" href="#revisar">${ic('i-inbox')}<span class="sp">${n === 1 ? '1 lançamento espera' : n + ' lançamentos esperam'} sua conferência</span>${ic('i-right')}</a>` : ''; };

// Contas sugeridas na primeira vez (as instituições dela); tudo editável depois
const SETUP = [['Nubank', 'Nubank', 'corrente', 'BRL'], ['Cartão Nubank', 'Nubank', 'cartao', 'BRL'], ['Poupança Sicoob', 'Sicoob', 'poupanca', 'BRL'], ['Inter', 'Inter', 'corrente', 'BRL'],
  ['PicPay', 'PicPay', 'carteira', 'BRL'], ['PayPal', 'PayPal', 'carteira', 'BRL'], ['XP Investimentos', 'XP', 'investimento', 'BRL'], ['Binance', 'Binance', 'cripto', 'BRL'],
  ['Nomad', 'Nomad', 'corrente', 'USD'], ['Wise', 'Wise', 'corrente', 'USD'], ['Cofrinho', 'Cofrinho', 'dinheiro', 'BRL']];
function vSetup() {
  return `<div class="card stack"><div><h2>Vamos montar suas contas</h2><p class="sub">Marque as contas que você usa e digite o saldo de cada uma no fim do dia anterior ao início. Dá para mudar tudo depois em Ajustes.</p></div>
    <label style="max-width:240px">Começar a contar em<input type="date" id="sdate" value="2027-01-01"></label>
    <div class="list">${SETUP.map(([n, inst, type, cur], i) => `<div class="li" style="cursor:default"><input type="checkbox" id="s${i}" checked aria-label="Usar ${esc(n)}">${accAv({ name: n, inst, type })}
      <span class="t"><b>${esc(n)}</b><span>${esc(F.ACCOUNT_TYPES[type])}${cur !== 'BRL' ? ' em ' + cur : ''}</span></span>
      <input id="sv${i}" inputmode="decimal" placeholder="${type === 'cartao' ? 'fatura, ex.: -350,00' : 'saldo, ex.: 1.234,56'}" style="width:170px;flex:none" aria-label="Saldo de ${esc(n)}"></div>`).join('')}</div>
    <p class="small">Cartão: digite o valor das compras ainda não pagas com sinal de menos. Nomad e Wise: saldo em dólar.</p>
    <p id="serr" class="neg" role="alert"></p>
    <div class="row"><button class="pri" data-a="setup">Criar contas</button><button class="ghost" data-a="newacc">Cadastrar uma por uma</button></div></div>`;
}

function vInicio() {
  if (!S.accounts.length) return vSetup();
  // poucas contas e nada lançado: ainda vale mostrar a montagem rápida, sem mexer no que já existe
  if (!S.txs.length && S.accounts.length < 3) return vSetup().replace('<h2>Vamos montar suas contas</h2>', '<h2>Vamos montar suas contas</h2><p class="small">Você já tem ' + S.accounts.length + ' conta(s) cadastrada(s): ' + S.accounts.map(a => esc(a.name)).join(', ') + '. Elas ficam como estão; desmarque abaixo o que for repetido.</p>');
  const m = UI.month, prevM = F.addMonths(m + '-01', -1).slice(0, 7);
  const end = isCur() ? '' : monthEnd(m);
  const nwNow = activeAccs().reduce((s, a) => s + balBRL(a, end || undefined), 0);
  const nwPrev = activeAccs().reduce((s, a) => s + balBRL(a, monthEnd(prevM)), 0);
  const delta = nwNow - nwPrev;
  const sumType = f => activeAccs().filter(f).reduce((s, a) => s + balBRL(a, end || undefined), 0);
  const cash = sumType(a => ['corrente', 'poupanca', 'carteira', 'dinheiro'].includes(a.type));
  const inv = sumType(a => ['investimento', 'cripto'].includes(a.type));
  const card = sumType(a => a.type === 'cartao');
  const fl = F.flow(S.txs, [m])[0], res = fl.in - fl.out;
  const sav = fl.in ? Math.round(res / fl.in * 100) : null;
  const spend = F.spendByCat(S.txs, m, S.cats);
  const maxSp = Math.max(1, ...spend.map(s => Math.max(s.amt, S.budgets[s.cat] || 0)));
  const top = S.txs.filter(t => t.kind === 'out' && F.monthKey(t.date) === m).sort((a, b) => b.amt - a.amt).slice(0, 5);
  const owed = F.owedToMe(S.txs);
  // próximos vencimentos: contas fixas não pagas e faturas em aberto
  const due = F.recurringStatus(S.recs, S.txs, m).filter(r => !r.paid).map(r => ({ date: r.due, name: r.rec.name, amt: r.rec.amt, sub: 'Conta fixa', id: r.rec.id, a: 'rec' }));
  for (const a of activeAccs().filter(a => a.type === 'cartao')) for (const v of F.invoices(a, S.txs).filter(v => v.open > 0).slice(-1)) due.push({ date: v.due, name: 'Fatura ' + a.name, amt: v.open, sub: 'Fecha ' + dShort(v.close), id: a.id, a: 'acc' });
  due.sort((x, y) => x.date < y.date ? -1 : 1);
  const today = F.today();
  return `<div class="stack">
    <div class="row">${monthNav()}<span class="sp"></span><button class="pri m-hide" data-a="plus">${ic('i-upload')}Enviar extrato ou print</button></div>
    ${reviewBanner()}
    <div class="card hero"><div class="lbl">Patrimônio ${isCur() ? 'hoje' : 'no fim de ' + esc(mLong(m))}</div>
      <div class="big num">${esc(F.fmt(nwNow))}</div>
      <div class="chg">${delta === 0 ? 'Igual ao mês anterior' : (delta > 0 ? '▲ ' : '▼ ') + esc(F.fmt(Math.abs(delta))) + (isCur() ? ' desde o fim de ' : ' em relação a ') + esc(mLong(prevM))}</div>
      <div class="split"><span>Em contas<b class="num">${esc(F.fmt(cash))}</b></span><span>Investido<b class="num">${esc(F.fmt(inv))}</b></span><span>Cartão<b class="num">${esc(F.fmt(card))}</b></span></div>
      <div class="fig" id="nwfig" aria-label="Patrimônio nos últimos 12 meses"></div></div>
    <div class="grid g4">
      <div class="card kpi"><div class="lbl">${ic('i-down')}Entradas</div><div class="v num pos">${esc(F.fmt(fl.in))}</div></div>
      <div class="card kpi"><div class="lbl">${ic('i-up')}Saídas</div><div class="v num">${esc(F.fmt(fl.out))}</div></div>
      <div class="card kpi"><div class="lbl">Sobrou no mês</div><div class="v num ${res < 0 ? 'neg' : ''}">${esc(F.fmt(res))}</div></div>
      <div class="card kpi"><div class="lbl">Taxa de economia</div><div class="v num ${sav != null && sav < 0 ? 'neg' : ''}">${sav == null ? '—' : sav + '%'}</div></div>
    </div>
    <div class="grid g2">
      <div class="card"><div class="hd"><h2>Gastos por categoria</h2><a href="#planejar" class="small">Orçamento</a></div>
        ${spend.length ? spend.map(s => { const b = S.budgets[s.cat] || 0; const c = cat(s.cat); return `<a class="catrow" href="#transacoes" data-a="fcat" data-id="${esc(s.cat)}" style="color:inherit;text-decoration:none"><span class="av">${catIcon(s.cat, 'out')}</span><b>${esc(c ? c.name : 'Sem categoria')}</b><span class="num">${esc(F.fmt(s.amt))}${b ? `<span class="small"> de ${esc(F.fmt(b))}</span>` : ''}</span><div class="bar"><i class="${b && s.amt > b ? 'over' : ''}" style="width:${Math.max(2, s.amt / maxSp * 100).toFixed(1)}%"></i></div></a>`; }).join('') : '<p class="empty">Nenhum gasto neste mês.</p>'}</div>
      <div class="card"><div class="hd"><h2>Próximos vencimentos</h2><a href="#planejar" class="small">Contas fixas</a></div>
        ${due.length ? `<div class="list">${due.slice(0, 7).map(d => `<button class="li" data-a="${d.a === 'rec' ? 'rec' : 'openacc'}" data-id="${esc(d.id)}"><span class="av">${ic('i-cal')}</span><span class="t"><b>${esc(d.name)}</b><span>${esc(d.sub)}</span></span><span class="r"><span class="amt num">${esc(F.fmt(d.amt))}</span><small class="${d.date < today ? 'neg' : ''}">${d.date < today ? 'venceu ' : 'vence '}${esc(dShort(d.date))}</small></span></button>`).join('')}</div>`
          : '<p class="empty">Nada a vencer. Cadastre contas fixas e o dia de vencimento do cartão em Planejamento e Contas.</p>'}</div>
    </div>
    <div class="grid g2">
      <div class="card"><div class="hd"><h2>Entradas e saídas</h2><div class="legend"><span><i style="background:var(--s-in)"></i>Entradas</span><span><i style="background:var(--s-out)"></i>Saídas</span></div></div><div class="fig" id="flowfig" aria-label="Entradas e saídas nos últimos 6 meses"></div></div>
      <div class="card"><h2>Maiores gastos do mês</h2>${top.length ? `<div class="list">${top.map(t => txRow(t)).join('')}</div>` : '<p class="empty">Nenhum gasto neste mês.</p>'}
        ${owed.length ? `<h2 style="margin:20px 0 8px">Quem te deve</h2><div class="list">${owed.map(o => `<button class="li" data-a="fwho" data-id="${esc(o.who)}"><span class="av">${esc(o.who.slice(0, 2))}</span><span class="t"><b>${esc(o.who)}</b><span>gastos marcados como reembolsáveis</span></span><span class="r amt num">${esc(F.fmt(o.amt))}</span></button>`).join('')}</div>` : ''}</div>
    </div></div>`;
}
function drawInicio() {
  const months = F.monthsBack(UI.month, 12);
  const nw = F.netWorth(activeAccs(), S.txs, months, rates());
  if (isCur()) nw[nw.length - 1].value = totalNow();
  const first = activeAccs().reduce((d, a) => !d || (a.openingDate && a.openingDate < d) ? a.openingDate : d, '');
  const startM = first ? F.addMonths(first.slice(0, 7) + '-01', -1).slice(0, 7) : '';
  const pts = nw.filter(p => !startM || p.month >= startM);
  lineChart($('#nwfig'), pts.length ? pts : nw.slice(-1));
  barChart($('#flowfig'), F.flow(S.txs, F.monthsBack(UI.month, 6)));
}

// ---------- gráficos (SVG no tamanho real, com dica ao passar o dedo/mouse) ----------
function chartTip(fig, x, y, html) {
  let t = fig.querySelector('.tip'); if (!t) { t = document.createElement('div'); t.className = 'tip'; fig.appendChild(t); }
  t.innerHTML = html; t.style.left = Math.min(Math.max(x, 70), fig.clientWidth - 70) + 'px'; t.style.top = y + 'px'; t.hidden = false;
}
const observers = [];
function observe(fig, draw) { draw(); const ro = new ResizeObserver(draw); ro.observe(fig); observers.push(ro); }
function lineChart(fig, pts) {
  if (!fig) return;
  observe(fig, () => {
    const W = fig.clientWidth, H = fig.clientHeight, P = 22;
    const vals = pts.map(p => p.value), lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || Math.abs(hi) || 1;
    const x = i => pts.length === 1 ? W / 2 : P + i * (W - 2 * P) / (pts.length - 1);
    const y = v => 14 + (1 - (v - lo) / span) * (H - 44);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.value).toFixed(1)).join('');
    const lab = pts.map((p, i) => W >= 520 || i === 0 || i === pts.length - 1 || (pts.length > 6 && i % 3 === (pts.length - 1) % 3 && i > 1 && i < pts.length - 2) ? i : -1);
    const anchor = i => pts.length > 1 && i === 0 ? 'start' : pts.length > 1 && i === pts.length - 1 ? 'end' : 'middle';
    let s = `<svg role="img"><defs><linearGradient id="nwg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#e8f4f4" stop-opacity=".28"/><stop offset="1" stop-color="#e8f4f4" stop-opacity="0"/></linearGradient></defs>`;
    if (pts.length > 1) s += `<path d="${d}L${x(pts.length - 1)} ${H - 26}L${x(0)} ${H - 26}Z" fill="url(#nwg)"/><path d="${d}" fill="none" stroke="#e8f4f4" stroke-width="2.2" stroke-linejoin="round"/>`;
    s += pts.map((p, i) => lab.includes(i) ? `<text x="${anchor(i) === 'start' ? 16 : anchor(i) === 'end' ? W - 16 : x(i)}" y="${H - 6}" fill="#e8f4f4" opacity=".75" font-size="12" text-anchor="${anchor(i)}">${esc(mShort(p.month))}</text>` : '').join('');
    s += `<circle cx="${x(pts.length - 1)}" cy="${y(vals[vals.length - 1])}" r="4.5" fill="#e8f4f4"/><line id="nwx" y1="8" y2="${H - 26}" stroke="#e8f4f4" stroke-opacity=".5" visibility="hidden"/><circle id="nwd" r="5" fill="#e8f4f4" visibility="hidden"/></svg>`;
    fig.innerHTML = s;
    const svg = fig.firstChild;
    const move = e => {
      const r = svg.getBoundingClientRect(), px = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
      const i = Math.max(0, Math.min(pts.length - 1, Math.round(pts.length === 1 ? 0 : (px - P) / ((W - 2 * P) / (pts.length - 1)))));
      const l = svg.querySelector('#nwx'), c = svg.querySelector('#nwd');
      l.setAttribute('x1', x(i)); l.setAttribute('x2', x(i)); l.setAttribute('visibility', 'visible');
      c.setAttribute('cx', x(i)); c.setAttribute('cy', y(pts[i].value)); c.setAttribute('visibility', 'visible');
      chartTip(fig, x(i), y(pts[i].value) - 6, `${esc(mLong(pts[i].month))}<br><b>${esc(F.fmt(pts[i].value))}</b>`);
    };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move);
    svg.addEventListener('pointerleave', () => { fig.querySelectorAll('.tip').forEach(t => t.hidden = true); svg.querySelectorAll('#nwx,#nwd').forEach(n => n.setAttribute('visibility', 'hidden')); });
  });
}
function barChart(fig, data) {
  if (!fig) return;
  observe(fig, () => {
    const W = fig.clientWidth, H = fig.clientHeight, L = W < 520 ? 4 : 52, B = 24, T = 8;
    const max = Math.max(1, ...data.flatMap(d => [d.in, d.out]));
    const step = Math.pow(10, Math.floor(Math.log10(max))), nice = Math.ceil(max / step) * step;
    const gw = (W - L) / data.length, bw = Math.min(26, (gw - 14) / 2);
    const y = v => T + (1 - v / nice) * (H - B - T);
    let s = '<svg role="img">';
    if (W >= 520) for (const f of [0, .5, 1]) s += `<line x1="${L}" x2="${W}" y1="${y(nice * f)}" y2="${y(nice * f)}" stroke="var(--line)"/><text x="${L - 8}" y="${y(nice * f) + 4}" text-anchor="end" font-size="11.5" fill="var(--mute)">${esc(F.fmt(nice * f).replace(/,00$/, '').replace('R$ ', '').replace('R$ ', ''))}</text>`;
    else s += `<line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="var(--line)"/>`;
    data.forEach((d, i) => {
      const cx = L + gw * i + gw / 2;
      const bar = (v, x0, col) => { const h = Math.max(v ? 2 : 0, y(0) - y(v)), r = Math.min(4, bw / 2, h); return h ? `<path d="M${x0} ${y(0)}V${y(0) - h + r}Q${x0} ${y(0) - h} ${x0 + r} ${y(0) - h}H${x0 + bw - r}Q${x0 + bw} ${y(0) - h} ${x0 + bw} ${y(0) - h + r}V${y(0)}Z" style="fill:var(${col})"/>` : ''; };
      s += bar(d.in, cx - bw - 1, '--s-in') + bar(d.out, cx + 1, '--s-out');
      s += `<text x="${cx}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--mute)">${esc(mShort(d.month))}</text><rect data-i="${i}" x="${L + gw * i}" y="0" width="${gw}" height="${H}" fill="transparent"/>`;
    });
    fig.innerHTML = s + '</svg>';
    fig.firstChild.addEventListener('pointermove', e => { const r = e.target.dataset && e.target.dataset.i; if (r == null) return; const d = data[+r]; chartTip(fig, L + gw * r + gw / 2, y(Math.max(d.in, d.out)) - 4, `${esc(mLong(d.month))}<br>Entradas <b>${esc(F.fmt(d.in))}</b><br>Saídas <b>${esc(F.fmt(d.out))}</b>`); });
    fig.firstChild.addEventListener('pointerleave', () => fig.querySelectorAll('.tip').forEach(t => t.hidden = true));
  });
}

function vTransacoes() {
  const f = UI.filt, q = F.normDesc(f.q), m = UI.month;
  const list = S.txs.filter(t => (f.q || f.review ? true : F.monthKey(t.date) === m) && (!f.review || t.status === 'review')
    && (!f.acc || t.from === f.acc || t.to === f.acc) && (!f.kind || t.kind === f.kind)
    && (!f.cat || t.cat === f.cat || (cat(t.cat) || {}).parent === f.cat) && (!f.who || t.who === f.who)
    && (!q || F.normDesc([t.desc, t.who, (t.tags || []).join(' '), t.note, catName(t.cat)].join(' ')).includes(q)));
  let tin = 0, tout = 0;
  for (const t of list) { if (t.kind === 'in') tin += t.amt; if (t.kind === 'out') tout += t.amt; }
  const chips = [['', 'Todas'], ['out', 'Saídas'], ['in', 'Entradas'], ['transfer', 'Transferências']];
  let h = `<div class="stack"><div class="row">${f.q || f.review ? '<span class="sub">Todos os meses</span>' : monthNav()}<div class="search">${ic('i-search')}<input id="fq" type="search" value="${esc(f.q)}" placeholder="Buscar descrição, pessoa, tag" aria-label="Buscar"></div></div>
    <div class="chips">${chips.map(([k, n]) => `<button data-a="fkind" data-id="${k}" class="${f.kind === k && !f.review ? 'on' : ''}">${n}</button>`).join('')}<button data-a="frev" class="${f.review ? 'on' : ''}">A revisar (${review().length})</button></div>
    <div class="fields"><label>Conta<select id="fa">${accOptions(f.acc, 'Todas as contas')}</select></label>
      <label>Categoria<select id="fc"><option value="">Todas as categorias</option>${S.cats.filter(c => !c.parent).map(c => `<option value="${esc(c.id)}"${c.id === f.cat ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label></div>
    ${f.who ? `<div class="note row">Mostrando só o que é de <b>${esc(f.who)}</b><span class="sp"></span><button class="ghost" data-a="fclear">Limpar</button></div>` : ''}
    ${f.kind === 'transfer' ? '' : `<div class="card row" style="gap:10px 28px;padding:14px 18px"><span class="kpi"><span class="lbl">Entradas</span><b class="num pos">${esc(F.fmt(tin))}</b></span><span class="kpi"><span class="lbl">Saídas</span><b class="num">${esc(F.fmt(tout))}</b></span><span class="kpi"><span class="lbl">Resultado</span><b class="num ${tin - tout < 0 ? 'neg' : ''}">${esc(F.fmt(tin - tout))}</b></span><span class="sp"></span><span class="small">${list.length} lançamento(s)</span></div>`}
    <div class="card">`;
  if (!list.length) return h + `<p class="empty">Nenhuma transação ${f.q || f.acc || f.cat || f.kind ? 'com esses filtros' : 'em ' + esc(mLong(m))}.</p></div></div>`;
  let day = '';
  for (const t of list.slice(0, 600)) {
    if (t.date !== day) {
      day = t.date;
      const dl = list.filter(x => x.date === day), net = dl.reduce((s, x) => s + signed(x, f.acc), 0);
      h += `<div class="day"><span>${esc(dLong(day))}</span><span class="num">${net ? esc((net > 0 ? '+' : '−') + ' ' + F.fmt(Math.abs(net))) : ''}</span></div>`;
    }
    h += txRow(t, f.acc);
  }
  return h + `${list.length > 600 ? '<p class="small">Mostrando as 600 mais recentes. Use a busca ou os filtros.</p>' : ''}</div>
    <div class="row"><span class="sp"></span><button class="ghost" data-a="csv">${ic('i-download')}Baixar planilha (CSV)</button></div></div>`;
}

function vRevisar() {
  const list = review();
  if (!list.length) return `<div class="card"><p class="empty">${ic('i-check')}<br>Tudo revisado. Novos extratos e prints com alguma dúvida aparecem aqui.</p></div>`;
  const withCat = list.filter(t => t.cat || t.kind === 'transfer' || sugFor(t)).length;
  let h = `<div class="stack"><p class="sub">Confira a categoria e confirme. O app aprende: da próxima vez que aparecer a mesma descrição, ele já preenche sozinho.</p>
    <div class="row"><button class="pri" data-a="okall" ${withCat ? '' : 'disabled'}>${ic('i-check')}Confirmar ${withCat} com categoria</button>${list.length > withCat ? `<button data-a="autocat">${ic('i-spark')}Sugerir categorias pelas palavras</button>` : ''}</div>`;
  for (const t of list) {
    const s = !t.cat && sugFor(t), c = t.cat || (s && s.cat) || '', who = t.who || (s && s.who) || '';
    h += `<div class="card" data-id="${esc(t.id)}"><div class="li" style="cursor:default;padding:0 0 10px"><span class="av">${catIcon(c, t.kind)}</span><span class="t"><b>${esc(t.desc || '(sem descrição)')}</b><span>${esc(dLong(t.date))} · ${esc(t.kind === 'transfer' ? accName(t.from) + ' → ' + accName(t.to) : accName(t.kind === 'in' ? t.to : t.from))}${t.note ? ' · ' + esc(t.note) : ''}</span></span><span class="r">${amtHtml(t)}</span></div>
      ${t.kind === 'transfer' ? '<p class="small">Transferência entre suas contas: não entra em gastos nem receitas.</p>' : `<div class="fields"><label>Categoria ${s && !t.cat ? '<span class="tag">sugerida</span>' : ''}<select data-f="cat">${catOptions(t.kind, c)}</select></label>
        <label>Para quem<input data-f="who" list="ppl" value="${esc(who)}" placeholder="Eu"></label></div>
      <label class="chk"><input type="checkbox" data-f="reimb" ${t.reimb ? 'checked' : ''}>${t.kind === 'out' ? 'Vão me devolver' : 'É um reembolso'}</label>`}
      <div class="row"><button class="ghost" data-a="edit">${ic('i-pen')}Editar tudo</button><span class="sp"></span><button class="danger" data-a="del">Excluir</button><button class="pri" data-a="ok">Confirmar</button></div></div>`;
  }
  return h + `<datalist id="ppl">${people().map(p => `<option value="${esc(p)}">`).join('')}</datalist></div>`;
}

function accStatus(a) {
  const cd = F.checkDiff(a, S.txs);
  if (!cd) return 'Saldo nunca conferido';
  return cd.diff === 0 ? 'Conferido em ' + dShort(cd.date) : 'Diferença de ' + F.fmtCur(cd.diff, a.cur) + ' em ' + dShort(cd.date);
}
function vContas() {
  if (UI.accOpen && accById(UI.accOpen)) return vConta(accById(UI.accOpen));
  if (!S.accounts.length) return vSetup();
  const groups = [['Contas', a => ['corrente', 'poupanca', 'carteira', 'dinheiro'].includes(a.type)], ['Investimentos e cripto', a => ['investimento', 'cripto'].includes(a.type)], ['Cartão de crédito', a => a.type === 'cartao']];
  let h = '<div class="stack">';
  for (const [name, f] of groups) {
    const l = activeAccs().filter(f); if (!l.length) continue;
    const tot = l.reduce((s, a) => s + balBRL(a), 0);
    h += `<div class="card"><div class="hd"><h2>${name}</h2><span class="num sub">${esc(F.fmt(tot))}</span></div><div class="list">${l.map(a => {
      const b = F.balance(a, S.txs), cd = F.checkDiff(a, S.txs);
      return `<button class="li" data-a="openacc" data-id="${esc(a.id)}">${accAv(a)}<span class="t"><b>${esc(a.name)}</b><span class="${cd && cd.diff ? 'neg' : ''}">${esc(accStatus(a))}</span></span><span class="r"><span class="amt num ${b < 0 ? 'neg' : ''}">${esc(F.fmtCur(b, a.cur))}</span>${a.cur && a.cur !== 'BRL' ? `<small>${esc(F.fmt(balBRL(a)))}</small>` : ''}</span></button>`;
    }).join('')}</div></div>`;
  }
  const arch = S.accounts.filter(a => a.archived);
  if (arch.length) h += `<p class="small">Arquivadas: ${arch.map(a => `<a href="#contas" data-a="openacc" data-id="${esc(a.id)}">${esc(a.name)}</a>`).join(', ')}</p>`;
  return h + `<button data-a="newacc">${ic('i-plus')}Nova conta</button></div>`;
}
function vConta(a) {
  const b = F.balance(a, S.txs), txs = S.txs.filter(t => t.from === a.id || t.to === a.id);
  let h = `<div class="stack"><button class="ghost" data-a="closeacc" style="padding-left:0">${ic('i-left')}Todas as contas</button>
    <div class="card"><div class="row">${accAv(a)}<div class="sp"><h2>${esc(a.name)}</h2><span class="small">${esc(F.ACCOUNT_TYPES[a.type] || '')}${a.cur && a.cur !== 'BRL' ? ' · ' + esc(a.cur) : ''} · ${esc(accStatus(a))}</span></div></div>
      <div class="kpi" style="margin:16px 0"><div class="lbl">${a.type === 'cartao' ? 'Total usado no cartão' : 'Saldo'}</div><div class="v num ${b < 0 ? 'neg' : ''}" style="font-size:32px">${esc(F.fmtCur(a.type === 'cartao' ? -b : b, a.cur))}</div></div>`;
  if (a.type === 'cartao' && a.limit) { const used = Math.max(0, -b); h += `<div class="small">Limite disponível ${esc(F.fmt(a.limit - used))} de ${esc(F.fmt(a.limit))}</div><div class="bar"><i class="${used > a.limit ? 'over' : ''}" style="width:${Math.min(100, used / a.limit * 100).toFixed(1)}%"></i></div>`; }
  h += `<div class="row" style="margin-top:14px"><button data-a="check" data-id="${esc(a.id)}">${ic('i-check')}Conferir saldo</button><button data-a="acc" data-id="${esc(a.id)}">${ic('i-pen')}Editar</button><button class="ghost" data-a="facc" data-id="${esc(a.id)}">Ver todas as transações</button></div></div>`;
  if (a.type === 'cartao') {
    const inv = F.invoices(a, S.txs), today = F.today();
    h += `<div class="card"><div class="hd"><h2>Faturas</h2>${!a.closeDay ? '<button class="ghost" data-a="acc" data-id="' + esc(a.id) + '">Informar fechamento e vencimento</button>' : ''}</div>`;
    const payable = inv.filter(v => v.open > 0).map(v => v.month).sort()[0];
    h += inv.length ? `<div class="list">${inv.slice(0, 12).map(v => {
      const st = v.open <= 0 ? '<span class="tag">paga</span>' : today > v.due ? '<span class="tag n">vencida</span>' : today > v.close ? '<span class="tag w">fechada</span>' : v.month === F.invoiceMonth(a, today) ? '<span class="tag">aberta</span>' : '<span class="tag w">futura</span>';
      return `<div class="li wrap" style="cursor:default"><span class="av">${ic('i-card')}</span><span class="t"><b>${esc(cap(mLong(v.month)))} ${st}</b><span>Fecha ${esc(dShort(v.close))} · vence ${esc(dShort(v.due))} · ${v.items.length} compra(s)${v.paid ? ' · pago ' + esc(F.fmt(v.paid)) : ''}</span></span><span class="r amt num">${esc(F.fmt(v.total))}</span></div>${v.month === payable ? `<div class="row" style="padding:0 4px 12px 56px"><button class="pri" data-a="payinv" data-id="${esc(a.id)}" data-m="${esc(v.month)}">Pagar ${esc(F.fmt(v.open))}</button>${a.payFrom ? `<span class="small">com ${esc(accName(a.payFrom))}</span>` : ''}</div>` : ''}`;
    }).join('')}</div>` : '<p class="empty">Nenhuma compra no cartão ainda.</p>';
    h += '<p class="small">Compras entram na fatura pelo dia de fechamento. Pagar a fatura é uma transferência da conta corrente para o cartão, então não conta como gasto duas vezes.</p></div>';
  }
  h += `<div class="card"><h2>Últimas transações</h2>${txs.length ? `<div class="list">${txs.slice(0, 30).map(t => txRow(t, a.id)).join('')}</div>` : '<p class="empty">Nenhuma transação nesta conta.</p>'}</div></div>`;
  return h;
}

function vPlanejar() {
  const m = UI.month, spend = F.spendByCat(S.txs, m, S.cats), sp = Object.fromEntries(spend.map(s => [s.cat, s.amt]));
  const tops = S.cats.filter(c => !c.parent && c.kind === 'out' && !c.hidden);
  const totB = tops.reduce((s, c) => s + (S.budgets[c.id] || 0), 0), totS = spend.reduce((s, x) => s + x.amt, 0);
  const totSB = tops.filter(c => S.budgets[c.id]).reduce((s, c) => s + (sp[c.id] || 0), 0);
  const st = F.recurringStatus(S.recs, S.txs, m), sug = F.detectRecurring(S.txs, m, S.recs).slice(0, 5);
  const recTot = S.recs.filter(r => r.active !== false && (r.kind || 'out') === 'out').reduce((s, r) => s + r.amt, 0);
  return `<div class="stack"><div class="row">${monthNav()}</div>
    <div class="grid g2">
    <div class="card"><div class="hd"><h2>Orçamento do mês</h2><span class="num sub">${esc(F.fmt(totS))} gastos no mês</span></div>
      ${totB ? `<div class="small">Nas categorias com limite: ${esc(F.fmt(totSB))} de ${esc(F.fmt(totB))}</div><div class="bar" style="margin-bottom:12px"><i class="${totSB > totB ? 'over' : ''}" style="width:${Math.min(100, totSB / totB * 100).toFixed(1)}%"></i></div>` : '<p class="small">Digite quanto quer gastar por mês em cada categoria. O limite vale para todos os meses.</p>'}
      ${tops.map(c => { const b = S.budgets[c.id] || 0, s = sp[c.id] || 0; return `<div class="catrow"><span class="av">${catIcon(c.id, 'out')}</span><span><b>${esc(c.name)}</b><br><span class="small num">${esc(F.fmt(s))} gasto${b ? (s > b ? ' · passou ' + esc(F.fmt(s - b)) : ' · sobra ' + esc(F.fmt(b - s))) : ''}</span></span>
        <input id="bud-${esc(F.slug(c.id))}" data-budget="${esc(c.id)}" inputmode="decimal" value="${b ? esc(F.fmtPlain(b)) : ''}" placeholder="limite" style="width:110px;text-align:right" aria-label="Limite de ${esc(c.name)}">${b ? `<div class="bar"><i class="${s > b ? 'over' : ''}" style="width:${Math.min(100, s / b * 100).toFixed(1)}%"></i></div>` : ''}</div>`; }).join('')}</div>
    <div class="card"><div class="hd"><h2>Contas fixas e assinaturas</h2><span class="num sub">${esc(F.fmt(recTot))}/mês</span></div>
      ${st.length ? `<div class="list">${st.map(r => `<button class="li" data-a="rec" data-id="${esc(r.rec.id)}"><span class="av">${r.paid ? ic('i-check') : ic('i-cal')}</span><span class="t"><b>${esc(r.rec.name)}</b><span>${r.paid ? 'Paga em ' + esc(dShort(r.tx.date)) : 'Vence dia ' + esc(r.due.slice(8))}${r.rec.acc ? ' · ' + esc(accName(r.rec.acc)) : ''}</span></span><span class="r"><span class="amt num">${esc(F.fmt(r.rec.amt))}</span><small>${r.paid ? 'paga' : 'pendente'}</small></span></button>`).join('')}</div>` : '<p class="empty">Nenhuma conta fixa cadastrada.</p>'}
      <button data-a="newrec" style="margin-top:10px">${ic('i-plus')}Nova conta fixa</button>
      ${sug.length ? `<h3 style="margin:22px 0 4px">Parecem se repetir todo mês</h3><p class="small">Encontrei nos últimos meses. Adicione para acompanhar o vencimento.</p><div class="list">${sug.map((r, i) => `<div class="li" style="cursor:default"><span class="av">${catIcon(r.cat, 'out')}</span><span class="t"><b>${esc(r.name)}</b><span>por volta do dia ${r.day}</span></span><span class="r num">${esc(F.fmt(r.amt))}</span><button data-a="addsug" data-id="${i}">Adicionar</button></div>`).join('')}</div>` : ''}
    </div></div></div>`;
}

function vAjustes() {
  const r = rates();
  return `<div class="stack">
    ${syncCard()}
    <div class="card"><h2>Seus dados</h2><p class="small">${S.txs.length} transação(ões), ${S.accounts.length} conta(s). Baixe uma cópia quando quiser: a planilha abre no Excel e no Google Planilhas; a cópia de segurança guarda tudo.</p>
      <div class="row"><button data-a="csvall">${ic('i-download')}Baixar planilha completa</button><button data-a="json">${ic('i-download')}Baixar cópia de segurança</button><label class="btn ghost">${ic('i-upload')}Restaurar cópia<input type="file" id="restore" accept=".json,application/json" hidden></label></div></div>
    <div class="card"><div class="hd"><h2>Contas</h2><button data-a="newacc">${ic('i-plus')}Nova conta</button></div>
      ${S.accounts.length ? `<div class="list">${S.accounts.map(a => `<button class="li" data-a="acc" data-id="${esc(a.id)}">${accAv(a)}<span class="t"><b>${esc(a.name)}${a.archived ? ' <span class="tag w">arquivada</span>' : ''}</b><span>${esc(F.ACCOUNT_TYPES[a.type] || '')} · começa em ${esc(F.fmtDate(a.openingDate))} com ${esc(F.fmtCur(a.opening, a.cur))}</span></span>${ic('i-right')}</button>`).join('')}</div>` : '<p class="empty">Nenhuma conta.</p>'}</div>
    <div class="card"><h2>Cotações para o patrimônio</h2><p class="small">Contas em dólar ou euro entram no patrimônio por esta cotação. Atualize quando quiser.</p>
      <div class="fields"><label>US$ 1 em reais<input id="rate-usd" data-rate="USD" inputmode="decimal" value="${r.USD ? esc(String(r.USD).replace('.', ',')) : ''}" placeholder="ex.: 5,40"></label><label>€ 1 em reais<input id="rate-eur" data-rate="EUR" inputmode="decimal" value="${r.EUR ? esc(String(r.EUR).replace('.', ',')) : ''}" placeholder="ex.: 6,10"></label></div></div>
    <div class="card"><div class="hd"><h2>Categorias</h2><button data-a="newcat">${ic('i-plus')}Nova</button></div>
      ${!S.cats.length ? `<div class="note">Nenhuma categoria. <button data-a="seedcats">Criar as categorias padrão</button></div>` : ''}
      ${['out', 'in'].map(kind => `<h3 style="margin:14px 0 6px">${kind === 'out' ? 'Gastos' : 'Receitas'}</h3><div class="list">${S.cats.filter(c => !c.parent && c.kind === kind).map(p => {
        const kids = S.cats.filter(c => c.parent === p.id);
        return `<div class="li" style="cursor:default;align-items:flex-start"><span class="av">${catIcon(p.id, kind)}</span><span class="t"><b${p.hidden ? ' style="opacity:.5"' : ''}>${esc(p.name)}</b><span style="white-space:normal">${kids.map(k => `<a href="#ajustes" data-a="cat" data-id="${esc(k.id)}"${k.hidden ? ' style="opacity:.5"' : ''}>${esc(k.name)}</a>`).join(' · ')}</span></span><button class="ghost" data-a="cat" data-id="${esc(p.id)}">Editar</button>${kind === 'out' ? `<button class="ghost" data-a="sub" data-id="${esc(p.id)}">+ Sub</button>` : ''}</div>`;
      }).join('')}</div>`).join('')}
      <p class="small">Categorias dizem que tipo de necessidade o dinheiro atendeu. Pessoas, lojas e ocasiões ficam em "Para quem" e nas tags.</p></div>

  </div>`;
}

// ---------- onde os dados ficam: GitHub (todos os aparelhos) ou só este aparelho ----------
const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';
function guessRepo() {
  const c = DB && DB.config(); if (c) return c.repo;
  const h = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i);
  return h ? h[1] + '/financas-dados' : '';
}
function vConectar() {
  const first = !DB.isSetup();
  return `<div class="stack" style="max-width:640px">
    ${first ? `<div class="card"><h2>Bem-vinda ao seu app de finanças</h2><p class="sub">Antes de começar, escolha onde guardar os seus dados. Você pode mudar depois em Ajustes.</p></div>` : ''}
    <div class="card"><h2>Guardar no GitHub (recomendado)</h2>
      <p class="small">Os dados ficam no seu repositório privado e aparecem no celular e no PC. Cada aparelho também guarda uma cópia, então o app funciona sem internet e envia tudo quando ela volta.</p>
      <ol class="steps">
        <li>Abra <a href="${TOKEN_URL}" target="_blank" rel="noopener">criar chave no GitHub</a>.</li>
        <li>Em <b>Token name</b>, escreva <b>Finanças</b> e, em <b>Expiration</b>, escolha a validade mais longa. Quando ela vencer, o app avisa e você cria outra.</li>
        <li>Em <b>Repository access</b>, marque <b>Only select repositories</b> e escolha <b>financas-dados</b>.</li>
        <li>Em <b>Permissions</b>, abra <b>Repository permissions</b> e mude <b>Contents</b> para <b>Read and write</b>.</li>
        <li>Clique em <b>Generate token</b>, copie a chave e cole abaixo.</li>
      </ol>
      <div class="fields"><label>Repositório<input id="crepo" value="${esc(guessRepo())}" placeholder="seu-usuario/financas-dados" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <label>Chave do GitHub<input id="ctoken" type="password" placeholder="github_pat_…" autocomplete="off" spellcheck="false"></label></div>
      <p class="small">A chave fica guardada só neste aparelho e só abre o repositório que você escolheu.</p>
      <p class="neg" id="cerr" role="alert"></p>
      <div class="row"><button class="pri" data-a="connect">${ic('i-check')}Conectar</button>${!first ? `<button class="ghost" data-a="cancelconn">Voltar</button>` : ''}</div></div>
    ${first ? `<div class="card"><h2>Usar só neste aparelho</h2><p class="small">Bom para experimentar. Os dados ficam apenas neste navegador; se ele for limpo, eles se perdem. Você pode conectar ao GitHub depois sem perder nada.</p>
      <button data-a="localonly">Começar só neste aparelho</button></div>` : ''}
  </div>`;
}
const hhmm = iso => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
function syncCard() {
  const c = DB.config(), st = DB.status(), n = DB.pending();
  if (!c) return `<div class="card"><h2>Sincronização</h2><p class="small">Seus dados estão só neste aparelho. Conecte ao GitHub para ter uma cópia segura e usar no celular e no PC.</p>
    <button class="pri" data-a="toconn">Conectar ao GitHub</button></div>`;
  return `<div class="card"><h2>Sincronização</h2>
    <p class="small">Guardado no repositório privado <b>${esc(c.repo)}</b> e em cada aparelho conectado.
    ${st.state === 'error' || st.state === 'offline' ? `<br><b class="neg">${esc(statusText(st, n))}</b>` : ''}
    ${st.last ? '<br>Última sincronização: ' + esc(hhmm(st.last)) + '.' : ''}${n ? ` ${n} alteração(ões) esperando envio.` : ''}</p>
    <div class="row"><button data-a="syncnow" ${st.state === 'syncing' ? 'disabled' : ''}>${ic('i-swap')}${st.state === 'syncing' ? 'Sincronizando…' : 'Sincronizar agora'}</button>
    <button class="ghost" data-a="toconn">Trocar a chave</button>
    <button class="ghost" data-a="unlink">Desconectar este aparelho</button></div></div>`;
}
function statusText(st, pending) {
  switch (st.state) {
    case 'syncing': return 'Sincronizando…';
    case 'offline': return 'Sem internet: salvo neste aparelho';
    case 'error': return st.msg || 'Não consegui sincronizar';
    case 'local': return 'Só neste aparelho';
    default: return pending ? 'Salvando…' : '';
  }
}
const VIEWS = { inicio: [vInicio, 'Início', drawInicio], transacoes: [vTransacoes, 'Transações'], revisar: [vRevisar, 'Revisar'], contas: [vContas, 'Contas e cartão'], planejar: [vPlanejar, 'Planejamento'], ajustes: [vAjustes, 'Ajustes'], conectar: [vConectar, 'Seus dados'] };
