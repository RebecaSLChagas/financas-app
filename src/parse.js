/* Leitura sem IA: textos digitados ou ditados, notificações, extratos e faturas em PDF ou foto,
   categorias por palavras-chave e junção de dados entre aparelhos. Lógica pura, sem tela. */
(function (root) {
  'use strict';
  const F = typeof module !== 'undefined' && module.exports ? require('./core.js') : root.Fin;
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const MES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
  const pad = n => String(n).padStart(2, '0');

  // ---------- datas ----------
  // Ano mais provável para dia/mês sem ano: o mais recente que não passa de 40 dias no futuro.
  F.pickYear = function (d, m, today, years) {
    const ty = +today.slice(0, 4);
    const cands = (years && years.length ? years : [ty, ty - 1]).slice().sort((a, b) => b - a);
    for (const y of cands) { const dt = y + '-' + pad(m) + '-' + pad(d); if (F.dayDiff(dt, today) <= 40) return y; }
    return cands[cands.length - 1];
  };
  const validDate = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= F.lastDay(y + '-' + pad(m));
  // Procura uma data no começo da linha (ou em qualquer lugar, se anywhere). Devolve {date, len, index}.
  F.findDate = function (line, today, years, anywhere) {
    const s = norm(line);
    const res = [
      /(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/,
      /(\d{1,2})\s*(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?(?:\s*(?:de\s+)?(\d{4}))?/,
      /(\d{4})-(\d{2})-(\d{2})/,
    ];
    let best = null;
    res.forEach((re, k) => {
      const m = re.exec(s); if (!m) return;
      if (!anywhere && m.index > 2) return;
      let y, mo, d;
      if (k === 2) { y = +m[1]; mo = +m[2]; d = +m[3]; }
      else { d = +m[1]; mo = k === 0 ? +m[2] : MES[m[2]]; y = m[3] ? +(m[3].length === 2 ? '20' + m[3] : m[3]) : F.pickYear(d, mo, today, years); }
      if (!validDate(y, mo, d)) return;
      if (!best || m.index < best.index) best = { date: y + '-' + pad(mo) + '-' + pad(d), index: m.index, len: m[0].length };
    });
    return best;
  };

  // ---------- dinheiro ----------
  // Valores no formato brasileiro com centavos (1.234,56), com R$, sinal, parênteses ou D/C.
  const MONEY = /(\(?[-+−]?\s*(?:R\$\s*)?[-+−]?\s*\d{1,3}(?:\.\d{3})*,\d{2}\)?|\(?[-+−]?\s*(?:R\$\s*)?\d+,\d{2}\)?)(\s*[DC]\b)?/g;
  F.moneyTokens = function (line) {
    const out = []; let m;
    MONEY.lastIndex = 0;
    while ((m = MONEY.exec(line))) {
      const raw = m[1], dc = (m[2] || '').trim();
      const neg = /[-−]/.test(raw) || /^\(.*\)$/.test(raw.trim()) || dc === 'D';
      const pos = /\+/.test(raw) || dc === 'C';
      const v = F.parseMoney(raw.replace(/[()+−-]/g, '').replace(/R\$/, ''));
      if (v == null) continue;
      out.push({ v: Math.abs(v), sign: neg ? -1 : pos ? 1 : 0, index: m.index, len: m[0].length });
    }
    return out;
  };

  // ---------- palavras que dizem a direção ----------
  const OUT_W = /\b(compra|pagamento|pago|paguei|gastei|comprei|enviad|enviei|transferencia enviada|pix enviado|debito|tarifa|saque|boleto|iof|juros|anuidade|parcela|aplicacao|mandei)/;
  const IN_W = /\b(recebi|recebid|recebimento|credito em conta|salario|deposito|estorno|reembolso|rendimento|cashback|resgate|entrada|ganhei|devolu|vend[ia])/;
  const XFER_W = /\b(transferi|transfiro|apliquei|guardei|resgatei|movi|passei|mandei pra mim|para mim|pra mim|entre contas|mesma titularidade)\b/;
  const SKIP = /\b(saldo|total|limite|pagamento minimo|valor minimo|subtotal|resumo|vencimento|melhor dia|fatura anterior|encargos financeiros|cet\b|taxa de juros)/;

  // ---------- extratos e faturas (texto de PDF ou foto) ----------
  // Devolve itens no mesmo formato usado pela importação: {date, description, amount (reais, negativo = saiu), confidence}
  F.parseStatementText = function (text, opts) {
    const o = opts || {}, today = o.today || F.today(), isCard = !!o.isCard;
    const years = [...new Set((String(text).match(/\b20\d{2}\b/g) || []).map(Number))].filter(y => y <= +today.slice(0, 4) + 1);
    const items = [];
    let lastDate = null, section = 0;
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.replace(/\s+/g, ' ').trim(); if (!line) continue;
      const n = norm(line);
      const money = F.moneyTokens(line);
      const dt = F.findDate(line, today, years, false);
      if (!money.length) {
        if (/^(entradas|creditos|recebimentos|depositos|valores recebidos)\b/.test(n)) section = 1;
        else if (/^(saidas|debitos|pagamentos efetuados|compras|despesas|valores enviados)\b/.test(n)) section = -1;
        if (dt && n.length - dt.len < 14) lastDate = dt.date;
        continue;
      }
      if (SKIP.test(n)) { if (dt) lastDate = dt.date; continue; }
      const date = dt ? dt.date : lastDate;
      if (!date) continue;
      if (dt) lastDate = dt.date;
      const tok = money[0];
      let desc = line;
      const cut = [...money.map(m => [m.index, m.len])];
      if (dt && dt.index <= 2) cut.push([0, dt.index + dt.len]);
      cut.sort((a, b) => b[0] - a[0]).forEach(([i, l]) => { desc = desc.slice(0, i) + ' ' + desc.slice(i + l); });
      desc = desc.replace(/\s+/g, ' ').replace(/^[\s\-–—|:;,.]+|[\s\-–—|:;,]+$/g, '').trim();
      if (!desc || desc.length < 2) continue;
      const nd = norm(desc);
      let sign = tok.sign, sure = true;
      if (isCard) {
        // fatura: compras saem; pagamentos, estornos e créditos entram no cartão
        if (!sign) sign = /\b(pagamento|pgto|estorno|credito|reembolso|cashback|devolu)/.test(nd) ? 1 : -1;
        else if (tok.sign < 0 && !/\b(pagamento|estorno|credito)/.test(nd)) sign = -1;
        else if (tok.sign < 0) sign = 1;
      } else if (!sign) {
        if (IN_W.test(nd) && !/\benviad/.test(nd)) sign = 1;
        else if (OUT_W.test(nd)) sign = -1;
        else if (section) sign = section;
        else { sign = -1; sure = false; }
      }
      items.push({ date, description: desc.slice(0, 120), amount: sign * tok.v / 100, confidence: sure ? 'alta' : 'baixa' });
    }
    return items;
  };

  // ---------- texto digitado, ditado ou notificação colada ----------
  const PAYW = [[/\bpix\b/, 'pix'], [/\bdebito\b/, 'debito'], [/\b(credito|cartao)\b/, 'credito'], [/\bboleto\b/, 'boleto'], [/\b(dinheiro|especie|em maos)\b/, 'dinheiro']];
  const FILLER = new Set(['no', 'na', 'nos', 'nas', 'do', 'da', 'dos', 'das', 'de', 'com', 'em', 'pelo', 'pela', 'por', 'reais', 'real', 'r$', 'gastei', 'paguei', 'comprei', 'recebi', 'ganhei', 'foi', 'um', 'uma', 'o', 'a', 'os', 'as', 'pra', 'pro', 'para', 'ontem', 'hoje', 'anteontem', 'dia', 'e', 'que', 'meu', 'minha', 'conta', 'via', 'pix', 'debito', 'credito', 'cartao', 'boleto', 'dinheiro', 'transferi', 'mandei', 'enviei', 'apliquei', 'guardei', 'resgatei', 'vezes', 'x', 'parcelado', 'parcelada', 'mim', 'eu', 'à', 'ao', 'à vista', 'vista']);
  function accHits(n, accounts) {
    const all = accHits0(n, accounts), cardTalk = /\b(cartao|credito|fatura)\b/.test(n), out = [];
    for (const h of all) {
      const same = out.find(x => x.index === h.index);
      if (!same) out.push(h);
      else if ((h.a.type === 'cartao') === cardTalk && (same.a.type === 'cartao') !== cardTalk) out[out.indexOf(same)] = h;
    }
    return out;
  }
  function accHits0(n, accounts) {
    const hits = [];
    for (const a of accounts) {
      const keys = [a.name, a.inst].filter(Boolean).map(k => norm(k).replace(/^(cartao|conta|poupanca)\s+/, ''));
      for (const k of keys) {
        const w = k.split(/\s+/)[0];
        const re = new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b');
        const m = w.length > 1 && re.exec(n);
        if (m) { hits.push({ a, index: m.index, word: w }); break; }
      }
    }
    return hits;
  }
  // Um print ou notificação costuma quebrar um único lançamento em várias linhas: junta quando só uma linha tem valor.
  const NOTIF = /\b(compra aprovada|compra de|aprovada|pix (enviado|recebido)|voce (recebeu|pagou|enviou|transferiu)|transferencia (enviada|recebida|realizada)|comprovante|pagamento (efetuado|realizado))\b/;
  function quickBlocks(text) {
    const lines = String(text).split(/\r?\n|;/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (lines.length < 2) return lines;
    const hasValue = l => /\d/.test(norm(l).replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, ' ').replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ').replace(/\b(?:com )?final\s*\d{4}\b/g, ' ').replace(/\b(19|20)\d{2}\b/g, ' '));
    const withValue = lines.filter(hasValue).length;
    const all = lines.join(' '), n = norm(all);
    if (withValue === 1 && (/R\$\s*\d/i.test(all) || NOTIF.test(n))) return [all];
    return lines;
  }
  F.parseQuickText = function (text, accounts, opts) {
    const o = opts || {}, today = o.today || F.today();
    const accs = (accounts || []).filter(a => !a.archived);
    const items = [];
    for (const line of quickBlocks(text)) {
      let n = norm(line);
      // data
      let date = today, m;
      if (/\banteontem\b/.test(n)) date = F.addDays(today, -2);
      else if (/\bontem\b/.test(n)) date = F.addDays(today, -1);
      const dt = F.findDate(line, today, null, true);
      if (dt) date = dt.date;
      else if ((m = /\bdia (\d{1,2})\b/.exec(n))) { const d = +m[1]; let mm = today.slice(0, 7); if (d > +today.slice(8)) mm = F.addMonths(mm + '-01', -1).slice(0, 7); if (validDate(+mm.slice(0, 4), +mm.slice(5), d)) date = mm + '-' + pad(d); }
      // parcelas
      let parts = 0;
      if ((m = /\b(?:em\s+)?(\d{1,2})\s*x\b|\bparcelad[oa] em (\d{1,2})\b/.exec(n))) parts = +(m[1] || m[2]);
      // valor: o que tem R$, centavos ou "reais"; senão o último número que não é data nem parcela
      let s = n;
      if (dt) s = s.slice(0, dt.index) + ' ' + s.slice(dt.index + dt.len);
      s = s.replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ').replace(/\b(?:com )?final\s*\d{4}\b/g, ' ').replace(/\bdia \d{1,2}\b/, ' ').replace(/\b(?:em\s+)?\d{1,2}\s*x\b/, ' ').replace(/\bparcelad[oa] em \d{1,2}\b/, ' ').replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/, ' ');
      const nums = [];
      const re = /(r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(\s*mil\b)?(\s*(?:reais|conto|pila))?/g;
      while ((m = re.exec(s))) {
        let v = F.parseMoney(m[2]); if (v == null) continue;
        if (m[3]) v *= 1000;
        nums.push({ v, strong: !!(m[1] || m[4] || /,\d{2}$/.test(m[2])) });
      }
      const pick = nums.filter(x => x.strong).pop() || nums.pop();
      if (!pick || !pick.v) continue;
      // forma de pagamento
      let pay = '';
      for (const [r, k] of PAYW) if (r.test(n)) { pay = k; break; }
      // contas citadas
      const hits = accHits(n, accs).sort((x, y) => x.index - y.index);
      let kind = 'out';
      const notif = /\b(voce recebeu|recebeu um pix|pix recebido|transferencia recebida|deposito recebido)\b/.test(n);
      if (notif || IN_W.test(n)) kind = 'in';
      if (XFER_W.test(n) && hits.length >= 2) kind = 'transfer';
      if (/\b(apliquei|guardei)\b/.test(n) && hits.length === 1) kind = 'transfer';
      // conta: cartão quando falou de crédito
      let acc = '';
      const card = hits.find(h => h.a.type === 'cartao');
      if (pay === 'credito') {
        const cards = accs.filter(c => c.type === 'cartao'), inst = hits.length ? norm(hits[0].a.inst || '') : '';
        const c = card ? card.a : cards.find(c => inst && norm(c.inst || '') === inst) || (cards.length === 1 ? cards[0] : null);
        acc = c ? c.id : '';
      }
      const tail = /\bfinal\s*(\d{4})\b/.exec(n), byTail = tail && accs.find(a => a.tail && String(a.tail).slice(-4) === tail[1]);
      if (byTail) acc = byTail.id;
      if (!acc && hits.length) acc = (hits.find(h => h.a.type !== 'cartao') || hits[0]).a.id;
      let to = '';
      if (kind === 'transfer') {
        if (hits.length >= 2) { acc = hits[0].a.id; to = hits[1].a.id; if (/\b(pra|para|pro|no|na)\s+\S*\s*$/.test(n.slice(0, hits[0].index))) { acc = hits[1].a.id; to = hits[0].a.id; } }
        else { to = hits[0].a.id; acc = ''; }
      }
      // pessoa
      let who = '';
      if ((m = /\b(?:pra|para|pro|p\/)\s+(?:o |a |minha |meu |a minha |o meu )?([a-z]+(?: [a-z]+)?)/.exec(n)) && kind !== 'transfer') {
        const w = m[1].split(' ').filter(x => !FILLER.has(x) && !accHits(x, accs).length)[0];
        const orig = w && line.split(/\s+/).find(x => norm(x).replace(/[.,!?]+$/, '') === w);
        if (w && !/^(casa|mim|mercado|loja|farmacia|escola|faculdade|academia|igreja)$/.test(w)) { const o2 = (orig || w).replace(/[.,!?]+$/, ''); who = o2.charAt(0).toUpperCase() + o2.slice(1).toLowerCase(); }
      }
      // descrição
      let desc = '', nm;
      const titled = x => x === x.toUpperCase() ? x.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()) : x;
      const plain = line.replace(/R\$\s*[\d.,]+/g, ' ');
      if (/\bcompra\b/.test(n) && (nm = [...plain.matchAll(/\b(?:em|no estabelecimento|na loja)\s+([^\d,.;]{3,40}?)(?=\s*(?:[.,;]|$|\s+(?:no valor|valor|dia|às|as|para o|pro|no cartão|no cartao|com final|final)\b))/gi)].filter(x => !/^(seu|sua|um|uma|\d)/i.test(x[1])).pop())) desc = titled(nm[1].trim());
      else if (/\bpix\b/.test(n) && (nm = [...plain.matchAll(/\b(?:para|de)\s+(?!(?:de|da|do|para|pra)\s)([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ ]{2,39}?)(?=\s*(?:[.,;]|$|\s+(?:no valor|valor|em \d|dia)\b))/gi)].pop()) && !accHits(norm(nm[1]), accs).length) desc = (kind === 'in' ? 'Pix de ' : 'Pix para ') + titled(nm[1].trim());
      else {
        const accWords = new Set(hits.map(h => h.word));
        desc = line.split(/\s+/).filter(w => { const x = norm(w).replace(/[.,!?]+$/, ''); return x && !FILLER.has(x) && !accWords.has(x) && !/^(r\$)?\d[\d.,]*(x|mil|reais)?$/.test(x) && !/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(x); }).join(' ');
      }
      desc = desc.replace(/\s+/g, ' ').trim();
      if (who && new RegExp('\\b' + norm(who) + '\\b').test(norm(desc)) && norm(desc) !== norm(who)) desc = desc.replace(new RegExp('\\s*\\b(pra|para)?\\s*(minha|meu)?\\s*' + who + '\\b', 'i'), '').trim() || desc;
      if (who && norm(desc) === norm(who)) desc = (pay === 'pix' ? 'Pix para ' : 'Para ') + who;
      if (!desc) desc = kind === 'transfer' ? 'Transferência' : pay ? F.PAY[pay] : kind === 'in' ? 'Entrada' : 'Gasto';
      desc = desc.charAt(0).toUpperCase() + desc.slice(1);
      items.push({ date, description: desc, amount: (kind === 'in' ? 1 : -1) * pick.v / 100, account: acc, to_account: to, kind: kind === 'transfer' ? 'transfer' : 'normal', who, payment: pay, parts, confidence: acc ? 'alta' : 'baixa' });
    }
    return items;
  };
  F.addDays = (d, n) => { const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n)); return t.toISOString().slice(0, 10); };

  // ---------- categorias por palavras-chave (quando o histórico ainda não sabe) ----------
  F.KEYWORDS = [
    [/uber ?eats|ifood|rappi|ze delivery|delivery|lanche|lanchonete|pizza|hamburg|mc ?donald|burger king|bk |subway|habib|acai|sorvet|padaria|cafe|cafeteria|starbucks|doceria/, 'g:alimentacao/delivery-e-lanches'],
    [/supermerc|mercado(?! ?livre| ?pago)|atacad|assai|carrefour|pao de acucar|extra |hortifrut|sacolao|feira|acougue|dia supermercado|mart\b/, 'g:alimentacao/mercado'],
    [/restaurante|almoco|jantar|churrasc|bar |boteco|pub |self service|marmita|sushi|lanchonete/, 'g:alimentacao/refeicoes-fora'],
    [/\buber\b|\b99\s?(app|pop|taxi)?\b|cabify|taxi|metro|onibus|bilhete unico|passagem|brt|sptrans|recarga bu|top transporte/, 'g:transporte/transporte-publico-e-apps'],
    [/posto|combust|gasolina|etanol|shell|ipiranga|petrobras|\bbr distribuidora|ale combust/, 'g:transporte/combustivel'],
    [/oficina|mecanic|pneu|borracharia|lava ?jato|estacionamento|pedagio|sem parar|conectcar|veloe/, 'g:transporte/manutencao-do-veiculo'],
    [/ipva|licenciamento|detran|multa/, 'g:transporte/documentos-e-taxas'],
    [/farmac|drogaria|droga raia|drogasil|pague menos|panvel|remedio/, 'g:saude/farmacia'],
    [/consulta|clinica|laborator|exame|hospital|dentista|odonto|psicolog|terapia|medic/, 'g:saude/consultas-e-exames'],
    [/unimed|amil|hapvida|bradesco saude|sulamerica|plano de saude/, 'g:saude/plano-de-saude'],
    [/academia|smart ?fit|bluefit|crossfit|suplement|growth|whey/, 'g:saude/suplementos-e-academia'],
    [/cabeleire|salao|barbearia|manicure|estetica|depila/, 'g:cuidados/cabelo-e-estetica'],
    [/boticario|natura|sephora|perfum|cosmet|higiene|shampoo/, 'g:cuidados/higiene-e-beleza'],
    [/renner|riachuelo|c ?& ?a\b|cea |zara|hering|shein|roupa|camis|vestido/, 'g:vestuario/roupas'],
    [/calcad|sapat|tenis|centauro|netshoes|havaianas/, 'g:vestuario/calcados'],
    [/aluguel|condominio|financiamento imob/, 'g:moradia/aluguel-ou-financiamento'],
    [/energia|enel|cemig|copel|light |celpe|coelba|equatorial|agua|sabesp|saneamento|compesa|gas |comgas|internet|net virtua|vivo fibra|claro net/, 'g:moradia/contas-da-casa'],
    [/leroy|telhanorte|material de constru|ferragem|reforma|encanador|eletricista/, 'g:moradia/manutencao-e-reparos'],
    [/tok ?& ?stok|camicado|utensil|casas bahia|magazine|magalu|eletro/, 'g:moradia/casa-e-utensilios'],
    [/netflix|spotify|youtube|prime video|amazon prime|disney|hbo|max\.com|globoplay|deezer|apple\.com|icloud|google (one|storage|play)|chatgpt|openai|claude|anthropic|canva|adobe|notion|microsoft|office 365|dropbox/, 'g:tecnologia/assinaturas-digitais'],
    [/\bvivo\b|\bclaro\b|\btim\b|\boi\b|recarga celular|telefon/, 'g:tecnologia/celular-e-telefone'],
    [/kabum|pichau|terabyte|samsung|apple store|dell|lenovo|xiaomi|eletronic/, 'g:tecnologia/equipamentos'],
    [/mensalidade|faculdade|universidade|escola|colegio|matricula/, 'g:educacao/mensalidades'],
    [/curso|udemy|alura|coursera|duolingo|ingles|idioma|hotmart/, 'g:educacao/cursos-e-idiomas'],
    [/livraria|livro|amazon kindle|kindle|papelaria|saraiva|cultura/, 'g:educacao/livros-e-material'],
    [/steam|playstation|psn|xbox|nintendo|epic games|riot|game/, 'g:lazer/jogos'],
    [/cinema|cinemark|ingresso|teatro|show|museu|parque|passeio|sympla|eventim/, 'g:lazer/passeios-e-saidas'],
    [/hotel|pousada|airbnb|booking|latam|gol linhas|azul linhas|passagem aerea|decolar|123milhas/, 'g:lazer/viagens'],
    [/presente/, 'g:presentes/presentes'],
    [/doacao|dizimo|oferta|vaquinha|ong /, 'g:presentes/doacoes'],
    [/petshop|pet shop|petz|cobasi|racao|veterin/, 'g:familia/pets'],
    [/tarifa|anuidade|juros|iof|multa atraso|encargo/, 'g:financas/tarifas-e-juros'],
    [/imposto|darf|irpf|receita federal|das mei|iptu/, 'g:financas/impostos'],
    [/seguro/, 'g:financas/seguros'],
    [/salario|folha|pro ?labore|freela|honorario|servico prestado/, 'r:trabalho'],
    [/bolsa|auxilio|beneficio|inss/, 'r:bolsas'],
    [/rendimento|dividend|juros sobre capital|resgate.*lucro|remuneracao/, 'r:rendimentos'],
    [/venda|vendi|recebimento de cliente/, 'r:vendas'],
    [/cashback|reembolso|estorno/, 'r:outras'],
  ];
  F.guessCat = function (desc, kind, cats) {
    const n = ' ' + norm(desc) + ' ', want = kind === 'in' ? 'in' : 'out';
    for (const [re, id] of F.KEYWORDS) {
      if (!re.test(n)) continue;
      const c = cats.find(x => x.id === id) || cats.find(x => x.id === id.split('/')[0]);
      if (c && c.kind === want && !c.hidden) return c.id;
    }
    return '';
  };

  // ---------- junção de dados entre aparelhos ----------
  const ts = x => (x && (x._del || x.upd || x.created)) || '';
  // tx/AAAA-MM: junta lançamento a lançamento, vale o mais recente (exclusões ficam marcadas com _del)
  F.mergeDoc = function (path, a, b) {
    if (!a) return b; if (!b) return a;
    if (/^tx\//.test(path)) {
      const items = { ...(a.items || {}) };
      for (const [id, v] of Object.entries(b.items || {})) if (!items[id] || ts(v) > ts(items[id])) items[id] = v;
      return { ...a, ...b, items, _upd: [a._upd || '', b._upd || ''].sort().pop() };
    }
    return (b._upd || '') > (a._upd || '') ? b : a;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = F; else root.Fin = F;
})(this);
