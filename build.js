// Gera a pasta docs/ (publicada pelo GitHub Pages) com tudo que o app precisa para rodar sozinho (sem servidor, sem IA).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const D = __dirname, OUT = path.join(D, 'docs');
const r = f => fs.readFileSync(path.join(D, 'src', f), 'utf8').replace(/<\/script/gi, '<\\/script');
const ui = ['base', 'views', 'forms', 'intake', 'main'].map(n => r('ui/' + n + '.js')).join('\n');
let html = fs.readFileSync(path.join(D, 'src/index.template.html'), 'utf8');
html = html.replace('/*CORE*/', () => r('core.js')).replace('/*PARSE*/', () => r('parse.js')).replace('/*GITDB*/', () => r('gitdb.js'))
  .replace('/*STORE*/', () => r('store.js')).replace('/*UI*/', () => "{\n'use strict';\n" + ui + '\n}');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'index.html'), html);
fs.cpSync(path.join(D, 'vendor'), path.join(OUT, 'vendor'), { recursive: true });
fs.cpSync(path.join(D, 'public'), OUT, { recursive: true });
// lista do que o celular guarda para abrir sem internet; a versão muda a cada build
const files = [];
(function walk(dir) { for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); if (fs.statSync(p).isDirectory()) walk(p); else files.push(path.relative(OUT, p).split(path.sep).join('/')); } })(OUT);
const core = files.filter(f => !/^vendor\/(tesseract|pdf)\//.test(f) && !/LICENSE|\.md$|sw\.js$|\.nojekyll$/.test(f));
const hash = crypto.createHash('sha1'); for (const f of files.sort()) hash.update(f).update(fs.readFileSync(path.join(OUT, f)));
const sw = fs.readFileSync(path.join(D, 'src/sw.js'), 'utf8').replace('/*VERSION*/', hash.digest('hex').slice(0, 10)).replace('/*CORE_FILES*/', JSON.stringify(['./', ...core]));
fs.writeFileSync(path.join(OUT, 'sw.js'), sw);
console.log('docs/', files.length + 1, 'arquivos; index.html', html.length, 'bytes');
