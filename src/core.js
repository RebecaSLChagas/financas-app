/* Lógica pura do app financeiro. Sem acesso a banco nem a tela. */
(function (root) {
  'use strict';
  const F = {};

  // ---------- dinheiro (sempre centavos inteiros) ----------
  F.parseMoney = function (s) {
    if (s == null) return null;
    let t = String(s).replace(/[R$\s ]/g, '');
    if (!t) return null;
    const neg = /^-|^\(.*\)$/.test(t) || /-$/.test(t);
    t = t.replace(/[()\-+]/g, '');
    const lc = t.lastIndexOf(','), ld = t.lastIndexOf('.');
    let dec = -1;
    if (lc > -1 && ld > -1) dec = Math.max(lc, ld);
    else dec = Math.max(lc, ld);
    // um único separador seguido de exatamente 3 dígitos é de milhar (dinheiro não tem 3 casas)
    if (dec > -1 && !(lc > -1 && ld > -1) && (t.length - dec - 1 === 3 || t.split(t[dec]).length > 2)) dec = -1;
    let ip = dec > -1 ? t.slice(0, dec) : t, fp = dec > -1 ? t.slice(dec + 1) : '';
    ip = ip.replace(/[.,]/g, '');
    if (!/^\d*$/.test(ip) || !/^\d*$/.test(fp) || (ip + fp) === '') return null;
    const cents = parseInt(ip || '0', 10) * 100 + Math.round(parseFloat('0.' + (fp || '0')) * 100);
    return neg ? -cents : cents;
  };

  const NF = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  F.fmt = function (c) {
    const v = Math.abs(c || 0) / 100;
    return (c < 0 ? '-' : '') + 'R$ ' + NF.format(v);
  };
  F.CUR = { BRL: 'R$', USD: 'US$', EUR: '€' };
  F.fmtCur = (c, cur) => !cur || cur === 'BRL' ? F.fmt(c) : (c < 0 ? '-' : '') + F.CUR[cur] + ' ' + NF.format(Math.abs(c || 0) / 100);
  F.toBRL = (c, cur, rates) => !cur || cur === 'BRL' ? c : Math.round(c * ((rates && rates[cur]) || 0));
  F.fmtPlain = c => NF.format((c || 0) / 100);

  // ---------- datas ----------
  F.today = function () {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  F.monthKey = d => d.slice(0, 7);
  F.fmtDate = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '';
  F.newId = function () {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  };

  // ---------- saldos ----------
  F.balance = function (acc, txs, upTo) {
    let b = acc.opening || 0;
    const start = acc.openingDate || '';
    for (const t of txs) {
      if (!t || (start && t.date < start) || (upTo && t.date > upTo)) continue;
      if (t.from === acc.id && (t.kind === 'out' || t.kind === 'transfer')) b -= t.amt;
      if (t.to === acc.id && (t.kind === 'in' || t.kind === 'transfer')) b += (t.kind === 'transfer' && t.amt2) || t.amt;
    }
    return b;
  };

  F.checkDiff = function (acc, txs) {
    const cs = (acc.checks || []).slice().sort((a, b) => a.date < b.date ? -1 : 1);
    if (!cs.length) return null;
    const c = cs[cs.length - 1];
    const computed = F.balance(acc, txs, c.date);
    return { date: c.date, bal: c.bal, computed, diff: computed - c.bal };
  };

  // ---------- leitura de extratos ----------
  function ofxDate(s) {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(s || '');
    return m ? m[1] + '-' + m[2] + '-' + m[3] : null;
  }
  function tag(block, name) {
    const m = new RegExp('<' + name + '>([^<\\r\\n]*)', 'i').exec(block);
    return m ? m[1].trim() : '';
  }
  F.parseOFX = function (text) {
    const out = [];
    const re = /<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi;
    let m;
    while ((m = re.exec(text))) {
      const b = m[1];
      const date = ofxDate(tag(b, 'DTPOSTED'));
      const amt = F.parseMoney(tag(b, 'TRNAMT'));
      if (!date || amt == null) continue;
      const name = tag(b, 'NAME'), memo = tag(b, 'MEMO');
      const desc = [name, memo].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' - ');
      out.push({ date, amt, id: tag(b, 'FITID'), desc: desc || tag(b, 'TRNTYPE') });
    }
    return out;
  };

  function splitCSV(line, sep) {
    const cells = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    return cells.map(c => c.trim());
  }
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  function csvDate(s) {
    let m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
    if (m) return m[3] + '-' + m[2] + '-' + m[1];
    m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    return m ? m[1] + '-' + m[2] + '-' + m[3] : null;
  }
  F.parseCSV = function (text) {
    const lines = String(text).replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
    if (!lines.length) return [];
    const sep = (lines[0].split(';').length > lines[0].split(',').length) ? ';' : ',';
    const head = splitCSV(lines[0], sep).map(norm);
    const find = names => head.findIndex(h => names.includes(h));
    const iD = find(['data', 'date', 'data lancamento', 'data de lancamento']);
    const iV = find(['valor', 'amount', 'valor (r$)', 'quantia']);
    const iI = find(['identificador', 'id', 'fitid']);
    const iT = find(['descricao', 'title', 'description', 'historico', 'lancamento', 'estabelecimento']);
    if (iD < 0 || iV < 0) throw new Error('Não encontrei as colunas de data e valor neste CSV. Tente o extrato em OFX.');
    const out = [];
    for (const l of lines.slice(1)) {
      const c = splitCSV(l, sep);
      const date = csvDate(c[iD] || ''), amt = F.parseMoney(c[iV]);
      if (!date || amt == null) continue;
      out.push({ date, amt, id: iI > -1 ? (c[iI] || '') : '', desc: iT > -1 ? (c[iT] || '') : '' });
    }
    return out;
  };

  F.parseStatement = function (name, text) {
    return /\.ofx$/i.test(name) || /<OFX>/i.test(text) ? F.parseOFX(text) : F.parseCSV(text);
  };

  // ---------- conversão em transações ----------
  F.normDesc = s => norm(s).replace(/[0-9]+/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();

  F.toTxs = function (rows, acc, existing) {
    const have = new Set((existing || []).map(t => t && t.ext).filter(Boolean));
    const seen = {};
    return rows.map(r => {
      let key;
      if (r.id) key = acc.id + ':' + r.id;
      else {
        const base = acc.id + ':' + r.date + ':' + r.amt + ':' + F.normDesc(r.desc);
        seen[base] = (seen[base] || 0) + 1;
        key = base + '#' + seen[base];
      }
      const signed = acc.type === 'cartao' ? -r.amt : r.amt;
      const out = signed < 0;
      const tx = {
        id: F.newId(), date: r.date, desc: r.desc, amt: Math.abs(r.amt),
        kind: out ? 'out' : 'in', from: out ? acc.id : '', to: out ? '' : acc.id,
        cat: '', pay: acc.type === 'cartao' ? 'credito' : '', who: '', reimb: false, tags: [], note: '',
        status: 'review', src: 'import', ext: key, created: new Date().toISOString(),
      };
      return { tx, dup: have.has(key) };
    });
  };

  F.suggest = function (desc, history) {
    const k = F.normDesc(desc);
    if (!k) return null;
    let best = null;
    for (const t of history) {
      if (!t || t.status !== 'ok' || !t.cat || F.normDesc(t.desc) !== k) continue;
      if (!best || t.date >= best.date) best = t;
    }
    return best ? { cat: best.cat, who: best.who || '' } : null;
  };

  // ---------- categorias padrão ----------
  F.DEFAULT_CATEGORIES = [
    ['moradia', 'Moradia', ['Aluguel ou financiamento', 'Contas da casa', 'Manutenção e reparos', 'Casa e utensílios', 'Jardim']],
    ['alimentacao', 'Alimentação', ['Mercado', 'Refeições fora', 'Delivery e lanches']],
    ['transporte', 'Transporte', ['Combustível', 'Transporte público e apps', 'Manutenção do veículo', 'Documentos e taxas']],
    ['saude', 'Saúde', ['Farmácia', 'Consultas e exames', 'Plano de saúde', 'Suplementos e academia']],
    ['cuidados', 'Cuidados pessoais', ['Higiene e beleza', 'Cabelo e estética']],
    ['vestuario', 'Vestuário', ['Roupas', 'Calçados', 'Acessórios']],
    ['educacao', 'Educação', ['Mensalidades', 'Cursos e idiomas', 'Livros e material']],
    ['tecnologia', 'Tecnologia', ['Celular e telefone', 'Assinaturas digitais', 'Equipamentos']],
    ['lazer', 'Lazer e hobbies', ['Jogos', 'Arte e criação', 'Passeios e saídas', 'Viagens']],
    ['presentes', 'Presentes e comemorações', ['Presentes', 'Festas e datas', 'Doações']],
    ['familia', 'Família e pets', ['Ajuda a familiares', 'Filhos e dependentes', 'Pets']],
    ['trabalho', 'Trabalho e negócios', ['Insumos e mercadorias', 'Ferramentas de trabalho']],
    ['financas', 'Finanças', ['Tarifas e juros', 'Impostos', 'Seguros']],
  ];
  F.DEFAULT_INCOME = [['trabalho', 'Trabalho'], ['bolsas', 'Bolsas e auxílios'], ['vendas', 'Vendas e negócios'],
    ['rendimentos', 'Rendimentos'], ['presentes', 'Presentes e mesada'], ['outras', 'Outras receitas']];
  F.slug = s => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  F.defaultCategories = function () {
    const list = [];
    for (const [id, name, subs] of F.DEFAULT_CATEGORIES) {
      list.push({ id: 'g:' + id, name, parent: '', kind: 'out' });
      for (const s of subs) list.push({ id: 'g:' + id + '/' + F.slug(s), name: s, parent: 'g:' + id, kind: 'out' });
    }
    for (const [id, name] of F.DEFAULT_INCOME) list.push({ id: 'r:' + id, name, parent: '', kind: 'in' });
    return list;
  };

  F.ACCOUNT_TYPES = { corrente: 'Conta corrente', poupanca: 'Poupança', investimento: 'Investimentos', cripto: 'Cripto', carteira: 'Carteira digital', dinheiro: 'Dinheiro', cartao: 'Cartão de crédito' };
  F.PAY = { pix: 'Pix', debito: 'Débito', credito: 'Crédito', boleto: 'Boleto', dinheiro: 'Dinheiro', outro: 'Outro' };


  // ---------- v2: datas e meses ----------
  F.addMonths = function (date, n) {
    const y = +date.slice(0, 4), m = +date.slice(5, 7) - 1 + n, d = +date.slice(8, 10);
    const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
    const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
    return yy + '-' + String(mm + 1).padStart(2, '0') + '-' + String(Math.min(d, last)).padStart(2, '0');
  };
  F.lastDay = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
  F.dayDiff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 864e5);
  F.monthsBack = function (month, n) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) out.push(F.addMonths(month + '-01', -i).slice(0, 7));
    return out;
  };

  // ---------- v2: duplicatas aproximadas e transferências ----------
  // Mesmo valor e mesma conta, até 2 dias de distância, e descrição parecida ou origem diferente (manual x extrato)
  F.isLikelyDup = function (tx, existing) {
    const acc = tx.kind === 'in' ? tx.to : tx.from;
    return existing.some(e => e && e.id !== tx.id && e.amt === tx.amt && Math.abs(F.dayDiff(e.date, tx.date)) <= 2 &&
      ((tx.kind === 'in' && (e.to === acc) && (e.kind === 'in' || e.kind === 'transfer')) ||
       (tx.kind !== 'in' && (e.from === acc) && (e.kind === 'out' || e.kind === 'transfer'))) &&
      ((e.ext && e.ext === tx.ext) || F.normDesc(e.desc) === F.normDesc(tx.desc) || e.src !== tx.src || e.kind === 'transfer'));
  };
  // Uma saída numa conta e uma entrada de mesmo valor noutra conta, até 3 dias: é transferência
  F.findTransferPair = function (tx, pool) {
    if (tx.kind === 'transfer') return null;
    let best = null, bestGap = 99;
    for (const e of pool) {
      if (!e || e.id === tx.id || e.kind === 'transfer' || e.amt !== tx.amt || e.kind === tx.kind) continue;
      const a = tx.kind === 'out' ? tx.from : tx.to, b = e.kind === 'out' ? e.from : e.to;
      if (!a || !b || a === b) continue;
      const gap = Math.abs(F.dayDiff(e.date, tx.date));
      if (gap <= 3 && gap < bestGap) { best = e; bestGap = gap; }
    }
    return best;
  };
  F.mergeTransfer = function (a, b) {
    const out = a.kind === 'out' ? a : b, inn = a.kind === 'out' ? b : a;
    return { ...out, kind: 'transfer', from: out.from, to: inn.to, cat: '', who: '', reimb: false,
      desc: out.desc || inn.desc, date: out.date < inn.date ? out.date : inn.date, status: 'ok' };
  };

  // ---------- v2: parcelas ----------
  F.parseInstallment = function (desc) {
    const m = /(?:parcela\s*)?\b(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\b/i.exec(desc || '');
    if (!m) return null;
    const i = +m[1], n = +m[2];
    return i >= 1 && n >= 2 && i <= n && n <= 48 ? { i, n } : null;
  };
  F.splitInstallments = function (tx, n) {
    const total = tx.amt, base = Math.floor(total / n), rest = total - base * n, group = F.newId();
    return Array.from({ length: n }, (_, k) => ({ ...tx, id: F.newId(), amt: base + (k < rest ? 1 : 0),
      date: F.addMonths(tx.date, k), desc: (tx.desc || '') + ' (' + (k + 1) + '/' + n + ')', inst: { group, i: k + 1, n } }));
  };

  // ---------- v2: fatura do cartão ----------
  // Compra com dia > fechamento cai na fatura do mês seguinte. Vencimento no dia de vencimento do mês da fatura
  // (ou do mês seguinte, se o vencimento for antes do fechamento).
  F.invoiceMonth = function (acc, date) {
    const close = acc.closeDay || 31;
    return +date.slice(8, 10) > close ? F.addMonths(date.slice(0, 7) + '-01', 1).slice(0, 7) : date.slice(0, 7);
  };
  // Pagamentos (entradas no cartão) quitam as faturas da mais antiga para a mais nova, como o banco faz.
  F.invoices = function (acc, txs) {
    const by = {};
    let pool = 0;
    for (const t of txs) {
      if (!t) continue;
      if (t.to === acc.id && (t.kind === 'in' || t.kind === 'transfer')) { pool += t.amt; continue; }
      if (!(t.from === acc.id && (t.kind === 'out' || t.kind === 'transfer'))) continue;
      const m = F.invoiceMonth(acc, t.date);
      const inv = by[m] = by[m] || { month: m, total: 0, paid: 0, items: [] };
      inv.total += t.amt; inv.items.push(t);
    }
    const list = Object.values(by).sort((a, b) => a.month < b.month ? -1 : 1);
    for (const v of list) { const p = Math.min(pool, v.total); v.paid = p; pool -= p; }
    if (list.length && pool) list[list.length - 1].paid += pool;
    const close = acc.closeDay || 31, due = acc.dueDay || close;
    const dayIn = (m, d) => m + '-' + String(Math.min(d, F.lastDay(m))).padStart(2, '0');
    return list.reverse().map(v => {
      const dueMonth = due > close ? v.month : F.addMonths(v.month + '-01', 1).slice(0, 7);
      return { ...v, close: dayIn(v.month, close), due: dayIn(dueMonth, due), open: v.total - v.paid };
    });
  };

  // ---------- v2: contas fixas ----------
  F.recurringStatus = function (recs, txs, month) {
    return recs.filter(r => r.active !== false).map(r => {
      const due = month + '-' + String(Math.min(r.day || 1, 28)).padStart(2, '0');
      const key = F.normDesc(r.name);
      const hit = txs.find(t => t && t.kind === (r.kind || 'out') && F.monthKey(t.date) === month &&
        ((key && F.normDesc(t.desc).includes(key)) || (r.cat && t.cat === r.cat && Math.abs(t.amt - r.amt) <= Math.max(100, r.amt * 0.1))));
      return { rec: r, due, paid: !!hit, tx: hit || null };
    }).sort((a, b) => a.due < b.due ? -1 : 1);
  };

  // ---------- v2: agregados ----------
  F.topCat = (catId, cats) => { const c = cats.find(x => x.id === catId); return c ? (c.parent || c.id) : ''; };
  F.spendByCat = function (txs, month, cats) {
    const by = {};
    for (const t of txs) {
      if (!t || t.kind !== 'out' || F.monthKey(t.date) !== month) continue;
      const k = F.topCat(t.cat, cats) || '';
      by[k] = (by[k] || 0) + t.amt;
    }
    return Object.entries(by).map(([cat, amt]) => ({ cat, amt })).sort((a, b) => b.amt - a.amt);
  };
  F.flow = function (txs, months) {
    return months.map(m => {
      let inn = 0, out = 0;
      for (const t of txs) if (t && F.monthKey(t.date) === m) { if (t.kind === 'in') inn += t.amt; else if (t.kind === 'out') out += t.amt; }
      return { month: m, in: inn, out };
    });
  };
  F.netWorth = function (accounts, txs, months, rates) {
    return months.map(m => {
      const last = m + '-' + String(F.lastDay(m)).padStart(2, '0');
      // saldo inicial = saldo no fim do dia anterior, então uma conta aberta em 01/01 já conta no fim de dezembro
      const next = F.addMonths(m + '-01', 1);
      return { month: m, value: accounts.filter(a => !a.archived && (!a.openingDate || a.openingDate <= next)).reduce((s, a) => s + F.toBRL(F.balance(a, txs, last), a.cur, rates), 0) };
    });
  };
  F.owedToMe = function (txs) {
    const by = {};
    for (const t of txs) {
      if (!t || !t.reimb || !t.who) continue;
      by[t.who] = (by[t.who] || 0) + (t.kind === 'out' ? t.amt : -t.amt);
    }
    return Object.entries(by).filter(([, v]) => v !== 0).map(([who, amt]) => ({ who, amt })).sort((a, b) => b.amt - a.amt);
  };

  // ---------- v2: resposta do Claude em transações ----------
  F.fromAI = function (items, accounts, defaultAcc) {
    const ids = new Set(accounts.map(a => a.id));
    const out = [];
    for (const it of Array.isArray(items) ? items : []) {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(it.date || '') ? it.date : null;
      const amt = typeof it.amount === 'number' ? Math.round(it.amount * 100) : F.parseMoney(String(it.amount || ''));
      if (!date || !amt) continue;
      const acc = ids.has(it.account) ? it.account : defaultAcc;
      const to = ids.has(it.to_account) ? it.to_account : '';
      const isTransfer = it.kind === 'transfer' && acc && to && acc !== to;
      const outflow = amt < 0;
      out.push({
        date, desc: String(it.description || '').slice(0, 200), amt: Math.abs(amt),
        kind: isTransfer ? 'transfer' : outflow ? 'out' : 'in',
        from: isTransfer ? acc : outflow ? (acc || '') : '', to: isTransfer ? to : outflow ? '' : (acc || ''),
        cat: isTransfer ? '' : String(it.category || ''), who: isTransfer ? '' : String(it.who || ''),
        pay: F.PAY[it.payment] ? it.payment : '', confident: it.confidence !== 'baixa',
        installment: F.parseInstallment(it.description), parts: it.parts > 1 ? Math.min(48, it.parts | 0) : 0,
      });
    }
    return out;
  };

  // ---------- v2: chaves, palpites e sugestões ----------
  F.extKey = (accId, t, seen) => {
    const base = accId + ':' + t.date + ':' + t.amt + ':' + F.normDesc(t.desc);
    seen[base] = (seen[base] || 0) + 1;
    return base + '#' + seen[base];
  };
  // Adivinha a conta de um arquivo pelo nome do arquivo, instituição e pistas de cartão.
  F.guessAccount = function (accounts, name, text) {
    const fn = norm(name || ''), body = norm(String(text || '').slice(0, 4000));
    const isCard = /creditcardmsgsrsv1|fatura|cartao de credito|\btitle\b/.test(fn + ' ' + body);
    const alias = { nubank: /\bnu_|nu pagamentos/, xp: /\bxp\b|xp invest/ };
    const hit = (a, hay) => [a.name, a.inst].filter(Boolean).some(k => {
      const w = norm(k).replace(/^(cartao|conta|poupanca)\s+/, '').split(/\s+/);
      return (w[0].length > 2 && hay.includes(w[0])) || [w[0], w[w.length - 1]].some(x => alias[x] && alias[x].test(hay));
    });
    const scored = accounts.filter(a => !a.archived).map(a => {
      let sc = (hit(a, fn) ? 3 : 0) + (hit(a, body) ? 1 : 0);
      if (a.tail && (fn + ' ' + body).includes(String(a.tail))) sc += 3;
      if (sc && (a.type === 'cartao') === isCard) sc += 1;
      return { a, sc };
    }).filter(x => x.sc).sort((x, y) => y.sc - x.sc);
    return scored.length && (scored.length === 1 || scored[0].sc > scored[1].sc) ? scored[0].a.id : '';
  };
  // Gastos que se repetem em pelo menos 2 dos 3 meses anteriores, com valor parecido, e ainda não são conta fixa.
  F.detectRecurring = function (txs, month, recs) {
    const months = F.monthsBack(month, 4).slice(0, 3), by = {};
    const known = new Set((recs || []).map(r => F.normDesc(r.name)));
    for (const t of txs) {
      if (!t || t.kind !== 'out' || !months.includes(F.monthKey(t.date)) || t.inst) continue;
      const k = F.normDesc(t.desc); if (!k || known.has(k) || [...known].some(x => x && k.includes(x))) continue;
      (by[k] = by[k] || []).push(t);
    }
    return Object.entries(by).map(([k, l]) => {
      const ms = new Set(l.map(t => F.monthKey(t.date)));
      const amts = l.map(t => t.amt).sort((a, b) => a - b), med = amts[amts.length >> 1];
      const steady = l.every(t => Math.abs(t.amt - med) <= Math.max(500, med * 0.15));
      const last = l.reduce((a, b) => a.date > b.date ? a : b);
      return ms.size >= 2 && steady ? { name: last.desc, amt: med, day: +last.date.slice(8, 10), cat: last.cat, acc: last.from, kind: 'out' } : null;
    }).filter(Boolean).sort((a, b) => b.amt - a.amt);
  };
  F.toCSV = function (txs, accName, catName) {
    const q = v => { const x = String(v == null ? '' : v); return /[;"\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
    const head = ['data', 'descricao', 'tipo', 'valor', 'conta_origem', 'conta_destino', 'categoria', 'pagamento', 'para_quem', 'reembolsavel', 'tags', 'observacao', 'situacao'];
    const kinds = { in: 'entrada', out: 'saida', transfer: 'transferencia' };
    const rows = txs.filter(Boolean).slice().sort((a, b) => a.date < b.date ? -1 : 1).map(t => [t.date, t.desc, kinds[t.kind], F.fmtPlain(t.amt),
      t.from ? accName(t.from) : '', t.to ? accName(t.to) : '', t.cat ? catName(t.cat) : '', F.PAY[t.pay] || '', t.who, t.reimb ? 'sim' : '',
      (t.tags || []).join(', '), t.note, t.status === 'review' ? 'a revisar' : 'ok'].map(q).join(';'));
    return '\ufeff' + head.join(';') + '\n' + rows.join('\n') + '\n';
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = F; else root.Fin = F;
})(this);
