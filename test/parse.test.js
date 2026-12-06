const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/parse.js');
const T = '2027-01-20';
const accs = [{ id: 'nu', name: 'Nubank', inst: 'Nubank', type: 'corrente' }, { id: 'cc', name: 'Cartão Nubank', inst: 'Nubank', type: 'cartao' },
  { id: 'inter', name: 'Inter', inst: 'Inter', type: 'corrente' }, { id: 'pp', name: 'Poupança Sicoob', inst: 'Sicoob', type: 'poupanca' }];

test('findDate and pickYear', () => {
  assert.equal(F.findDate('05/01 Uber', T).date, '2027-01-05');
  assert.equal(F.findDate('28/12 Mercado', T).date, '2026-12-28');
  assert.equal(F.findDate('05 JAN 2027 Pix', T).date, '2027-01-05');
  assert.equal(F.findDate('12 dez Netflix', T).date, '2026-12-12');
  assert.equal(F.findDate('Uber 05/01', T), null);
  assert.equal(F.findDate('Uber 05/01', T, null, true).date, '2027-01-05');
  assert.equal(F.findDate('31/02 x', T), null);
});

test('moneyTokens signs', () => {
  const t = F.moneyTokens('Pix enviado -200,00 saldo 1.234,56');
  assert.deepEqual(t.map(x => [x.v, x.sign]), [[20000, -1], [123456, 0]]);
  assert.deepEqual(F.moneyTokens('Tarifa 12,50 D').map(x => [x.v, x.sign]), [[1250, -1]]);
  assert.deepEqual(F.moneyTokens('Depósito R$ 1.000,00 C').map(x => [x.v, x.sign]), [[100000, 1]]);
  assert.deepEqual(F.moneyTokens('Estorno (45,90)').map(x => [x.v, x.sign]), [[4590, -1]]);
});

test('parseStatementText: bank account statement', () => {
  const txt = `Extrato Conta Nubank janeiro 2027
Saldo anterior 1.000,00
05/01 Transferência enviada pelo Pix Maria 200,00
05/01 Compra no débito Padaria Pão Quente 18,50
06 JAN 2027
Transferência recebida Empresa X 2.000,00
Rendimento 3,21
07/01 Pagamento de boleto Enel 150,00 2.634,71
Saldo do dia 2.634,71`;
  const r = F.parseStatementText(txt, { today: T });
  assert.deepEqual(r.map(x => [x.date, x.amount]), [['2027-01-05', -200], ['2027-01-05', -18.5], ['2027-01-06', 2000], ['2027-01-06', 3.21], ['2027-01-07', -150]]);
  assert.equal(r[1].description, 'Compra no débito Padaria Pão Quente');
  assert.equal(r[4].description, 'Pagamento de boleto Enel');
});

test('parseStatementText: sections Entradas/Saídas and unknown sign', () => {
  const r = F.parseStatementText('Entradas\n03/01 Fulano de Tal 50,00\nSaídas\n04/01 Loja ABC 30,00', { today: T });
  assert.deepEqual(r.map(x => x.amount), [50, -30]);
  const u = F.parseStatementText('04/01 Loja ABC 30,00', { today: T });
  assert.equal(u[0].confidence, 'baixa');
});

test('parseStatementText: credit card invoice', () => {
  const txt = `Fatura Nubank - vence 10/02/2027
Total da fatura R$ 159,90
10 JAN Livraria Cultura 59,90
11 JAN Cinema 2/3 40,00
12 JAN Pagamento recebido 500,00
13 JAN Estorno Loja X -20,00
Pagamento mínimo 30,00`;
  const r = F.parseStatementText(txt, { today: T, isCard: true });
  assert.deepEqual(r.map(x => [x.description, x.amount]), [['Livraria Cultura', -59.9], ['Cinema 2/3', -40], ['Pagamento recebido', 500], ['Estorno Loja X', 20]]);
});

test('parseQuickText: everyday sentences', () => {
  const r = F.parseQuickText(`almoço 32,90 no crédito ontem
pix de 150 pra minha mãe
recebi 2.000 de salário no inter
uber 12
transferi 300 do nubank pro inter
gastei 85,40 no mercado no débito do nubank dia 15
tênis 300 em 3x no cartão`, accs, { today: T });
  assert.equal(r.length, 7);
  assert.deepEqual([r[0].date, r[0].amount, r[0].payment, r[0].account, r[0].description], ['2027-01-19', -32.9, 'credito', 'cc', 'Almoço']);
  assert.deepEqual([r[1].amount, r[1].payment, r[1].who, r[1].description], [-150, 'pix', 'Mãe', 'Pix para Mãe']);
  assert.deepEqual([r[2].amount, r[2].account], [2000, 'inter']);
  assert.match(r[2].description, /Salário/);
  assert.deepEqual([r[3].amount, r[3].description, r[3].confidence], [-12, 'Uber', 'baixa']);
  assert.deepEqual([r[4].kind, r[4].account, r[4].to_account, r[4].amount], ['transfer', 'nu', 'inter', -300]);
  assert.deepEqual([r[5].date, r[5].amount, r[5].payment, r[5].account], ['2027-01-15', -85.4, 'debito', 'nu']);
  assert.match(r[5].description, /Mercado/);
  assert.deepEqual([r[6].parts, r[6].amount, r[6].account], [3, -300, 'cc']);
});

test('parseQuickText: bank notifications', () => {
  const r = F.parseQuickText(`Compra aprovada no seu cartão final 1234 no valor de R$ 45,90 em PADARIA PAO QUENTE.
Você recebeu um Pix de R$ 100,00 de JOAO SILVA.`, accs, { today: T });
  assert.deepEqual([r[0].amount, r[0].payment, r[0].account], [-45.9, 'credito', 'cc']);
  assert.equal(r[0].description, 'Padaria Pao Quente');
  assert.deepEqual([r[1].amount, r[1].payment], [100, 'pix']);
  assert.equal(r[1].description, 'Pix de Joao Silva');
});

test('guessCat by keywords respects kind', () => {
  const cats = F.defaultCategories();
  assert.equal(F.guessCat('UBER *TRIP', 'out', cats), 'g:transporte/transporte-publico-e-apps');
  assert.equal(F.guessCat('Uber Eats', 'out', cats), 'g:alimentacao/delivery-e-lanches');
  assert.equal(F.guessCat('IFOOD *RESTAURANTE', 'out', cats), 'g:alimentacao/delivery-e-lanches');
  assert.equal(F.guessCat('Drogasil 123', 'out', cats), 'g:saude/farmacia');
  assert.equal(F.guessCat('NETFLIX.COM', 'out', cats), 'g:tecnologia/assinaturas-digitais');
  assert.equal(F.guessCat('Salário Empresa X', 'in', cats), 'r:trabalho');
  assert.equal(F.guessCat('Rendimento poupança', 'in', cats), 'r:rendimentos');
  assert.equal(F.guessCat('Salário', 'out', cats), '');
  assert.equal(F.guessCat('Mercado Livre', 'out', cats), '');
  assert.equal(F.guessCat('Loja qualquer', 'out', cats), '');
});

test('mergeDoc: items by timestamp, tombstones win when newer', () => {
  const a = { items: { x: { id: 'x', amt: 1, upd: '2027-01-01T10:00' }, y: { id: 'y', amt: 2, upd: '2027-01-01T10:00' } }, _upd: '1' };
  const b = { items: { x: { id: 'x', amt: 5, upd: '2027-01-01T11:00' }, y: { _del: '2027-01-01T09:00' }, z: { id: 'z', amt: 3, upd: '2027-01-01T08:00' } }, _upd: '2' };
  const m = F.mergeDoc('tx/2027-01', a, b);
  assert.equal(m.items.x.amt, 5); assert.equal(m.items.y.amt, 2); assert.equal(m.items.z.amt, 3);
  const m2 = F.mergeDoc('tx/2027-01', a, { items: { y: { _del: '2027-01-01T12:00' } } });
  assert.ok(m2.items.y._del);
  assert.equal(F.mergeDoc('accounts/1', { name: 'a', _upd: '2' }, { name: 'b', _upd: '1' }).name, 'a');
});

test('print de notificação em várias linhas vira um lançamento só, no cartão pelo final', () => {
  const A = [{ id: 'c', name: 'Cartão Nubank', inst: 'Nubank', type: 'cartao', tail: '1234' }, { id: 'n', name: 'Nubank', inst: 'Nubank', type: 'corrente' }];
  const r = F.parseQuickText('Nubank\nCompra aprovada\nCompra de R$ 18,50 APROVADA em\nPADARIA PAO QUENTE para o cartão\ncom final 1234.\n12/01/2027 08:41', A, { today: '2027-01-20' });
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].date, r[0].description, r[0].amount, r[0].account], ['2027-01-12', 'Padaria Pao Quente', -18.5, 'c']);
  // texto digitado com vários valores continua um por linha
  assert.equal(F.parseQuickText('almoço R$ 32,90\nuber 15', A, { today: '2027-01-20' }).length, 2);
});
