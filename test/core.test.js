const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/core.js');

test('parseMoney', () => {
  assert.equal(F.parseMoney('1.234,56'), 123456);
  assert.equal(F.parseMoney('1234.56'), 123456);
  assert.equal(F.parseMoney('-45,9'), -4590);
  assert.equal(F.parseMoney('R$ 10'), 1000);
  assert.equal(F.parseMoney('0.1'), 10);
  assert.equal(F.parseMoney('1,234.56'), 123456);
  assert.equal(F.parseMoney('1.234'), 123400);
  assert.equal(F.parseMoney('1.234.567'), 123456700);
  assert.equal(F.parseMoney('12,5'), 1250);
  assert.equal(F.parseMoney(''), null);
  assert.equal(F.parseMoney('abc'), null);
});

test('fmt', () => {
  assert.equal(F.fmt(123456), 'R$ 1.234,56');
  assert.equal(F.fmt(-500), '-R$ 5,00');
  assert.equal(F.fmt(0), 'R$ 0,00');
});

const acc = { id: 'a1', opening: 10000, openingDate: '2027-01-01', type: 'corrente' };
const txs = [
  { id: 't1', date: '2027-01-02', amt: 2500, kind: 'out', from: 'a1' },
  { id: 't2', date: '2027-01-05', amt: 100000, kind: 'in', to: 'a1' },
  { id: 't3', date: '2027-01-06', amt: 30000, kind: 'transfer', from: 'a1', to: 'a2' },
  { id: 't4', date: '2026-12-30', amt: 999, kind: 'out', from: 'a1' },
];

test('balance counts transfers on both sides and ignores before opening', () => {
  assert.equal(F.balance(acc, txs), 10000 - 2500 + 100000 - 30000);
  assert.equal(F.balance({ id: 'a2', opening: 0, openingDate: '2027-01-01' }, txs), 30000);
  assert.equal(F.balance(acc, txs, '2027-01-03'), 7500);
});

test('checkDiff uses latest check', () => {
  const a = { ...acc, checks: [{ date: '2027-01-03', bal: 7500 }, { date: '2027-01-05', bal: 107000 }] };
  assert.deepEqual(F.checkDiff(a, txs), { date: '2027-01-05', bal: 107000, computed: 107500, diff: 500 });
  assert.equal(F.checkDiff(acc, txs), null);
});

test('parseOFX SGML, comma decimals, latin text', () => {
  const ofx = `OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20270102000000[-3:BRT]
<TRNAMT>-25,00
<FITID>abc1
<MEMO>Pão de açúcar
</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20270105</DTPOSTED><TRNAMT>1000.00</TRNAMT><FITID>abc2</FITID><NAME>Salario</NAME><MEMO>Empresa X</MEMO></STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  assert.deepEqual(F.parseOFX(ofx), [
    { date: '2027-01-02', amt: -2500, id: 'abc1', desc: 'Pão de açúcar' },
    { date: '2027-01-05', amt: 100000, id: 'abc2', desc: 'Salario - Empresa X' },
  ]);
});

test('parseCSV nubank conta', () => {
  const csv = 'Data,Valor,Identificador,Descrição\n02/01/2027,-25.00,id-1,"Compra no débito - Padaria, Centro"\n05/01/2027,1000.00,id-2,Transferência recebida';
  assert.deepEqual(F.parseCSV(csv), [
    { date: '2027-01-02', amt: -2500, id: 'id-1', desc: 'Compra no débito - Padaria, Centro' },
    { date: '2027-01-05', amt: 100000, id: 'id-2', desc: 'Transferência recebida' },
  ]);
});

test('parseCSV nubank fatura and semicolon format', () => {
  assert.deepEqual(F.parseCSV('date,title,amount\n2027-01-03,Ifood,45.90\n2027-01-10,Pagamento recebido,-100'), [
    { date: '2027-01-03', amt: 4590, id: '', desc: 'Ifood' },
    { date: '2027-01-10', amt: -10000, id: '', desc: 'Pagamento recebido' },
  ]);
  assert.deepEqual(F.parseCSV('Data;Descrição;Valor\n03/01/2027;Mercado;-1.234,50'), [
    { date: '2027-01-03', amt: -123450, id: '', desc: 'Mercado' },
  ]);
  assert.throws(() => F.parseCSV('a,b\n1,2'), /colunas/);
});

test('toTxs signs, dedup keys, existing marked, repeated rows kept', () => {
  const rows = [
    { date: '2027-01-03', amt: 4590, id: '', desc: 'Ifood' },
    { date: '2027-01-03', amt: 4590, id: '', desc: 'Ifood' },
    { date: '2027-01-10', amt: -10000, id: '', desc: 'Pagamento recebido' },
  ];
  const card = { id: 'c1', type: 'cartao' };
  const out = F.toTxs(rows, card, []);
  assert.equal(out.length, 3);
  assert.equal(out[0].tx.kind, 'out'); assert.equal(out[0].tx.from, 'c1'); assert.equal(out[0].tx.amt, 4590);
  assert.equal(out[2].tx.kind, 'in'); assert.equal(out[2].tx.to, 'c1');
  assert.notEqual(out[0].tx.ext, out[1].tx.ext);
  assert.ok(out.every(o => !o.dup && o.tx.status === 'review' && o.tx.src === 'import'));
  const again = F.toTxs(rows, card, out.map(o => o.tx));
  assert.ok(again.every(o => o.dup));
  const bank = F.toTxs([{ date: '2027-01-02', amt: -2500, id: 'x', desc: 'a' }], { id: 'b1', type: 'corrente' }, []);
  assert.equal(bank[0].tx.kind, 'out'); assert.equal(bank[0].tx.ext, 'b1:x');
});

test('suggest from most recent confirmed tx with same normalized desc', () => {
  const hist = [
    { date: '2027-01-01', desc: 'IFOOD *Restaurante 123', cat: 'alimentacao/delivery', who: '', status: 'ok' },
    { date: '2027-01-08', desc: 'Ifood *restaurante 987', cat: 'alimentacao/refeicoes', who: 'Mãe', status: 'ok' },
    { date: '2027-01-09', desc: 'Ifood *restaurante 555', cat: 'lazer', status: 'review' },
  ];
  assert.deepEqual(F.suggest('IFOOD *RESTAURANTE 42', hist), { cat: 'alimentacao/refeicoes', who: 'Mãe' });
  assert.equal(F.suggest('Uber', hist), null);
});

test('monthKey and newId', () => {
  assert.equal(F.monthKey('2027-03-15'), '2027-03');
  assert.match(F.newId(), /^[a-z0-9]{10,}$/);
});

// ---------- v2 ----------
test('addMonths clamps day and crosses years', () => {
  assert.equal(F.addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(F.addMonths('2027-12-15', 1), '2028-01-15');
  assert.equal(F.addMonths('2027-01-10', -1), '2026-12-10');
  assert.deepEqual(F.monthsBack('2027-02', 3), ['2026-12', '2027-01', '2027-02']);
  assert.equal(F.lastDay('2028-02'), 29);
});

test('isLikelyDup: same account, amount, 2 days, manual vs import', () => {
  const ex = [{ id: 'm', date: '2027-01-10', amt: 5000, kind: 'out', from: 'nu', desc: 'mercado', src: 'manual' }];
  assert.equal(F.isLikelyDup({ id: 'x', date: '2027-01-11', amt: 5000, kind: 'out', from: 'nu', desc: 'PAG*SUPERMERCADO', src: 'import' }, ex), true);
  assert.equal(F.isLikelyDup({ id: 'x', date: '2027-01-15', amt: 5000, kind: 'out', from: 'nu', desc: 'x', src: 'import' }, ex), false);
  assert.equal(F.isLikelyDup({ id: 'x', date: '2027-01-10', amt: 5000, kind: 'out', from: 'inter', desc: 'x', src: 'import' }, ex), false);
  // duas compras iguais no mesmo extrato não são duplicata uma da outra
  assert.equal(F.isLikelyDup({ id: 'x', date: '2027-01-10', amt: 5000, kind: 'out', from: 'nu', desc: 'cafe', src: 'import' },
    [{ id: 'y', date: '2027-01-10', amt: 5000, kind: 'out', from: 'nu', desc: 'padaria', src: 'import' }]), false);
});

test('findTransferPair and mergeTransfer', () => {
  const out = { id: 'o', date: '2027-01-10', amt: 20000, kind: 'out', from: 'nu', desc: 'Pix enviado Rebeca' };
  const pool = [{ id: 'i', date: '2027-01-11', amt: 20000, kind: 'in', to: 'inter', desc: 'Pix recebido' },
    { id: 'j', date: '2027-01-11', amt: 20000, kind: 'in', to: 'nu', desc: 'mesmo banco' }];
  const p = F.findTransferPair(out, pool);
  assert.equal(p.id, 'i');
  const m = F.mergeTransfer(out, p);
  assert.equal(m.kind, 'transfer'); assert.equal(m.from, 'nu'); assert.equal(m.to, 'inter'); assert.equal(m.date, '2027-01-10');
  assert.equal(F.findTransferPair({ ...out, amt: 1 }, pool), null);
});

test('installments', () => {
  assert.deepEqual(F.parseInstallment('LOJA X PARCELA 2/10'), { i: 2, n: 10 });
  assert.deepEqual(F.parseInstallment('Magalu 03 de 12'), { i: 3, n: 12 });
  assert.equal(F.parseInstallment('Uber 12/2027'), null);
  assert.equal(F.parseInstallment('padaria'), null);
  const parts = F.splitInstallments({ id: 'a', date: '2027-01-31', amt: 1000, desc: 'TV', kind: 'out', from: 'cc' }, 3);
  assert.deepEqual(parts.map(p => p.amt), [334, 333, 333]);
  assert.deepEqual(parts.map(p => p.date), ['2027-01-31', '2027-02-28', '2027-03-31']);
  assert.equal(parts[2].desc, 'TV (3/3)');
  assert.equal(new Set(parts.map(p => p.inst.group)).size, 1);
});

test('invoices by closing day, due date, payments', () => {
  const card = { id: 'cc', type: 'cartao', closeDay: 3, dueDay: 10 };
  const t = [
    { date: '2027-01-02', amt: 1000, kind: 'out', from: 'cc' },
    { date: '2027-01-04', amt: 2000, kind: 'out', from: 'cc' },
    { date: '2027-01-10', amt: 1000, kind: 'transfer', from: 'nu', to: 'cc' },
  ];
  assert.equal(F.invoiceMonth(card, '2027-01-03'), '2027-01');
  assert.equal(F.invoiceMonth(card, '2027-01-04'), '2027-02');
  const inv = F.invoices(card, t);
  assert.equal(inv.length, 2);
  assert.equal(inv[0].month, '2027-02'); assert.equal(inv[0].total, 2000); assert.equal(inv[0].close, '2027-02-03'); assert.equal(inv[0].due, '2027-02-10');
  assert.equal(inv[1].month, '2027-01'); assert.equal(inv[1].paid, 1000); assert.equal(inv[1].open, 0);
  // vencimento antes do fechamento: vence no mês seguinte
  const c2 = F.invoices({ id: 'cc', closeDay: 25, dueDay: 5 }, [{ date: '2027-01-02', amt: 1, kind: 'out', from: 'cc' }]);
  assert.equal(c2[0].due, '2027-02-05'); assert.equal(c2[0].close, '2027-01-25');
  assert.equal(F.invoices({ id: 'cc', closeDay: 31, dueDay: 31 }, [{ date: '2027-02-02', amt: 1, kind: 'out', from: 'cc' }])[0].close, '2027-02-28');
});

test('recurringStatus finds paid bills', () => {
  const recs = [{ id: 'r1', name: 'Netflix', amt: 4490, day: 15, cat: 'g:tecnologia/assinaturas-digitais' },
    { id: 'r2', name: 'Aluguel', amt: 100000, day: 5 }, { id: 'r3', name: 'X', amt: 1, active: false }];
  const t = [{ date: '2027-01-14', amt: 4490, kind: 'out', desc: 'NETFLIX.COM', from: 'cc' }];
  const st = F.recurringStatus(recs, t, '2027-01');
  assert.deepEqual(st.map(s => [s.rec.id, s.due, s.paid]), [['r2', '2027-01-05', false], ['r1', '2027-01-15', true]]);
});

test('aggregates: spendByCat, flow, netWorth, owedToMe', () => {
  const cats = F.defaultCategories();
  const t = [
    { date: '2027-01-02', amt: 1000, kind: 'out', cat: 'g:alimentacao/mercado', from: 'a' },
    { date: '2027-01-03', amt: 500, kind: 'out', cat: 'g:alimentacao', from: 'a' },
    { date: '2027-01-04', amt: 300, kind: 'out', cat: '', from: 'a', reimb: true, who: 'Mãe' },
    { date: '2027-01-05', amt: 9000, kind: 'in', to: 'a' },
    { date: '2027-01-06', amt: 100, kind: 'in', to: 'a', reimb: true, who: 'Mãe' },
    { date: '2027-02-01', amt: 50, kind: 'transfer', from: 'a', to: 'b' },
  ];
  assert.deepEqual(F.spendByCat(t, '2027-01', cats), [{ cat: 'g:alimentacao', amt: 1500 }, { cat: '', amt: 300 }]);
  assert.deepEqual(F.flow(t, ['2027-01', '2027-02']), [{ month: '2027-01', in: 9100, out: 1800 }, { month: '2027-02', in: 0, out: 0 }]);
  const accs = [{ id: 'a', opening: 0, openingDate: '2027-01-01' }, { id: 'b', opening: 100, openingDate: '2027-01-01' }];
  assert.deepEqual(F.netWorth(accs, t, ['2026-12', '2027-01', '2027-02']).map(x => x.value), [100, 7400, 7400]);
  assert.deepEqual(F.netWorth(accs, t, ['2026-11']).map(x => x.value), [0]);
  assert.deepEqual(F.owedToMe(t), [{ who: 'Mãe', amt: 200 }]);
});

test('fromAI maps Claude output to drafts', () => {
  const accs = [{ id: 'nu' }, { id: 'inter' }];
  const r = F.fromAI([
    { date: '2027-01-02', description: 'iFood', amount: -45.9, account: 'nu', category: 'g:alimentacao', payment: 'credito', confidence: 'alta' },
    { date: '2027-01-03', description: 'Salário', amount: '3.000,00', account: '?', confidence: 'baixa' },
    { date: '2027-01-04', description: 'Pix pra mim', amount: -200, account: 'nu', to_account: 'inter', kind: 'transfer' },
    { date: 'ontem', description: 'x', amount: 1 },
    { date: '2027-01-05', description: 'Loja 2/5', amount: -100 },
  ], accs, 'nu');
  assert.equal(r.length, 4);
  assert.deepEqual([r[0].kind, r[0].amt, r[0].from, r[0].pay, r[0].confident], ['out', 4590, 'nu', 'credito', true]);
  assert.deepEqual([r[1].kind, r[1].amt, r[1].to, r[1].confident], ['in', 300000, 'nu', false]);
  assert.deepEqual([r[2].kind, r[2].from, r[2].to, r[2].cat], ['transfer', 'nu', 'inter', '']);
  assert.deepEqual(r[3].installment, { i: 2, n: 5 });
});

test('currency: transfer with amt2, toBRL, fmtCur', () => {
  const t = [{ date: '2027-01-02', amt: 54000, amt2: 10000, kind: 'transfer', from: 'nu', to: 'nomad' }];
  assert.equal(F.balance({ id: 'nomad', opening: 0 }, t), 10000);
  assert.equal(F.balance({ id: 'nu', opening: 0 }, t), -54000);
  assert.equal(F.toBRL(10000, 'USD', { USD: 5.4 }), 54000);
  assert.equal(F.fmtCur(12345, 'USD'), 'US$ 123,45');
  const nw = F.netWorth([{ id: 'nomad', opening: 0, cur: 'USD' }, { id: 'nu', opening: 100000 }], t, ['2027-01'], { USD: 5 });
  assert.equal(nw[0].value, 100000 - 54000 + 50000);
});

test('guessAccount by file name and card hints', () => {
  const accs = [{ id: 'nu', name: 'Nubank', inst: 'Nubank', type: 'corrente' }, { id: 'nucc', name: 'Cartão Nubank', inst: 'Nubank', type: 'cartao' },
    { id: 'inter', name: 'Inter', inst: 'Inter', type: 'corrente' }];
  assert.equal(F.guessAccount(accs, 'NU_123_01JAN2027.csv', 'Data,Valor,Identificador,Descrição'), 'nu');
  assert.equal(F.guessAccount(accs, 'Nubank_2027-01-05.csv', 'date,title,amount'), 'nucc');
  assert.equal(F.guessAccount(accs, 'Extrato-Inter.pdf', ''), 'inter');
  assert.equal(F.guessAccount(accs, 'extrato.csv', ''), '');
});

test('detectRecurring finds steady monthly spends', () => {
  const t = [
    { date: '2026-11-10', amt: 5590, kind: 'out', desc: 'Spotify', from: 'cc' },
    { date: '2026-12-10', amt: 5590, kind: 'out', desc: 'Spotify', from: 'cc' },
    { date: '2026-12-11', amt: 1000, kind: 'out', desc: 'Padaria', from: 'cc' },
    { date: '2026-11-11', amt: 9000, kind: 'out', desc: 'Padaria', from: 'cc' },
  ];
  const r = F.detectRecurring(t, '2027-01', []);
  assert.deepEqual(r.map(x => [x.name, x.amt, x.day]), [['Spotify', 5590, 10]]);
  assert.equal(F.detectRecurring(t, '2027-01', [{ name: 'spotify' }]).length, 0);
});

test('toCSV escapes and orders', () => {
  const csv = F.toCSV([{ date: '2027-01-02', desc: 'a;b', kind: 'out', amt: 150, from: 'x', tags: [] }, { date: '2027-01-01', desc: 'c', kind: 'in', amt: 100, to: 'x' }], () => 'Nu', () => '');
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[1].startsWith('2027-01-01;c;entrada;1,00'));
  assert.ok(lines[2].includes('"a;b"'));
});

test('guessAccount prefers file name over bank names inside descriptions', () => {
  const accs = [{ id: 'nu', name: 'Nubank', inst: 'Nubank', type: 'corrente' }, { id: 'nucc', name: 'Cartão Nubank', inst: 'Nubank', type: 'cartao' }, { id: 'inter', name: 'Inter', inst: 'Inter', type: 'corrente' }];
  assert.equal(F.guessAccount(accs, 'NU_9_01JAN2027.csv', 'Data,Valor\n06/01/2027,-200,Pix - Rebeca - Inter'), 'nu');
  assert.equal(F.guessAccount(accs, 'extrato.pdf', 'Banco Inter S.A. extrato'), 'inter');
});
