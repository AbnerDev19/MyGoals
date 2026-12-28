#!/usr/bin/env node
// Verificações estáticas da interface web (sem dependências): sintaxe, referências e ações conectadas.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const www = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www');
const errors = [];
const fail = (m) => errors.push(m);
const read = (f) => fs.readFileSync(path.join(www, f), 'utf8');

// 1) Sintaxe de todos os .js
const jsFiles = fs.readdirSync(path.join(www, 'js')).filter((f) => f.endsWith('.js')).map((f) => 'js/' + f).concat('sw.js');
jsFiles.forEach((f) => { try { execFileSync(process.execPath, ['--check', path.join(www, f)], { stdio: 'pipe' }); } catch (e) { fail(`Erro de sintaxe em ${f}: ${String(e.stderr).split('\n').slice(0, 3).join(' ')}`); } });

// 2) index.html referencia arquivos que existem, e todo .js/.css da pasta é referenciado
const html = read('index.html');
const refs = [...html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css|webmanifest))"/g)].map((m) => m[1]);
refs.forEach((r) => { if (!fs.existsSync(path.join(www, r))) fail(`index.html referencia arquivo inexistente: ${r}`); });
jsFiles.filter((f) => f !== 'sw.js').forEach((f) => { if (!refs.includes(f)) fail(`${f} existe mas não é carregado pelo index.html`); });
fs.readdirSync(path.join(www, 'css')).forEach((f) => { if (!refs.includes('css/' + f)) fail(`css/${f} não é carregado pelo index.html`); });

// 3) Todo data-a usado nas telas tem um manipulador em ACTIONS (evita botão decorativo)
const app = read('js/app.js');
const actionsStart = app.indexOf('const ACTIONS = {');
const block = app.slice(actionsStart, app.indexOf('\n  };', actionsStart));
const handlers = new Set([...block.matchAll(/^ {4}(\w+)\(/gm)].map((m) => m[1]));
['index.html', 'js/views.js', 'js/sheets.js', 'js/heatmap.js', 'js/app.js'].forEach((f) => {
  new Set([...read(f).matchAll(/data-a="(\w+)"/g)].map((m) => m[1])).forEach((a) => { if (!handlers.has(a)) fail(`${f}: ação "${a}" não tem manipulador em ACTIONS`); });
});
const confirms = new Set([...app.matchAll(/what: '(\w+)'/g)].map((m) => m[1]));
const confBlock = app.slice(app.indexOf('const CONFIRM = {'), app.indexOf('/* ---------- backup'));
confirms.forEach((c) => { if (!new RegExp('^ {4}' + c + '\\(', 'm').test(confBlock)) fail(`confirmação "${c}" sem implementação em CONFIRM`); });

// 3b) ids usados em getElementById existem no index.html ou nas telas
const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
const allUi = read('js/views.js') + read('js/sheets.js') + app;
[...app.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]).forEach((id) => { if (!ids.has(id) && !allUi.includes(`id="${id}"`)) fail(`id "${id}" usado em app.js não existe em nenhum HTML gerado`); });

// 3c) Ícones referenciados no JS existem em icons.js
const iconsMod = require(path.join(www, 'js', 'icons.js'));
const iconNames = new Set();
const addIcon = (n) => { if (n && /^[a-z0-9-]+$/.test(n)) iconNames.add(n); };
jsFiles.filter((f) => f !== 'js/icons.js' && f !== 'sw.js').forEach((f) => {
  const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  [...src.matchAll(/\bI\('([a-z0-9-]+)'\)/g)].forEach((m) => addIcon(m[1]));
  [...src.matchAll(/\bsectionH\('([a-z0-9-]+)'/g)].forEach((m) => addIcon(m[1]));
  [...src.matchAll(/\bicon:\s*'([a-z0-9-]+)'/g)].forEach((m) => addIcon(m[1]));
  [...src.matchAll(/\bthemeBtn\([^,]+,\s*[^,]+,\s*'([a-z0-9-]+)'\)/g)].forEach((m) => addIcon(m[1]));
  if (f === 'js/gamification.js') {
    [...src.matchAll(/\btrack\('[^']+',\s*'([a-z0-9-]+)'/g)].forEach((m) => addIcon(m[1]));
    [...src.matchAll(/^\s*\['[a-z0-9_]+',\s*'([a-z0-9-]+)',/gm)].forEach((m) => addIcon(m[1]));
    [...src.matchAll(/return \['mes_[^,]+,\s*'([a-z0-9-]+)',/g)].forEach((m) => addIcon(m[1]));
  }
});
// Ícones das abas e sub-abas (TABS, Jornada seg)
const tabsMatch = app.match(/const TABS = \[([^\]]*(?:\[[^\]]*\][^\]]*)*)\];/);
if (tabsMatch) [...tabsMatch[1].matchAll(/,\s*'([a-z0-9-]+)'\]/g)].forEach((m) => addIcon(m[1]));
const jtabsMatch = read('js/views.js').match(/\[\['miss'[^\n]+/);
if (jtabsMatch) [...jtabsMatch[0].matchAll(/,\s*'([a-z0-9-]+)'\]/g)].forEach((m) => addIcon(m[1]));
iconNames.forEach((name) => { if (!iconsMod.has(name)) fail(`ícone "${name}" referenciado no JS não existe em js/icons.js`); });

// 4) Service worker lista todos os arquivos do app (JS, CSS, manifest, fontes, ícones)
const sw = read('sw.js');
const assetsMatch = sw.match(/const\s+ASSETS\s*=\s*\[([\s\S]*?)\]/);
if (!assetsMatch) fail('sw.js: array ASSETS não encontrado');
const swAssets = new Set(assetsMatch ? [...assetsMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]) : []);
refs.filter((r) => /\.(js|css|webmanifest)$/.test(r)).forEach((r) => { if (!swAssets.has('./' + r)) fail(`sw.js não inclui ${r} no cache`); });
fs.readdirSync(path.join(www, 'css')).filter((f) => f.endsWith('.css')).forEach((f) => {
  const css = read('css/' + f);
  [...css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].forEach((m) => {
    const raw = m[1];
    if (/^(data:|https?:)/.test(raw)) return;
    const rel = path.posix.normalize(path.posix.join('css', raw));
    if (!fs.existsSync(path.join(www, rel))) fail(`css/${f} referencia asset inexistente: ${raw}`);
    if (!swAssets.has('./' + rel)) fail(`sw.js não inclui ${rel} (referenciado por css/${f}) no cache`);
  });
});
const manifestPath = path.join(www, 'manifest.webmanifest');
if (fs.existsSync(manifestPath)) {
  try {
    const mf = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    (mf.icons || []).forEach((ic) => {
      if (!ic.src) return;
      const rel = path.posix.normalize(ic.src.replace(/^\.\//, ''));
      if (!fs.existsSync(path.join(www, rel))) fail(`manifest.webmanifest referencia ícone inexistente: ${ic.src}`);
      if (!swAssets.has('./' + rel)) fail(`sw.js não inclui ${rel} (referenciado por manifest.webmanifest) no cache`);
    });
  } catch (e) { fail(`manifest.webmanifest inválido: ${e.message}`); }
}

// 5) Boas práticas: sem rede externa, sem eval/alert/confirm/prompt nativos
jsFiles.forEach((f) => {
  const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const stripped = src.replace(/\bopenConfirm\(/g, '').replace(/\bfunction\s+confirm\s*\(\s*c\s*,\s*ov\s*\)/g, '');
  if (/(^|[^.\w])(alert|confirm|prompt)\s*\(|\b(?:window|globalThis|self|g)\s*(?:\??\.\s*(?:alert|confirm|prompt)|\[\s*['"`](?:alert|confirm|prompt)['"`]\s*\])\s*\(/m.test(stripped)) {
    fail(`${f}: uso de alert/confirm/prompt nativo`);
  }
  if (/https?:\/\/(?!localhost)/.test(src.replace(/https?:\/\/www\.w3\.org[^'"]*/g, '')) && f !== 'sw.js') fail(`${f}: referência a URL externa`);
  if (/\beval\(|new Function\(/.test(src)) fail(`${f}: uso de eval/new Function`);
});

if (errors.length) { errors.forEach((e) => console.error('::error::' + e)); console.error(`\n${errors.length} problema(s) encontrado(s).`); process.exit(1); }
console.log(`Verificações estáticas OK: ${jsFiles.length} scripts, ${refs.length} referências, ${handlers.size} ações, ${iconNames.size} ícones.`);
