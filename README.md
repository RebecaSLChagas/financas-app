# Finanças

App pessoal de finanças que roda no navegador do celular e do PC, sem servidor e sem IA.

- **Dados**: ficam em cada aparelho e são sincronizados com um repositório privado do GitHub (`financas-dados`), um arquivo JSON por documento em `dados/`. A conexão usa uma chave do GitHub (fine-grained token) com acesso só a esse repositório e permissão *Contents: Read and write*.
- **Leitura de extratos**: OFX, CSV e PDF lidos por regras no próprio aparelho (pdf.js); prints e fotos lidos por reconhecimento de texto no aparelho (Tesseract, português).
- **Sem internet**: o app abre e salva normalmente; envia tudo quando a conexão volta.

## Estrutura

- `src/core.js` regras de dinheiro, faturas, transferências, parcelas, patrimônio
- `src/parse.js` leitura de extratos e textos, categorias por palavras, junção de alterações de dois aparelhos
- `src/gitdb.js` banco local + sincronização com o GitHub
- `src/store.js` leitura e gravação das coleções
- `src/ui/*.js` telas; `src/index.template.html` visual
- `public/` manifesto e ícones; `vendor/` pdf.js, Tesseract e a fonte, servidos daqui mesmo
- `docs/` versão pronta, publicada pelo GitHub Pages (gerada por `node build.js`)

## Desenvolvimento

```
node build.js                 # gera docs/
node --test test/core.test.js test/parse.test.js
node test/ui.e2e.js           # ponta a ponta com GitHub falso (precisa de Playwright + Chrome)
```
