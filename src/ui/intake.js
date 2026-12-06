// ---------- "Enviar": lê extratos, faturas, prints, fotos e textos sem IA, tudo no próprio aparelho ----------
const VENDOR = 'vendor/';
let pdfReady = null, ocrReady = null;
const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Não consegui carregar ' + src.split('/').pop() + '. Verifique a internet na primeira vez.')); document.head.appendChild(s); });
function pdfLib() {
  if (!pdfReady) pdfReady = (async () => { await loadScript(VENDOR + 'pdf/pdf.min.js'); await loadScript(VENDOR + 'pdf/pdf.worker.min.js'); window.pdfjsLib.GlobalWorkerOptions.workerSrc = VENDOR + 'pdf/pdf.worker.min.js'; return window.pdfjsLib; })().catch(e => { pdfReady = null; throw e; });
  return pdfReady;
}
async function pdfOpen(buf, password) {
  const L = await pdfLib();
  return L.getDocument({ data: new Uint8Array(buf).slice(), password, isEvalSupported: false }).promise;
}
async function pdfText(doc) {
  let out = '';
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const lines = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = it.transform[5], x = it.transform[4];
      let l = lines.find(l => Math.abs(l.y - y) < 2.5); if (!l) lines.push(l = { y, parts: [] });
      l.parts.push({ x, s: it.str });
    }
    lines.sort((a, b) => b.y - a.y);
    out += lines.map(l => l.parts.sort((a, b) => a.x - b.x).map(p => p.s).join(' ').replace(/\s+/g, ' ').trim()).join('\n') + '\n\n';
  }
  return out.trim();
}
async function pdfCanvases(doc, max) {
  const out = [];
  for (let p = 1; p <= Math.min(doc.numPages, max); p++) {
    const page = await doc.getPage(p), vp0 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: Math.min(3, 1800 / vp0.width) });
    const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    out.push(c);
  }
  return out;
}
// Reconhecimento de texto em imagens, no aparelho (Tesseract, português)
function ocrWorker(onProg) {
  if (!ocrReady) ocrReady = (async () => {
    await loadScript(VENDOR + 'tesseract/tesseract.min.js');
    return window.Tesseract.createWorker('por', 1, { workerPath: VENDOR + 'tesseract/worker.min.js', corePath: VENDOR + 'tesseract/', langPath: VENDOR + 'tesseract/lang', logger: m => OCR.prog && OCR.prog(m) });
  })().catch(e => { ocrReady = null; throw e; });
  OCR.prog = onProg;
  return ocrReady;
}
const OCR = { prog: null };
async function ocr(img, step) {
  const w = await ocrWorker(m => { if (m.status === 'recognizing text') { step.msg = 'lendo o texto da imagem ' + Math.round(m.progress * 100) + '%'; drawIntake(); } else if (/loading|initializ/.test(m.status)) { step.msg = 'preparando o leitor de imagens (só demora na primeira vez)'; drawIntake(); } });
  const r = await w.recognize(img);
  return r.data.text || '';
}
async function readText(file) {
  const buf = await file.arrayBuffer();
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes(String.fromCharCode(0xFFFD))) text = new TextDecoder('windows-1252').decode(buf);
  return text;
}

// ---------- estado da leitura ----------
const IN = { groups: [], log: [], running: false, stage: 'idle', hidden: false };
const logStep = (label) => { const s = { label, state: 'run', msg: '' }; IN.log.push(s); drawIntake(); return s; };
const isCardAcc = id => (accById(id) || {}).type === 'cartao';
// Texto de extrato ou fatura: tenta como extrato; se nada sair, lê como frases ("uber 12 ontem")
function fromText(g, text, preferQuick) {
  const accs = activeAccs();
  if (!g.acc) g.acc = F.guessAccount(accs, g.label, text);
  const card = isCardAcc(g.acc) || (!g.acc && /\bfatura\b/i.test(text.slice(0, 3000)));
  let items = preferQuick ? [] : F.parseStatementText(text, { isCard: card });
  if (!items.length) items = F.parseQuickText(text, accs);
  g.items = F.fromAI(items, accs, '');
}

async function readSource(src) {
  const name = src.file ? src.file.name || 'imagem colada' : 'Texto';
  const step = logStep(src.file ? 'Lendo ' + name : 'Lendo o texto');
  const g = { id: F.newId(), label: src.file ? name : 'Texto ' + (src.text.length > 40 ? '"' + src.text.slice(0, 40) + '…"' : '"' + src.text + '"'), acc: '', rows: null, items: null };
  try {
    if (src.text != null) fromText(g, src.text, true);
    else {
      const f = src.file, n = (f.name || '').toLowerCase(), type = f.type || '';
      if (/\.ofx$|\.qfx$/.test(n)) {
        const text = await readText(f); g.acc = F.guessAccount(activeAccs(), f.name, text); g.rows = F.parseOFX(text);
        if (!g.rows.length) throw new Error('Não encontrei lançamentos neste OFX.');
      } else if (/\.csv$/.test(n) || type === 'text/csv') {
        const text = await readText(f); g.acc = F.guessAccount(activeAccs(), f.name, text);
        try { g.rows = F.parseCSV(text); if (!g.rows.length) throw new Error(); }
        catch (e) { g.rows = null; fromText(g, text); if (!g.items.length) throw new Error('Não reconheci as colunas deste CSV. Tente o extrato em OFX ou PDF.'); }
      } else if (/\.pdf$/.test(n) || type === 'application/pdf') {
        const buf = await f.arrayBuffer();
        step.msg = 'abrindo o PDF'; drawIntake();
        let doc;
        try { doc = await pdfOpen(buf); }
        catch (e) {
          if (e && e.name === 'PasswordException') {
            const pw = await askPassword(name, step); if (!pw) throw new Error('PDF com senha. Leitura cancelada.');
            try { doc = await pdfOpen(buf, pw); } catch (e2) { throw new Error(e2 && e2.name === 'PasswordException' ? 'Senha incorreta.' : 'Não consegui abrir este PDF.'); }
          } else throw e && /carregar/.test(e.message) ? e : new Error('Não consegui abrir este PDF.');
        }
        let text = await pdfText(doc);
        if (text.replace(/\s/g, '').length < 40) {
          step.msg = 'o PDF é uma imagem; lendo as páginas'; drawIntake();
          text = '';
          for (const c of await pdfCanvases(doc, 8)) text += (await ocr(c, step)) + '\n';
        }
        g.acc = F.guessAccount(activeAccs(), f.name, text);
        fromText(g, text);
      } else if (/^image\//.test(type) || /\.(png|jpe?g|webp|gif|bmp)$/.test(n)) {
        const text = await ocr(f, step);
        g.acc = F.guessAccount(activeAccs(), f.name, text);
        fromText(g, text);
        g.ocr = true;
      } else {
        const text = await readText(f);
        if (/<OFX>/i.test(text)) { g.acc = F.guessAccount(activeAccs(), f.name, text); g.rows = F.parseOFX(text); }
        else { g.acc = F.guessAccount(activeAccs(), f.name, text); fromText(g, text); }
      }
    }
    const k = (g.rows || g.items || []).length;
    step.state = k ? 'ok' : 'err'; step.msg = k ? k + ' lançamento(s) encontrado(s)' : 'nenhum lançamento encontrado' + (g.ocr ? '. Tente um print mais nítido, só da lista.' : '');
    if (k) IN.groups.push(g);
  } catch (e) { step.state = 'err'; step.msg = e.message || 'erro ao ler'; console.error(e); }
  drawIntake();
}
function askPassword(name, step) {
  return new Promise(res => { step.state = 'pw'; step.msg = ''; step.resolve = v => { step.state = 'run'; step.resolve = null; drawIntake(); res(v); }; drawIntake(); });
}

// ---------- transforma o que foi lido em lançamentos, sem duplicar e casando transferências ----------
const XFER = /pix|ted\b|doc\b|transf|aplica|resgat|fatura|pagamento|deposit|saque|envio|recebid|cofrinho|caixinha|poupan/i;
function buildDrafts() {
  const out = [], seenExt = new Set(S.txs.map(t => t.ext).filter(Boolean)), batchExt = new Set();
  for (const g of IN.groups) {
    const acc = accById(g.acc), seen = {};
    let list = [];
    if (g.rows) list = acc ? F.toTxs(g.rows, acc, S.txs).map(r => ({ ...r.tx, confident: true })) : [];
    if (g.items) list = g.items.map(d => {
      const from = d.kind === 'in' ? '' : (d.from || g.acc), to = d.kind === 'out' ? '' : (d.to || g.acc);
      const a = accById(d.kind === 'in' ? to : from);
      const tx = { ...d, id: F.newId(), from, to, tags: [], note: '', reimb: false, src: 'import', created: new Date().toISOString(), pay: d.pay || (a && a.type === 'cartao' && d.kind === 'out' ? 'credito' : '') };
      if (d.installment) tx.inst = d.installment;
      delete tx.installment;
      tx.ext = F.extKey(d.kind === 'in' ? to : from, tx, seen);
      return tx;
    }).filter(t => (t.kind === 'in' ? t.to : t.from));
    g.missing = g.items ? g.items.length - list.length : (acc ? 0 : g.rows.length);
    // "em 3x" no cartão: uma parcela por fatura
    list = list.flatMap(d => d.parts > 1 && d.kind === 'out' ? F.splitInstallments(d, d.parts).map((x, k) => ({ ...x, ext: d.ext + ':' + (k + 1), parts: 0 })) : [d]);
    for (const d of list) {
      d._g = g.id;
      d._dup = seenExt.has(d.ext) || batchExt.has(d.ext) || F.isLikelyDup(d, S.txs);
      batchExt.add(d.ext);
      out.push(d);
    }
  }
  // transferências dentro do que chegou agora (ex.: extrato do Nubank + extrato do Inter)
  const live = out.filter(d => !d._dup && d.kind !== 'transfer');
  for (const d of live) {
    if (d._gone || d.kind !== 'out') continue;
    const p = F.findTransferPair(d, live.filter(x => !x._gone && x !== d));
    if (p && (XFER.test(d.desc) || XFER.test(p.desc))) { const m = F.mergeTransfer(d, p); Object.assign(d, m, { _xfer: true }); p._gone = true; }
  }
  // transferências com lançamentos que já estavam no app
  const old = S.txs.filter(t => t.kind !== 'transfer'), used = new Set();
  for (const d of out) {
    if (d._gone || d._dup || d.kind === 'transfer') continue;
    const p = F.findTransferPair(d, old.filter(t => !used.has(t.id)));
    if (p && (XFER.test(d.desc) || XFER.test(p.desc))) { used.add(p.id); const m = F.mergeTransfer(d, p); Object.assign(d, m, { id: p.id, ext: p.ext || d.ext, created: p.created, _pair: p.id, _xfer: true }); }
  }
  // categoria: o que ela já fez antes vale mais que o palpite pelas palavras
  for (const d of out) {
    if (d.kind === 'transfer') { d.cat = ''; d.who = ''; }
    else {
      const s = F.suggest(d.desc, S.txs);
      if (s) { d.cat = s.cat; d.who = d.who || s.who; d._learned = true; }
      else { d.cat = F.guessCat(d.desc, d.kind, S.cats); d._kw = !!d.cat; }
    }
    d.status = (d.kind === 'transfer' || d.cat) && d.confident !== false ? 'ok' : 'review';
    d._on = !d._dup && !d._gone;
  }
  IN.drafts = out.filter(d => !d._gone);
}

// ---------- telas da leitura ----------
function drawIntake() {
  if (IN.stage === 'idle' || IN.hidden) return;
  const reading = IN.stage === 'reading';
  let body = '';
  if (IN.log.length) body += `<div>${IN.log.map((s, i) => `<div class="prog ${s.state === 'err' ? 'err' : ''}">${s.state === 'run' ? '<span class="spin"></span>' : s.state === 'ok' ? ic('i-check') : s.state === 'pw' ? ic('i-alert') : ic('i-alert')}<span class="sp"><b>${esc(s.label)}</b>${s.msg ? ' · ' + esc(s.msg) : ''}</span></div>
    ${s.state === 'pw' ? `<div class="row" style="margin:0 0 10px 28px"><input type="password" id="pw${i}" placeholder="Senha do PDF (muitos bancos usam parte do CPF)" style="flex:1 1 220px" autocomplete="off"><button type="button" class="pri" data-pw="${i}">Abrir</button><button type="button" class="ghost" data-pwx="${i}">Pular</button></div>` : ''}`).join('')}</div>`;
  if (!reading && IN.drafts) {
    const on = IN.drafts.filter(d => d._on), dups = IN.drafts.filter(d => d._dup).length, xf = IN.drafts.filter(d => d._xfer).length;
    const rev = on.filter(d => d.status === 'review').length;
    body += `<div class="note" style="margin:10px 0 4px">${on.length ? `<b>${on.length} novo(s)</b>` : 'Nada novo'}${dups ? `, ${dups} já estava(m) no app` : ''}${xf ? `, ${xf} transferência(s) entre suas contas` : ''}. ${rev ? rev + ' vão para Revisar porque faltou categoria ou houve dúvida.' : on.length ? 'Tudo categorizado.' : ''}</div>`;
    for (const g of IN.groups) {
      const ds = IN.drafts.filter(d => d._g === g.id);
      body += `<div style="margin-top:18px"><h3 style="overflow-wrap:anywhere">${esc(g.label)}</h3><label style="margin:8px 0 4px;max-width:360px">Conta deste arquivo<select data-gacc="${esc(g.id)}">${accOptions(g.acc, 'Escolha a conta')}</select></label>
        ${g.missing ? `<p class="note w">${g.missing} lançamento(s) sem conta. Escolha a conta acima para incluí-los.</p>` : ''}
        ${ds.map(d => `<div class="draft${d._on ? '' : ' off'}"><input type="checkbox" data-on="${esc(d.id)}" ${d._on ? 'checked' : ''} aria-label="Incluir"><span class="t" style="display:flex;flex-direction:column"><b style="font-weight:600">${esc(d.desc || '(sem descrição)')}</b><span class="small">${esc(dShort(d.date))}${d.kind === 'transfer' ? ' · ' + esc(accName(d.from) + ' → ' + accName(d.to)) : ''}</span></span>${amtHtml(d)}
          <div class="meta">${d._dup ? '<span class="tag w">já registrado</span>' : ''}${d._xfer ? '<span class="tag">transferência entre contas</span>' : ''}${d._pair ? '<span class="tag">completa um lançamento existente</span>' : ''}${d.inst ? `<span class="tag">parcela ${d.inst.i}/${d.inst.n}</span>` : ''}${d.confident === false ? '<span class="tag w">conferir</span>' : ''}
          ${d.kind !== 'transfer' ? `<select data-dcat="${esc(d.id)}" aria-label="Categoria">${catOptions(d.kind, d.cat, 'Sem categoria (revisar)')}</select>${d._learned ? '<span class="small">como da última vez</span>' : d._kw ? '<span class="small">pelo nome</span>' : ''}` : ''}</div></div>`).join('')}</div>`;
    }
    if (!IN.groups.length) body += '<p class="empty">Não consegui tirar lançamentos daqui. Tente outro arquivo, um print mais nítido ou escreva o gasto.</p>';
  }
  const on = IN.drafts ? IN.drafts.filter(d => d._on).length : 0;
  const foot = reading ? '<span class="small">Pode fechar: a leitura continua.</span><span class="sp"></span>' : `<button type="button" class="ghost" data-a="more">${ic('i-plus')}Enviar mais</button><span class="sp"></span><button class="pri" type="submit" ${on ? '' : 'disabled'}>Salvar ${on} lançamento(s)</button>`;
  if (!ov.querySelector('#intake')) {
    sheet(reading ? 'Lendo…' : 'Confira e salve', '<div id="intake"></div>', '<div id="intakefoot" class="row" style="flex:1"></div>', { wide: true, onClick: intakeClick, onChange: intakeChange, onSubmit: saveIntake, onClose: () => { if (IN.running) IN.hidden = true; else resetIntake(); } });
  }
  ov.querySelector('.hd h2').textContent = reading ? 'Lendo…' : 'Confira e salve';
  $('#intake').innerHTML = body; $('#intakefoot').innerHTML = foot;
}
function resetIntake() { IN.groups = []; IN.log = []; IN.drafts = null; IN.stage = 'idle'; IN.hidden = false; }
async function ingest(sources) {
  if (!S.isReady() || !activeAccs().length) { toast('Cadastre suas contas primeiro.'); location.hash = 'inicio'; return; }
  if (IN.stage === 'review') { IN.stage = 'reading'; } else if (IN.stage === 'idle') { resetIntake(); IN.stage = 'reading'; }
  IN.running = true; drawIntake();
  for (const s of sources) await readSource(s);
  IN.running = false; IN.stage = 'review'; buildDrafts();
  if (!IN.hidden) drawIntake(); else toast('Leitura terminada. Toque em + para conferir e salvar.');
}
function intakeClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.pw != null) { const s = IN.log[+b.dataset.pw]; s.resolve && s.resolve(ov.querySelector('#pw' + b.dataset.pw).value); }
  if (b.dataset.pwx != null) { const s = IN.log[+b.dataset.pwx]; s.resolve && s.resolve(''); }
  if (b.dataset.a === 'more') pickFiles();
}
function intakeChange(e) {
  const el = e.target;
  if (el.dataset.gacc) { const g = IN.groups.find(x => x.id === el.dataset.gacc); g.acc = el.value; buildDrafts(); drawIntake(); }
  if (el.dataset.on) { const d = IN.drafts.find(x => x.id === el.dataset.on); d._on = el.checked; drawIntake(); }
  if (el.dataset.dcat) { const d = IN.drafts.find(x => x.id === el.dataset.dcat); d.cat = el.value; d._learned = false; d.status = el.value && d.confident !== false ? 'ok' : 'review'; drawIntake(); }
}
async function saveIntake() {
  const on = IN.drafts.filter(d => d._on);
  const strip = d => { const x = { ...d }; for (const k of Object.keys(x)) if (k[0] === '_' || k === 'confident' || k === 'parts' || k === 'installment') delete x[k]; return x; };
  const pairs = on.filter(d => d._pair), plain = on.filter(d => !d._pair).map(strip);
  const rev = on.filter(d => d.status === 'review').length;
  sheetClose(); resetIntake();
  const ok = await guard(async () => {
    if (plain.length) await S.saveTxs(plain);
    for (const d of pairs) { const old = S.txs.find(t => t.id === d._pair); if (old) await S.replaceTx(old, strip(d)); }
  }, on.length + ' lançamento(s) salvo(s)' + (rev ? ', ' + rev + ' para revisar' : ''));
  if (ok && rev) location.hash = 'revisar';
}

// ---------- pontos de entrada ----------
const fileInput = document.createElement('input');
fileInput.type = 'file'; fileInput.multiple = true; fileInput.accept = '.ofx,.qfx,.csv,.pdf,.txt,image/*,application/pdf,text/csv'; fileInput.hidden = true;
document.body.appendChild(fileInput);
fileInput.onchange = () => { const fs = [...fileInput.files]; fileInput.value = ''; if (fs.length) ingest(fs.map(file => ({ file }))); };
function pickFiles() { fileInput.click(); }

function openPlus() {
  if (IN.stage !== 'idle') { IN.hidden = false; drawIntake(); return; }
  sheet('O que você quer registrar?', `
    <button type="button" class="action pri" data-p="files"><span class="av" style="background:rgb(255 255 255/.2);color:inherit">${ic('i-upload')}</span><span class="t">Enviar extrato, fatura, print ou foto<span style="color:inherit;opacity:.85">PDF, OFX, CSV ou imagem, de qualquer banco. Tudo é lido aqui no aparelho.</span></span></button>
    <button type="button" class="action" data-p="text"><span class="av">${ic('i-text')}</span><span class="t">Escrever, ditar ou colar<span>"mercado 85,40 no débito do Nubank ontem" ou o texto de uma notificação</span></span></button>
    <button type="button" class="action" data-p="manual"><span class="av">${ic('i-pen')}</span><span class="t">Preencher à mão<span>Formulário completo, com parcelas e transferências</span></span></button>
    <p class="small m-hide">No computador, você também pode soltar arquivos em qualquer lugar da tela ou colar um print com Ctrl+V.</p>`, '', {
    onClick: e => { const b = e.target.closest('[data-p]'); if (!b) return; const p = b.dataset.p; sheetClose(); if (p === 'files') pickFiles(); if (p === 'text') openText(); if (p === 'manual') openTx(); } });
}
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function openText(prefill) {
  let listening = false, rec = null;
  sheet('Escrever, ditar ou colar', `<p class="sub">Um gasto por linha, do jeito que você falaria. Também dá para colar a notificação do banco, linhas do extrato ou um print.</p>
    <textarea id="qtext" rows="6" autofocus placeholder="Ex.: almoço 32,90 no crédito ontem&#10;Pix de 150 pra minha mãe&#10;recebi 2.000 de salário no Inter">${esc(prefill || '')}</textarea>
    ${SR ? `<button type="button" id="mic" style="margin-top:10px">${ic('i-mic')}Ditar</button>` : ''}${ERR}`,
  '<span class="sp"></span><button class="pri" type="submit">Ler e lançar</button>', {
    onClick: e => {
      if (!e.target.closest('#mic')) return;
      const ta = $('#qtext'), btn = $('#mic');
      if (listening && rec) { rec.stop(); return; }
      rec = new SR(); rec.lang = 'pt-BR'; rec.interimResults = true; rec.continuous = true;
      const base = ta.value ? ta.value.replace(/\s*$/, '\n') : '';
      rec.onresult = ev => { let t = ''; for (const r of ev.results) t += r[0].transcript; ta.value = base + t.trim(); };
      rec.onstart = () => { listening = true; btn.innerHTML = ic('i-mic') + 'Parar'; };
      rec.onend = () => { listening = false; if (btn.isConnected) btn.innerHTML = ic('i-mic') + 'Ditar'; };
      rec.onerror = ev => { ferr(ev.error === 'not-allowed' ? 'O navegador não deixou usar o microfone.' : 'O ditado parou. Tente de novo.'); };
      try { rec.start(); } catch (err) { ferr('O microfone não está disponível agora.'); }
    },
    onSubmit: () => {
      const v = $('#qtext').value.trim(); if (!v) return ferr('Escreva algo primeiro.');
      if (listening && rec) rec.stop();
      sheetClose(); ingest([{ text: v }]);
    } });
  $('#qtext').addEventListener('paste', e => { const fs = [...(e.clipboardData && e.clipboardData.files || [])]; if (fs.length) { e.preventDefault(); sheetClose(); ingest(fs.map(file => ({ file }))); } });
}
// arrastar e soltar, colar em qualquer lugar
let dragN = 0;
addEventListener('dragenter', e => { if ([...(e.dataTransfer && e.dataTransfer.types || [])].includes('Files')) { dragN++; $('#drop').classList.add('on'); e.preventDefault(); } });
addEventListener('dragleave', () => { dragN = Math.max(0, dragN - 1); if (!dragN) $('#drop').classList.remove('on'); });
addEventListener('dragover', e => { if ([...(e.dataTransfer && e.dataTransfer.types || [])].includes('Files')) e.preventDefault(); });
addEventListener('drop', e => { dragN = 0; $('#drop').classList.remove('on'); const fs = [...(e.dataTransfer && e.dataTransfer.files || [])]; if (fs.length) { e.preventDefault(); ingest(fs.map(file => ({ file }))); } });
addEventListener('paste', e => {
  const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  const fs = [...(e.clipboardData && e.clipboardData.files || [])];
  if (fs.length) { e.preventDefault(); ingest(fs.map(file => ({ file }))); return; }
  const txt = e.clipboardData && e.clipboardData.getData('text');
  if (txt && txt.trim()) { e.preventDefault(); openText(txt.trim()); }
});
