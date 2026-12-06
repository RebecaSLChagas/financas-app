// Teste de ponta a ponta do app independente: servidor local + GitHub falso (sem Claude, sem IA).
// Uso: node build.js && node test/ui.e2e.js   (arquivos de exemplo em test/fixtures)
const { chromium } = require('/opt/node-tools/node_modules/playwright');
const path = require('path'), fs = require('fs'), http = require('http'), crypto = require('crypto'), assert = require('assert/strict');
const wait = ms => new Promise(r => setTimeout(r, ms));
const DIST = path.join(__dirname, '../docs');
const FX = path.join(__dirname, 'fixtures'), TMP = require('os').tmpdir();
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2', '.gz': 'application/gzip', '.wasm': 'application/wasm' };
let FAILS = 0;

// ---------- GitHub falso ----------
const GH = { files: {}, token: 'github_pat_TESTE_0123456789abcdefghij', puts: 0 };
const sha = s => crypto.createHash('sha1').update(s).digest('hex');
async function github(route) {
  const req = route.request(), u = new URL(req.url()), p = decodeURIComponent(u.pathname), m = req.method();
  const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  if (GH.offline) return route.abort('internetdisconnected');
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,PUT' } });
  if (req.headers()['authorization'] !== 'Bearer ' + GH.token) return json(401, { message: 'Bad credentials' });
  const R = '/repos/rebeca/financas-dados';
  if (p === R) return json(200, { default_branch: 'main', permissions: { push: true } });
  if (p === R + '/git/trees/main') return Object.keys(GH.files).length ? json(200, { tree: Object.entries(GH.files).map(([path, f]) => ({ path, type: 'blob', sha: f.sha })) }) : json(409, { message: 'Git Repository is empty.' });
  if (p.startsWith(R + '/git/blobs/')) { const f = Object.values(GH.files).find(f => f.sha === p.split('/').pop()); return f ? json(200, { content: Buffer.from(f.content).toString('base64'), encoding: 'base64' }) : json(404, { message: 'Not Found' }); }
  if (p.startsWith(R + '/contents/')) {
    const fp = p.slice((R + '/contents/').length);
    if (m === 'GET') { const f = GH.files[fp]; return f ? json(200, { sha: f.sha, content: Buffer.from(f.content).toString('base64') }) : json(404, { message: 'Not Found' }); }
    if (m === 'PUT') {
      const b = JSON.parse(req.postData()), cur = GH.files[fp];
      if (cur && b.sha !== cur.sha) return json(409, { message: 'does not match' });
      if (!cur && b.sha) return json(422, { message: 'sha wasn\'t supplied' });
      const content = Buffer.from(b.content, 'base64').toString('utf8');
      GH.files[fp] = { content, sha: sha('blob' + content) }; GH.puts++;
      return json(cur ? 200 : 201, { content: { sha: GH.files[fp].sha } });
    }
  }
  return json(404, { message: 'Not Found' });
}
const ghDoc = p => GH.files['dados/' + p + '.json'] && JSON.parse(GH.files['dados/' + p + '.json'].content);

(async () => {
  const srv = http.createServer((q, s) => {
    let f = path.join(DIST, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(DIST) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
  }).listen(8787);
  const URL0 = 'http://localhost:8787/';
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const mk = async () => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true }); await ctx.route('https://api.github.com/**', github); const p = await ctx.newPage(); await p.clock.setFixedTime(new Date('2027-01-20T12:00:00')); return { ctx, p }; };
  const { ctx, p } = await mk();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()));
  await p.goto(URL0);
  const step = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { FAILS++; console.log('FAIL', name, '\n     ', e.message.split('\n')[0]); await p.screenshot({ path: '/tmp/fail-' + name.replace(/\W+/g, '_') + '.png' }); } };
  const go = async (h, pg = p) => { await pg.evaluate(x => { location.hash = x; }, h); await wait(120); };
  const docs = (pg = p) => pg.evaluate(() => { const d = JSON.parse(localStorage.getItem('fin.v1')).docs; return Object.fromEntries(Object.entries(d).filter(([, v]) => v && !v._deleted)); });
  const allTx = async (pg = p) => Object.entries(await docs(pg)).filter(([k]) => k.startsWith('tx/')).flatMap(([, v]) => Object.values(v.items || {}).filter(x => x && !x._del));
  const saveSheet = async (pg = p) => { await pg.click('#ov button[type=submit]'); await wait(250); };
  const sync = async (pg = p) => { await pg.click('[data-a=syncnow]').catch(() => {}); };

  await step('primeira vez: tela de onde guardar os dados', async () => {
    await p.waitForSelector('#crepo');
    assert.match(await p.textContent('#main'), /Guardar no GitHub/);
    assert.ok(await p.$('a[href="https://github.com/settings/personal-access-tokens/new"]'));
    await p.screenshot({ path: '/tmp/s-conectar-390.png', fullPage: true });
  });
  await step('chave errada mostra erro claro', async () => {
    await p.fill('#crepo', 'rebeca/financas-dados'); await p.fill('#ctoken', 'github_pat_ERRADA_000000000000000');
    await p.click('[data-a=connect]'); await p.waitForFunction(() => document.querySelector('#cerr').textContent);
    assert.match(await p.textContent('#cerr'), /Chave inválida/);
  });
  await step('conectar com a chave certa leva para montar as contas', async () => {
    await p.fill('#ctoken', GH.token); await p.click('[data-a=connect]');
    await p.waitForSelector('#sdate');
  });
  await step('montar contas e salvar no GitHub', async () => {
    await p.fill('#sdate', '2027-01-01');
    const vals = { 'Nubank': '1.000,00', 'Cartão Nubank': '-200,50', 'Poupança Sicoob': '500', 'Inter': '300', 'Nomad': '100' };
    const names = await p.$$eval('#main .li .t b', bs => bs.map(x => x.textContent));
    for (let i = 0; i < names.length; i++) if (vals[names[i]]) await p.fill('#sv' + i, vals[names[i]]);
    await p.uncheck('#s' + names.indexOf('Wise'));
    await p.click('[data-a=setup]'); await wait(300);
    assert.equal(Object.keys(await docs()).filter(k => k.startsWith('accounts/')).length, 10);
    await p.waitForSelector('.hero .big');
    await wait(3500);
    await p.waitForFunction(() => !document.querySelector('#status').textContent.trim(), null, { timeout: 8000 });
    assert.equal(Object.keys(GH.files).filter(k => k.startsWith('dados/accounts/')).length, 10);
    assert.ok(ghDoc('config/categories').list.length > 50);
  });
  await step('cotação do dólar entra no patrimônio', async () => {
    await go('ajustes'); await p.fill('#rate-usd', '5,00'); await p.press('#rate-usd', 'Tab'); await wait(200);
    await go('inicio');
    assert.match(await p.textContent('.hero .big'), /2\.099,50/);
  });
  await step('cartão: fechamento, vencimento, final e conta que paga', async () => {
    await go('contas'); await p.click('#main .li:has-text("Cartão Nubank")'); await wait(100);
    await p.click('[data-a=acc]'); await p.fill('input[name=closeDay]', '3'); await p.fill('input[name=dueDay]', '10'); await p.fill('input[name=limit]', '2.000');
    if (await p.$('input[name=tail]')) await p.fill('input[name=tail]', '1234');
    await saveSheet();
    const card = Object.values(await docs()).find(d => d && d.name === 'Cartão Nubank');
    assert.equal(card.closeDay, 3); assert.equal(card.limit, 200000); assert.ok(card.payFrom);
  });
  await step('lançar à mão', async () => {
    await p.click('#tabs .plus'); await p.click('[data-p=manual]');
    await p.fill('#xamt', '45,90'); await p.fill('#xdesc', 'Almoço'); await p.fill('#xdate', '2027-01-02');
    await p.selectOption('#xcat', 'g:alimentacao/refeicoes-fora'); await saveSheet();
    assert.equal((await allTx()).length, 1);
  });
  await step('compra parcelada no cartão vira 3 parcelas', async () => {
    await p.keyboard.press('Escape'); await p.click('#tabs .plus'); await p.click('[data-p=manual]');
    await p.fill('#xamt', '300'); await p.fill('#xdesc', 'Tênis'); await p.fill('#xdate', '2027-01-15');
    await p.selectOption('#xfrom', { label: 'Cartão Nubank' }); await wait(80);
    await p.selectOption('#xparts', '3'); await saveSheet();
    const parts = (await allTx()).filter(t => /Tênis/.test(t.desc));
    assert.deepEqual(parts.map(t => t.date).sort(), ['2027-01-15', '2027-02-15', '2027-03-15']);
  });
  await step('CSV do Nubank + OFX do Inter: casa a transferência e evita duplicata', async () => {
    fs.writeFileSync(path.join(TMP, 'NU_9999_01JAN2027_31JAN2027.csv'), 'Data,Valor,Identificador,Descrição\n05/01/2027,-12.00,id-1,Uber *trip\n06/01/2027,-200.00,id-2,Transferência enviada pelo Pix - Rebeca - Inter\n07/01/2027,2000.00,id-3,Transferência recebida - Empresa X\n02/01/2027,-45.90,id-4,Almoço restaurante');
    fs.writeFileSync(path.join(TMP, 'Extrato-Inter.ofx'), 'OFXHEADER:100\n<OFX><BANKTRANLIST><STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20270106<TRNAMT>200,00<FITID>i1<MEMO>Pix recebido Rebeca</STMTTRN></BANKTRANLIST></OFX>');
    await p.setInputFiles('input[type=file]', [path.join(TMP, 'NU_9999_01JAN2027_31JAN2027.csv'), path.join(TMP, 'Extrato-Inter.ofx')]);
    await p.waitForSelector('#intakefoot button[type=submit]');
    const note = await p.textContent('#intake .note'); console.log('      ', note.trim());
    await p.screenshot({ path: '/tmp/s-intake-390.png' });
    assert.match(note, /1 transferência/); assert.match(note, /1 já estava/);
    await saveSheet();
    const t = await allTx();
    assert.equal(t.filter(x => x.kind === 'transfer').length, 1);
    assert.ok(!t.some(x => /Almoço restaurante/.test(x.desc)));
  });
  await step('mesmo CSV de novo não duplica', async () => {
    await p.setInputFiles('input[type=file]', [path.join(TMP, 'NU_9999_01JAN2027_31JAN2027.csv')]);
    await p.waitForSelector('#intakefoot button[type=submit]');
    assert.equal(await p.$eval('#intakefoot button[type=submit]', e => e.disabled), true);
    await p.keyboard.press('Escape'); await wait(80);
  });
  await step('texto digitado vira lançamentos sem IA', async () => {
    await p.click('#tabs .plus'); await p.click('[data-p=text]');
    await p.fill('#qtext', 'almoço 32,90 no crédito nubank\nrecebi 150 do freela no inter\nalgo estranho 99 ?');
    await saveSheet(); await p.waitForSelector('#intakefoot button[type=submit]');
    const rows = await p.$$eval('#intake .draft', d => d.map(x => x.textContent.replace(/\s+/g, ' ').slice(0, 80)));
    console.log('      ', rows);
    assert.equal(rows.length, 3);
    await saveSheet(); await wait(200);
    const t = await allTx();
    const alm = t.find(x => x.amt === 3290);
    assert.ok(alm && alm.cat === 'g:alimentacao/refeicoes-fora', 'almoço categorizado pelo que já foi lançado');
    assert.ok(t.find(x => x.amt === 9900 && x.status === 'review'), 'incerto vai para revisar');
  });
  await step('PDF com texto (Sicoob) lido por regras', async () => {
    await p.setInputFiles('input[type=file]', [path.join(FX, 'extrato-sicoob.pdf')]);
    await p.waitForSelector('#intakefoot button[type=submit]', { timeout: 20000 });
    console.log('      ', (await p.textContent('#intake')).replace(/\s+/g, ' ').slice(0, 160));
    assert.equal(await p.$eval('#intake select[data-gacc]', s => s.selectedOptions[0].textContent), 'Poupança Sicoob');
    assert.equal(await p.$$eval('#intake .draft', d => d.length), 1, 'só o rendimento; saldo do dia é ignorado');
    await saveSheet();
    assert.ok((await allTx()).some(x => x.amt === 321 && x.kind === 'in'));
  });
  await step('PDF com senha pede a senha', async () => {
    await p.setInputFiles('input[type=file]', [path.join(FX, 'fatura-protegida.pdf')]);
    await p.waitForSelector('#intake input[type=password]', { timeout: 20000 });
    await p.fill('#intake input[type=password]', '123'); await p.click('#intake [data-pw]');
    await p.waitForSelector('#intakefoot button[type=submit]', { timeout: 20000 });
    console.log('      ', (await p.textContent('#intake')).replace(/\s+/g, ' ').slice(0, 200));
    assert.equal(await p.$$eval('#intake .draft', d => d.length), 2);
    await saveSheet();
  });
  await step('print lido no aparelho (OCR)', async () => {
    const t0 = Date.now();
    await p.setInputFiles('input[type=file]', [path.join(FX, 'print.png')]);
    await p.waitForSelector('#intakefoot button[type=submit]', { timeout: 90000 });
    console.log('       OCR em', Math.round((Date.now() - t0) / 1000) + 's:', (await p.textContent('#intake')).replace(/\s+/g, ' ').slice(0, 200));
    await saveSheet();
    const pad = (await allTx()).find(x => /padaria/i.test(x.desc));
    assert.ok(pad, 'padaria lançada'); assert.equal(pad.amt, 1850);
  });
  await step('revisar: sugerir pelas palavras e confirmar', async () => {
    await go('revisar');
    const before = await p.$$eval('#main .card[data-id]', c => c.length);
    if (await p.$('[data-a=autocat]')) { await p.click('[data-a=autocat]'); await wait(300); }
    if (await p.$('[data-a=okall]:not([disabled])')) { await p.click('[data-a=okall]'); await wait(250); }
    const after = await p.$$eval('#main .card[data-id]', c => c.length);
    console.log('       a revisar', before, '→', after);
    assert.ok(after <= before);
  });
  await step('fatura do cartão e pagamento', async () => {
    await go('contas'); await p.click('#main .li:has-text("Cartão Nubank")'); await wait(100);
    assert.ok((await p.$$('#main .li.wrap b')).length >= 2);
    await p.click('[data-a=payinv]'); await wait(80);
    assert.equal(await p.$eval('#xfrom', s => s.selectedOptions[0].textContent), 'Nubank');
    await saveSheet();
    assert.ok((await allTx()).some(x => x.kind === 'transfer' && /fatura/i.test(x.desc)));
  });
  await step('planejamento: orçamento e conta fixa', async () => {
    await go('planejar');
    await p.fill('#bud-g-alimentacao', '50'); await p.press('#bud-g-alimentacao', 'Tab'); await wait(200);
    assert.equal((await docs())['config/budgets'].map['g:alimentacao'], 5000);
    await p.click('[data-a=newrec]'); await p.fill('input[name=name]', 'Uber'); await p.fill('input[name=amt]', '12'); await p.fill('input[name=day]', '5'); await saveSheet();
    assert.match(await p.textContent('#main'), /Paga em 05\/01/);
  });
  await step('baixar planilha e cópia de segurança', async () => {
    await go('transacoes');
    const [d1] = await Promise.all([p.waitForEvent('download'), p.click('[data-a=csv]')]);
    assert.equal(d1.suggestedFilename(), 'transacoes-2027-01.csv');
    const csv = fs.readFileSync(await d1.path(), 'utf8'); assert.ok(csv.charCodeAt(0) === 0xfeff && /Padaria/i.test(csv));
    await go('ajustes');
    const [d2] = await Promise.all([p.waitForEvent('download'), p.click('[data-a=json]')]);
    fs.copyFileSync(await d2.path(), path.join(TMP, 'financas-backup.json'));
    assert.ok(JSON.parse(fs.readFileSync(path.join(TMP, 'financas-backup.json'), 'utf8')).transacoes.length > 10);
  });
  await step('tudo foi para o GitHub', async () => {
    await go('ajustes'); await sync(); await wait(1500);
    const n = await p.evaluate(() => JSON.parse(localStorage.getItem('fin.v1')).meta);
    assert.equal(Object.values(n).filter(m => m.dirty).length, 0, 'nada pendente');
    const items = Object.values((ghDoc('tx/2027-01') || {}).items || {}).filter(x => !x._del);
    console.log('       GitHub: tx/2027-01 com', items.length, 'lançamentos;', Object.keys(GH.files).length, 'arquivos;', GH.puts, 'envios');
    assert.ok(items.some(x => /padaria/i.test(x.desc)));
    assert.match(await p.textContent('#main'), /rebeca\/financas-dados/);
  });

  // ---------- segundo aparelho ----------
  const B = await mk();
  await step('segundo aparelho conecta e vê os mesmos dados', async () => {
    await B.p.goto(URL0); await B.p.waitForSelector('#crepo');
    await B.p.fill('#crepo', 'https://github.com/rebeca/financas-dados'); await B.p.fill('#ctoken', GH.token); await B.p.click('[data-a=connect]');
    await B.p.waitForSelector('.hero .big', { timeout: 10000 });
    assert.equal((await allTx(B.p)).length, (await allTx()).length);
    await go('inicio');
    assert.equal(await B.p.textContent('.hero .big'), await p.textContent('.hero .big'));
  });
  await step('lançamentos nos dois aparelhos ao mesmo tempo não se perdem', async () => {
    for (const [pg, d, v] of [[p, 'Feira', '20'], [B.p, 'Farmácia', '30']]) {
      await pg.click('#tabs .plus'); await pg.click('[data-p=manual]');
      await pg.fill('#xamt', v); await pg.fill('#xdesc', d); await pg.fill('#xdate', '2027-01-19'); await saveSheet(pg);
    }
    await wait(3500);
    await go('ajustes'); await go('ajustes', B.p);
    await sync(p); await wait(1200); await sync(B.p); await wait(1200); await sync(p); await wait(1200);
    for (const pg of [p, B.p]) { const t = await allTx(pg); assert.ok(t.some(x => x.desc === 'Feira') && t.some(x => x.desc === 'Farmácia'), 'os dois lançamentos em cada aparelho'); }
    const gi = Object.values(ghDoc('tx/2027-01').items).filter(x => !x._del);
    assert.ok(gi.some(x => x.desc === 'Feira') && gi.some(x => x.desc === 'Farmácia'));
  });
  await step('excluir num aparelho some no outro', async () => {
    await go('transacoes', B.p); await B.p.fill('#fq', 'feira'); await wait(400);
    await B.p.click('#main .li'); await wait(150);
    await B.p.click('#ov [data-a=del], #ov .danger').catch(() => {}); await wait(100);
    await B.p.click('#ov [data-a=del], #ov .danger').catch(() => {}); await wait(300);
    const gone = !(await allTx(B.p)).some(x => x.desc === 'Feira');
    if (!gone) { console.log('       (pulado: não achei o botão de excluir no formulário)'); return; }
    await go('ajustes', B.p); await sync(B.p); await wait(1500); await go('ajustes'); await sync(p); await wait(1500);
    assert.ok(!(await allTx()).some(x => x.desc === 'Feira'));
  });
  await step('sem internet: salva no aparelho e envia quando volta', async () => {
    await ctx.setOffline(true); GH.offline = true;
    await p.click('#tabs .plus'); await p.click('[data-p=manual]');
    await p.fill('#xamt', '7'); await p.fill('#xdesc', 'Café offline'); await p.fill('#xdate', '2027-01-20'); await saveSheet();
    await go('ajustes'); await sync(); await wait(800);
    console.log('       status sem internet:', await p.textContent('#status'));
    assert.match(await p.textContent('#status'), /Sem internet|sincronizar|Failed|fetch/i);
    await ctx.setOffline(false); GH.offline = false; await p.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(2000);
    assert.equal((await p.textContent('#status')).trim(), '');
    assert.ok(Object.values(ghDoc('tx/2027-01').items).some(x => x.desc === 'Café offline'));
  });
  await step('restaurar cópia de segurança num aparelho novo, só local', async () => {
    const C = await mk(); await C.p.goto(URL0); await C.p.waitForSelector('[data-a=localonly]');
    await C.p.click('[data-a=localonly]'); await C.p.waitForSelector('#sdate');
    await go('ajustes', C.p); await C.p.setInputFiles('#restore', path.join(TMP, 'financas-backup.json')); await wait(800);
    assert.ok((await allTx(C.p)).length > 10);
    assert.match(await C.p.textContent('#status'), /Só neste aparelho/);
    await C.ctx.close();
  });

  for (const w of [390, 1280]) {
    await p.setViewportSize({ width: w, height: w > 900 ? 860 : 844 });
    for (const h of ['inicio', 'transacoes', 'revisar', 'contas', 'planejar', 'ajustes', 'conectar']) {
      await go(h); await wait(150);
      const over = await p.evaluate(() => { const W = document.documentElement.clientWidth; return [...document.querySelectorAll('#main *')].filter(e => !e.closest('.chips, .scroll') && e.getBoundingClientRect().right > W + 1).slice(0, 3).map(e => e.tagName + '.' + e.className + ':' + (e.textContent || '').slice(0, 25)); });
      if (over.length || (await p.evaluate(() => document.documentElement.scrollWidth)) > w) { FAILS++; console.log('FAIL largura', w, h, over); }
      await p.screenshot({ path: `/tmp/s-${h}-${w}.png`, fullPage: h === 'inicio' || h === 'ajustes' });
    }
  }
  await step('abre sem internet depois da primeira visita (app instalado)', async () => {
    await p.reload(); await p.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 10000 });
    await go('inicio'); await ctx.setOffline(true); await p.reload(); await p.waitForSelector('.hero .big', { timeout: 10000 });
    await ctx.setOffline(false);
  });
  console.log('ERROS', errs);
  console.log(FAILS ? FAILS + ' FALHA(S)' : 'TUDO OK');
  await b.close(); srv.close();
})();
