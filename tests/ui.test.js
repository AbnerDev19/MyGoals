// Teste de fumaça da interface em jsdom: carrega index.html + scripts como o WebView e navega pelas telas.
// Não substitui testes em aparelho real (layout/toque/teclado virtual não são verificados aqui).
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const www = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www');

const opened = [];
test.after(() => opened.forEach((w) => { try { w.close(); } catch (e) { /* já fechada */ } }));
function boot(initialStorage) {
  const html = fs.readFileSync(path.join(www, 'index.html'), 'utf8').replace(/<script src="[^"]*"><\/script>/g, '');
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push(String(e.stack || e)));
  vc.on('error', (e) => errors.push(String(e)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window; opened.push(w);
  Object.entries(initialStorage || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
  w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  w.CSS = { escape: (s) => String(s) };
  w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {};
  w.addEventListener('error', (e) => errors.push(String(e.error && e.error.stack || e.message)));
  const order = [...fs.readFileSync(path.join(www, 'index.html'), 'utf8').matchAll(/<script src="([^"]*)"><\/script>/g)].map((m) => m[1]);
  order.forEach((f) => { w.eval(fs.readFileSync(path.join(www, f), 'utf8') + '\n//# sourceURL=' + f); });
  const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
  const click = (el) => { assert.ok(el, 'elemento para clicar não encontrado'); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); };
  const clickA = (a, extra) => click($(`[data-a="${a}"]${extra || ''}`));
  const type = (sel, v) => { const el = $(sel); el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); };
  return { w, dom, errors, $, $$, click, clickA, type, tab: (t) => clickA('tab', `[data-v="${t}"]`), text: () => w.document.body.textContent };
}

test('primeiro uso: estado vazio acolhedor, sem erros e sem dados de exemplo', () => {
  const a = boot();
  assert.match(a.text(), /Comece com um passo pequeno/);
  assert.equal(a.$$('.item').length, 0);
  assert.deepEqual(a.errors, []);
});
test('todas as abas renderizam sem erro (vazias)', () => {
  const a = boot();
  ['prog', 'agenda', 'dia', 'aju', 'hoje'].forEach((t) => { a.tab(t); assert.ok(a.$('#app .page'), t); });
  assert.deepEqual(a.errors, []);
});
test('criar hábito, concluir, desfazer e ver XP no histórico', () => {
  const a = boot();
  a.clickA('menu'); a.clickA('hnew');
  a.type('#f-name', 'Meditar'); a.clickA('hsave');
  assert.equal(a.$('.scrim'), null);
  const chk = a.$('.item [data-a="htog"]');
  assert.equal(chk.getAttribute('aria-pressed'), 'false');
  a.click(chk);
  assert.equal(a.$('.item [data-a="htog"]').getAttribute('aria-pressed'), 'true');
  assert.match(a.$('#toast').textContent, /\+\d+ XP/);
  a.click(a.$('.item [data-a="htog"]'));
  assert.equal(a.$('.item [data-a="htog"]').getAttribute('aria-pressed'), 'false');
  a.tab('prog'); a.clickA('jtab', '[data-v="hist"]');
  assert.match(a.text(), /Estorno/);
  assert.deepEqual(a.errors, []);
});
test('validação de formulário mostra erro acessível e não cria hábito vazio', () => {
  const a = boot();
  a.clickA('menu'); a.clickA('hnew'); a.clickA('hsave');
  assert.equal(a.$('#f-err').hidden, false);
  assert.equal(a.$('#f-err').getAttribute('role'), 'alert');
  assert.equal(JSON.parse(a.w.localStorage.getItem('mygoals-v3')).goals.length, 0);
});
test('tarefa com horário aparece em Hoje, na Agenda (dia e semana) e pode ser editada e excluída com confirmação', () => {
  const a = boot();
  a.clickA('menu'); a.clickA('tnew');
  a.type('#f-title', 'Reunião'); a.type('#f-time', '05:30'); a.$('#f-prio').checked = true; a.clickA('tsave');
  assert.match(a.text(), /Reunião/); assert.match(a.text(), /Prioridade alta/);
  a.tab('agenda'); assert.match(a.text(), /05:30/);
  a.clickA('aview', '[data-v="semana"]'); assert.match(a.$('.agenda-grid').textContent, /Reunião/); // hora 05h agora visível
  a.clickA('tedit'); a.type('#f-title', 'Reunião 2'); a.clickA('tsave'); assert.match(a.text(), /Reunião 2/);
  a.clickA('tedit'); a.clickA('tdelask');
  assert.match(a.text(), /Excluir tarefa\?/);
  a.clickA('close'); assert.ok(a.$('#f-title'), 'cancelar volta ao formulário');
  a.clickA('tdelask'); a.clickA('yes');
  assert.doesNotMatch(a.$('#app').textContent, /Reunião 2/);
  assert.deepEqual(a.errors, []);
});
test('notas: criar, buscar e excluir com confirmação', () => {
  const a = boot();
  a.tab('dia'); a.clickA('nnew'); a.type('#nt', 'Ideia'); a.type('#nb', 'conteúdo importante'); a.type('#ntg', 'x, y'); a.clickA('nsave');
  assert.match(a.$('#nl').textContent, /Ideia/);
  a.type('#q', 'inexistente'); assert.match(a.$('#nl').textContent, /Nada encontrado/);
  a.type('#q', 'importante'); assert.match(a.$('#nl').textContent, /Ideia/);
  a.clickA('nopen'); a.clickA('ndelask'); a.clickA('close'); assert.ok(a.$('#nt'), 'cancelar volta à nota');
  a.clickA('ndelask'); a.clickA('yes'); assert.equal(a.$('.note'), null);
  assert.deepEqual(a.errors, []);
});
test('botão Voltar: fecha camadas, volta para Hoje e só então permite sair', () => {
  const a = boot();
  assert.equal(a.w.MGApp.handleBack(), 'exit');
  a.tab('aju'); assert.equal(a.w.MGApp.handleBack(), 'tab'); assert.ok(a.$('[data-a="tab"][data-v="hoje"][aria-current="page"]'));
  a.clickA('menu'); assert.equal(a.w.MGApp.handleBack(), 'modal'); assert.equal(a.$('.scrim'), null);
  assert.equal(a.w.MGApp.handleBack(), 'exit');
});
test('importar backup inválido mostra erro e não altera os dados', () => {
  const a = boot();
  a.clickA('menu'); a.clickA('hnew'); a.type('#f-name', 'Salvar'); a.clickA('hsave');
  const before = a.w.localStorage.getItem('mygoals-v3');
  a.tab('aju'); a.clickA('importopen'); a.type('#imp-text', '{"isso":"não é backup"}'); a.clickA('impanalyze');
  assert.match(a.text(), /Backup recusado/);
  assert.equal(a.$('[data-a="impapply"]'), null);
  assert.equal(a.w.localStorage.getItem('mygoals-v3'), before);
});
test('importar backup válido: pré-visualiza, confirma, substitui e guarda cópia', () => {
  const src = boot(); src.clickA('menu'); src.clickA('hnew'); src.type('#f-name', 'Do backup'); src.clickA('hsave');
  const json = src.w.MG.backup.toJson(src.w.MG.storage.load(src.w.localStorage).state);
  const a = boot();
  a.tab('aju'); a.clickA('importopen'); a.type('#imp-text', json); a.clickA('impanalyze');
  assert.match(a.text(), /Conteúdo do backup/);
  a.clickA('impapply');
  a.tab('hoje'); assert.match(a.text(), /Do backup/);
  assert.ok(a.w.localStorage.getItem('mygoals-v3-snapshot'));
  assert.deepEqual(a.errors, []);
});
test('migração: dados v2 no localStorage aparecem na v3 e a chave v2 permanece', () => {
  const v2 = { p: { name: 'Abner', photo: '' }, goals: [{ id: 'g0', name: 'Beber água', emoji: '', color: '#0A84FF', type: 'daily', target: 8, unit: 'copos', start: '2025-03-01' }], e: { g0: { '2025-03-01': 8 } }, tasks: [], notes: [], game: { baseXp: 10, awards: [], unlocked: {}, missionClaims: {}, activeDays: {}, claimedKeys: { 'goalday:g0:2025-03-01': true } } };
  const a = boot({ 'mygoals-v2': JSON.stringify(v2) });
  assert.match(a.text(), /Beber água/); assert.match(a.text(), /versão 3/);
  assert.equal(a.w.localStorage.getItem('mygoals-v2'), JSON.stringify(v2));
  assert.ok(a.w.localStorage.getItem('mygoals-v3'));
  assert.deepEqual(a.errors, []);
});
test('dados de exemplo: exige confirmação, guarda cópia e pode ser desfeito', () => {
  const a = boot();
  a.tab('aju'); a.clickA('sample'); assert.match(a.text(), /Carregar dados de exemplo\?/);
  a.clickA('yes'); a.tab('hoje'); assert.ok(a.$$('.item').length > 0);
  a.tab('aju'); a.clickA('restoresnap'); a.clickA('yes'); a.tab('hoje');
  assert.equal(a.$$('.item').length, 0);
  assert.deepEqual(a.errors, []);
});
test('tela Jornada com dados de exemplo: missões, conquistas bloqueadas com critério, evolução', () => {
  const a = boot();
  a.tab('aju'); a.clickA('sample'); a.clickA('yes'); a.tab('prog');
  assert.match(a.text(), /XP restantes/);
  assert.ok(a.$$('.mission').length >= 6);
  a.clickA('jtab', '[data-v="conq"]'); assert.ok(a.$$('.badge-card.locked').length > 0); assert.match(a.$('.badge-card.locked').textContent, /Bloqueada/);
  a.clickA('jtab', '[data-v="evo"]'); assert.ok(a.$('.gh-cells i'));
  assert.deepEqual(a.errors, []);
});
test('acessibilidade básica: botões de ícone têm nome, abas têm aria-current, HTML sem ids duplicados', () => {
  const a = boot(); a.tab('aju'); a.clickA('sample'); a.clickA('yes'); a.tab('hoje');
  const nameless = a.$$('button').filter((b) => !b.textContent.trim() && !b.getAttribute('aria-label'));
  assert.deepEqual(nameless.map((b) => b.outerHTML.slice(0, 80)), []);
  const ids = a.$$('[id]').map((e) => e.id); assert.equal(new Set(ids).size, ids.length);
  assert.equal(a.$$('#nv [aria-current="page"]').length, 1);
});
test('tema: preferência é persistida e aplicada', () => {
  const a = boot(); a.tab('aju'); a.clickA('theme', '[data-v="dark"]');
  assert.equal(a.w.document.documentElement.getAttribute('data-theme'), 'dark');
  assert.equal(JSON.parse(a.w.localStorage.getItem('mygoals-v3')).prefs.theme, 'dark');
  assert.equal(a.$('meta[name="theme-color"]').getAttribute('content'), '#111317');
});
test('JS-02: estado stale limpa hold e banner após sample/clear/restore/import e volta a salvar', () => {
  const v2 = JSON.stringify({ goals: [], e: {}, tasks: [], notes: [] });
  const a = boot({ 'mygoals-v2': v2, 'mygoals-v3': '{corrompido' });
  assert.match(a.$('#app').textContent, /ANTIGOS/);
  a.tab('aju'); a.clickA('sample'); a.clickA('yes');
  assert.doesNotMatch(a.$('#app').textContent, /ANTIGOS/);
  const afterSample = JSON.parse(a.w.localStorage.getItem('mygoals-v3'));
  assert.ok(afterSample.goals.length > 0, 'sample persistiu no localStorage');
  a.clickA('clear'); a.clickA('yes');
  assert.equal(JSON.parse(a.w.localStorage.getItem('mygoals-v3')).goals.length, 0, 'clear persistiu');
  a.clickA('restoresnap'); a.clickA('yes');
  assert.ok(JSON.parse(a.w.localStorage.getItem('mygoals-v3')).goals.length > 0, 'restore persistiu');

  // Import também limpa hold e banner stale
  const src = boot(); src.clickA('menu'); src.clickA('hnew'); src.type('#f-name', 'Importado'); src.clickA('hsave');
  const json = src.w.MG.backup.toJson(src.w.MG.storage.load(src.w.localStorage).state);
  const b = boot({ 'mygoals-v2': v2, 'mygoals-v3': '{quebrado' });
  b.tab('aju'); b.clickA('importopen'); b.type('#imp-text', json); b.clickA('impanalyze'); b.clickA('impapply');
  assert.doesNotMatch(b.$('#app').textContent, /ANTIGOS/);
  b.tab('hoje'); b.clickA('htog');
  const saved = JSON.parse(b.w.localStorage.getItem('mygoals-v3'));
  assert.ok(Object.keys(saved.e[saved.goals[0].id]).length > 0, 'edição após import em stale persistiu');
});
test('JS-05: excluir tarefa concluída ou nota preserva aviso de estorno de XP', () => {
  const a = boot();
  a.clickA('menu'); a.clickA('tnew'); a.type('#f-title', 'Paga XP'); a.clickA('tsave');
  a.clickA('ttog');
  a.clickA('tedit'); a.clickA('tdelask'); a.clickA('yes');
  assert.match(a.$('#toast').textContent, /Tarefa excluída.*-\d+ XP/);
  a.tab('dia'); a.clickA('nnew'); a.type('#nt', 'Nota XP'); a.clickA('nsave');
  a.clickA('nopen'); a.clickA('ndelask'); a.clickA('yes');
  assert.match(a.$('#toast').textContent, /Nota excluída.*-\d+ XP/);
});
test('JS-06: nameTimer é descarregado no flush() e cancelado no replaceState()', async () => {
  const a = boot();
  a.tab('aju');
  const nm = a.$('#nm'); nm.value = 'Ana'; nm.dispatchEvent(new a.w.Event('input', { bubbles: true }));
  a.w.MGApp.flush();
  assert.equal(JSON.parse(a.w.localStorage.getItem('mygoals-v3')).p.name, 'Ana');

  const src = boot(); src.tab('aju');
  const snm = src.$('#nm'); snm.value = 'BackupNome'; snm.dispatchEvent(new src.w.Event('input', { bubbles: true }));
  src.w.MGApp.flush();
  const json = src.w.MG.backup.toJson(src.w.MG.storage.load(src.w.localStorage).state);

  nm.value = 'StaleTyping'; nm.dispatchEvent(new a.w.Event('input', { bubbles: true }));
  a.clickA('importopen'); a.type('#imp-text', json); a.clickA('impanalyze'); a.clickA('impapply');
  await new Promise((r) => setTimeout(r, 460));
  assert.equal(JSON.parse(a.w.localStorage.getItem('mygoals-v3')).p.name, 'BackupNome');
});
test('JS-11 UI: meta vazia/fracionária marca f-target (não f-name) e limpa aria-invalid ao corrigir', () => {
  const a = boot();
  a.clickA('menu'); a.clickA('hnew');
  a.type('#f-name', 'Beber água');
  a.type('#f-type', 'daily');
  a.type('#f-target', '');
  a.clickA('hsave');
  assert.equal(a.$('#f-target').getAttribute('aria-invalid'), 'true');
  assert.equal(a.$('#f-name').getAttribute('aria-invalid'), null);
  a.type('#f-target', '1.5'); a.clickA('hsave');
  assert.equal(a.$('#f-target').getAttribute('aria-invalid'), 'true');
  a.type('#f-target', '8'); a.clickA('hsave');
  assert.equal(a.$('.scrim'), null);
  assert.equal(a.$('#toast').textContent, 'Hábito criado.');
});
test('JS-18, JS-19, JS-21, UI-29: foto em sample, toast unarchive, npin/ncol in-place e body.ov-open', () => {
  const photo = 'data:image/png;base64,AAAA';
  const init = { schemaVersion: 3, p: { name: '', photo }, goals: [], e: {}, tasks: [], notes: [], game: { ledger: [], unlocked: {}, missionClaims: {}, legacyActiveDays: {}, bestStreak: 0 }, prefs: { theme: 'auto' }, meta: { createdAt: 1, migratedFrom: null } };
  const a = boot({ 'mygoals-v3': JSON.stringify(init) });
  assert.equal(a.w.document.body.classList.contains('ov-open'), false);
  a.tab('aju'); a.clickA('sample');
  assert.equal(a.w.document.body.classList.contains('ov-open'), true);
  a.clickA('yes');
  assert.equal(a.w.document.body.classList.contains('ov-open'), false);
  assert.equal(JSON.parse(a.w.localStorage.getItem('mygoals-v3')).p.photo, photo);

  // Arquivar e restaurar hábito mostra toast
  a.tab('hoje'); a.clickA('hdet'); a.clickA('hedit'); a.clickA('hdelask'); a.clickA('yes');
  a.tab('aju'); a.clickA('unarchive');
  assert.match(a.$('#toast').textContent, /Hábito restaurado/);

  // Nota: npin e ncol atualizam in-place sem recriar input nem comer vírgula final
  a.tab('dia'); a.clickA('nnew');
  const nb = a.$('#nb'), ntg = a.$('#ntg');
  a.type('#ntg', 'foco, ');
  a.clickA('npin');
  assert.equal(a.$('#nb'), nb);
  assert.equal(a.$('#ntg').value, 'foco, ');
  assert.equal(a.$('[data-a="npin"]').getAttribute('aria-pressed'), 'true');
  a.clickA('ncol', '[data-v="2"]');
  assert.equal(a.$('#nb'), nb);
  assert.equal(a.$('[data-a="ncol"][data-v="2"]').getAttribute('aria-pressed'), 'true');
  assert.equal(a.$('.editor').style.getPropertyValue('--nc'), '#fbbc04');
});
test('UI-36 e confirm(): célula heatmap selecionável por clique/teclado e confirm sem role duplicado', () => {
  const a = boot(); a.tab('aju'); a.clickA('sample');
  const dlg = a.$('.sheet');
  assert.equal(dlg.getAttribute('role'), 'alertdialog');
  assert.equal((dlg.outerHTML.match(/\brole=/g) || []).length, 1);
  a.clickA('yes'); a.tab('prog'); a.clickA('jtab', '[data-v="evo"]');
  const cell = a.$('.gh-cells i[data-tip]');
  assert.equal(cell.getAttribute('tabindex'), '0');
  a.click(cell);
  assert.ok(cell.classList.contains('sel'));
  cell.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.equal(cell.classList.contains('sel'), false);
});
test('arrastar (swipe): troca abas, ignora borda/curto/vertical/overlay/scrollable/Text node, preview drag e suprime click', async () => {
  const a = boot();
  const touch = (type, target, x, y, touchesCount = 1) => {
    const ev = new a.w.Event(type, { bubbles: true, cancelable: true });
    const pt = { clientX: x, clientY: y };
    ev.touches = type === 'touchend' ? [] : Array.from({ length: touchesCount }, () => pt);
    ev.changedTouches = [pt];
    target.dispatchEvent(ev);
  };
  const active = () => a.$('#nv [aria-current="page"]').dataset.v;
  const target = () => a.$('#app .page');

  // Swipe normal esquerda: hoje -> prog (com live preview em touchmove)
  touch('touchstart', target(), 300, 200);
  touch('touchmove', target(), 180, 202);
  assert.match(target().style.transform, /translateX\(-/);
  touch('touchend', target(), 160, 202);
  assert.equal(active(), 'prog');
  assert.ok(a.$('#app .page').classList.contains('in-right'));
  assert.equal(a.$('#app .page').style.transform, '');

  // Clique sintético logo após swipe deve ser suprimido
  a.clickA('tab', '[data-v="dia"]');
  assert.equal(active(), 'prog');
  await new Promise((r) => setTimeout(r, 140));

  // Swipe normal direita: prog -> hoje
  touch('touchstart', target(), 150, 200);
  touch('touchend', target(), 290, 204);
  assert.equal(active(), 'hoje');
  assert.ok(a.$('#app .page').classList.contains('in-left'));
  await new Promise((r) => setTimeout(r, 140));

  // Swipe na primeira aba para a direita não troca
  touch('touchstart', target(), 150, 200);
  touch('touchend', target(), 300, 200);
  assert.equal(active(), 'hoje');

  // Swipe curto ignorado
  touch('touchstart', target(), 300, 200);
  touch('touchend', target(), 250, 200);
  assert.equal(active(), 'hoje');

  // Swipe na zona de borda (< 24px ou > innerWidth - 24) ignorado
  touch('touchstart', target(), 10, 200);
  touch('touchend', target(), 200, 200);
  assert.equal(active(), 'hoje');
  touch('touchstart', target(), a.w.innerWidth - 10, 200);
  touch('touchend', target(), a.w.innerWidth - 200, 200);
  assert.equal(active(), 'hoje');

  // Scroll vertical cancela swipe mesmo se touchend derivar para o lado
  touch('touchstart', target(), 300, 200);
  touch('touchmove', target(), 295, 240);
  touch('touchend', target(), 120, 240);
  assert.equal(active(), 'hoje');

  // touchend com overlay aberto durante o gesto não troca aba
  touch('touchstart', target(), 300, 200);
  a.clickA('menu');
  touch('touchend', target(), 120, 200);
  assert.equal(active(), 'hoje');
  a.w.MGApp.handleBack();

  // touchstart em Text node não lança erro e funciona
  const h1Text = a.$('#app h1').firstChild;
  touch('touchstart', h1Text, 300, 200);
  touch('touchend', h1Text, 140, 200);
  assert.equal(active(), 'prog');
  assert.deepEqual(a.errors, []);
  await new Promise((r) => setTimeout(r, 140));

  // Swipe ignorado dentro de input
  a.tab('dia');
  touch('touchstart', a.$('#q'), 150, 200);
  touch('touchend', a.$('#q'), 320, 200);
  assert.equal(active(), 'dia');

  // Swipe na última aba (dia) para a esquerda não troca
  touch('touchstart', target(), 300, 200);
  touch('touchend', target(), 100, 200);
  assert.equal(active(), 'dia');

  // Voltar de Ajustes anima com in-left
  a.tab('aju');
  assert.equal(a.w.MGApp.handleBack(), 'tab');
  assert.ok(a.$('#app .page').classList.contains('in-left'));
  assert.equal(active(), 'hoje');

  // Swipe dentro de container com rolagem horizontal (.gh-scroll overflowing) e [data-no-swipe] é ignorado
  const scroller = a.w.document.createElement('div');
  scroller.className = 'gh-scroll';
  scroller.style.overflowX = 'auto';
  Object.defineProperty(scroller, 'scrollWidth', { value: 600 });
  Object.defineProperty(scroller, 'clientWidth', { value: 300 });
  a.$('#app .page').appendChild(scroller);
  touch('touchstart', scroller, 300, 200);
  touch('touchend', scroller, 100, 200);
  assert.equal(active(), 'hoje');

  const noSwipe = a.w.document.createElement('div');
  noSwipe.setAttribute('data-no-swipe', '');
  a.$('#app .page').appendChild(noSwipe);
  touch('touchstart', noSwipe, 300, 200);
  touch('touchend', noSwipe, 100, 200);
  assert.equal(active(), 'hoje');

  // touchcancel limpa preview transform
  touch('touchstart', target(), 300, 200);
  touch('touchmove', target(), 180, 200);
  assert.match(target().style.transform, /translateX\(-/);
  touch('touchcancel', target(), 180, 200);
  assert.equal(target().style.transform, '');

  // Tocar na aba já ativa não reinicia animação
  a.$('#app .page').classList.remove('in-left', 'in-right');
  a.tab('hoje');
  assert.equal(a.$('#app .page').classList.contains('in-left'), false);
  assert.equal(a.$('#app .page').classList.contains('in-right'), false);
});
test('JS-22 e JS-07: doneOpen acompanha toggle em details[data-fold="done"] e checkDay preserva rascunho de nota', () => {
  const a = boot();
  a.clickA('menu'); a.clickA('hnew'); a.type('#f-name', 'Teste'); a.clickA('hsave');
  a.clickA('htog');
  const fold = a.$('details[data-fold="done"]');
  assert.ok(fold, 'details[data-fold="done"] deve existir');
  fold.open = true;
  fold.dispatchEvent(new a.w.Event('toggle'));
  a.clickA('htog'); a.clickA('htog');
  assert.equal(a.$('details[data-fold="done"]').open, true);
  // JS-07: virada de dia não apaga texto digitado no editor de nota
  a.tab('dia'); a.clickA('nnew');
  const nb = a.$('#nb'); nb.value = 'Rascunho da meia-noite';
  const origNow = a.w.MG.dates.now;
  const tom = new Date(origNow().getTime() + 86400000);
  a.w.MG.dates.setClock(() => tom);
  a.w.MGApp.onResume();
  assert.equal(a.$('#nb'), nb);
  assert.equal(a.$('#nb').value, 'Rascunho da meia-noite');
  assert.deepEqual(a.errors, []);
});
test('r2: exportFile/copyBackup persistem nome pendente, html.ov-open, ncol .tinted e unarchive toast com XP', () => {
  const a = boot();
  // exportFile persiste flushName() antes do timer de 400ms
  let savedJson = '';
  a.w.AndroidBridge = { saveFile(name, json) { savedJson = json; } };
  a.tab('aju');
  const nm = a.$('#nm');
  nm.value = 'NomeExportado'; nm.dispatchEvent(new a.w.Event('input', { bubbles: true }));
  a.clickA('export');
  assert.equal(JSON.parse(savedJson).data.p.name, 'NomeExportado');
  assert.equal(JSON.parse(a.w.localStorage.getItem('mygoals-v3')).p.name, 'NomeExportado');

  // copyBackup persiste flushName() antes do timer de 400ms
  a.w.document.execCommand = () => true;
  nm.value = 'NomeCopiado'; nm.dispatchEvent(new a.w.Event('input', { bubbles: true }));
  a.clickA('copy');
  assert.equal(JSON.parse(a.w.localStorage.getItem('mygoals-v3')).p.name, 'NomeCopiado');

  // html.ov-open sincroniza junto com body.ov-open
  a.clickA('importopen');
  assert.equal(a.w.document.documentElement.classList.contains('ov-open'), true);
  assert.equal(a.w.document.body.classList.contains('ov-open'), true);
  a.clickA('close');
  assert.equal(a.w.document.documentElement.classList.contains('ov-open'), false);
  assert.equal(a.w.document.body.classList.contains('ov-open'), false);

  // ncol alterna .tinted e remove --nc em "Sem cor"
  a.tab('dia'); a.clickA('nnew');
  const ed = a.$('.editor');
  assert.equal(ed.classList.contains('tinted'), false);
  a.clickA('ncol', '[data-v="3"]');
  assert.equal(ed.classList.contains('tinted'), true);
  assert.equal(ed.style.getPropertyValue('--nc'), '#fff475');
  a.clickA('ncol', '[data-v="0"]');
  assert.equal(ed.classList.contains('tinted'), false);
  assert.equal(ed.style.getPropertyValue('--nc'), '');
  a.clickA('nsave');

  // unarchive via botão em Ajustes mostra XP e conquista no toast
  a.w.MG.dates.setClock(() => new Date('2026-01-01T12:00:00'));
  a.tab('hoje'); a.clickA('menu'); a.clickA('hnew'); a.type('#f-name', 'Meta XP'); a.clickA('hsave');
  const st = JSON.parse(a.w.localStorage.getItem('mygoals-v3'));
  const gid = st.goals[0].id;
  for (let i = 0; i < 10; i++) st.e[gid][a.w.MG.dates.addKey('2026-01-01', i)] = 1;
  st.goals[0].archived = '2026-01-02';
  const b = boot({ 'mygoals-v3': JSON.stringify(st) });
  b.w.MG.dates.setClock(() => new Date('2026-01-12T12:00:00'));
  b.tab('aju'); b.clickA('unarchive');
  assert.match(b.$('#toast').textContent, /Hábito restaurado · \+\d+ XP/);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
});
test('r2: hdelask/tdelask preservam rascunho ao cancelar, tsave marca aria-invalid em f-date/f-time e arrastar reseta transform', () => {
  const a = boot();
  // hdelask preserva edição ao cancelar
  a.clickA('menu'); a.clickA('hnew'); a.type('#f-name', 'OriginalHabit'); a.clickA('hsave');
  a.clickA('hdet'); a.clickA('hedit');
  a.type('#f-name', 'EditedDraftHabit');
  a.clickA('hdelask');
  a.clickA('close');
  assert.equal(a.$('#f-name').value, 'EditedDraftHabit');
  a.clickA('close');

  // tdelask preserva edição ao cancelar
  a.clickA('menu'); a.clickA('tnew'); a.type('#f-title', 'OriginalTask'); a.clickA('tsave');
  a.tab('agenda');
  a.clickA('tedit');
  a.type('#f-title', 'EditedDraftTask');
  a.clickA('tdelask');
  a.clickA('close');
  assert.equal(a.$('#f-title').value, 'EditedDraftTask');

  // tsave marca f-date e f-time com aria-invalid
  a.type('#f-date', '');
  a.clickA('tsave');
  assert.equal(a.$('#f-date').getAttribute('aria-invalid'), 'true');
  assert.equal(a.$('#f-title').getAttribute('aria-invalid'), null);
  a.type('#f-date', '2026-12-28');
  const timeEl = a.$('#f-time');
  Object.defineProperty(timeEl, 'value', { get: () => '25:99', configurable: true });
  a.clickA('tsave');
  assert.equal(a.$('#f-time').getAttribute('aria-invalid'), 'true');
  assert.equal(a.$('#f-date').getAttribute('aria-invalid'), null);
  a.clickA('close');

  // arrastar: resetSwipe() limpa translateX em edge/input/#nv, exclui #nv e .fab, ease-back em cancel
  a.tab('hoje');
  const touch = (type, target, x, y) => {
    const ev = new a.w.Event(type, { bubbles: true, cancelable: true });
    const pt = { clientX: x, clientY: y };
    ev.touches = type === 'touchend' ? [] : [pt];
    ev.changedTouches = [pt];
    target.dispatchEvent(ev);
  };
  const page = () => a.$('#app .page');
  const active = () => a.$('#nv [aria-current="page"]').dataset.v;

  // Stuck transform limpo por touchstart na borda
  touch('touchstart', page(), 300, 200);
  touch('touchmove', page(), 200, 200);
  assert.match(page().style.transform, /translateX\(-/);
  touch('touchstart', page(), 0, 200);
  assert.equal(page().style.transform, '');

  // Stuck transform limpo por touchstart em <input>
  const tmpInput = a.w.document.createElement('input');
  page().appendChild(tmpInput);
  touch('touchstart', page(), 300, 200);
  touch('touchmove', page(), 200, 200);
  assert.match(page().style.transform, /translateX\(-/);
  touch('touchstart', tmpInput, 200, 200);
  assert.equal(page().style.transform, '');
  tmpInput.remove();

  // Stuck transform limpo por touchstart em #nv
  touch('touchstart', page(), 300, 200);
  touch('touchmove', page(), 200, 200);
  assert.match(page().style.transform, /translateX\(-/);
  touch('touchstart', a.$('#nv button'), 200, 200);
  assert.equal(page().style.transform, '');

  // Arrastar sobre #nv ou .fab não inicia swipe nem troca de aba
  touch('touchstart', a.$('#nv button'), 300, 200);
  touch('touchmove', a.$('#nv button'), 100, 200);
  touch('touchend', a.$('#nv button'), 100, 200);
  assert.equal(active(), 'hoje');
  assert.equal(page().style.transform, '');

  const fab = a.$('.fab');
  touch('touchstart', fab, 300, 200);
  touch('touchmove', fab, 100, 200);
  touch('touchend', fab, 100, 200);
  assert.equal(active(), 'hoje');
  assert.equal(page().style.transform, '');

  // Arrastar curto aplica ease-back transition e limpa transform
  touch('touchstart', page(), 300, 200);
  touch('touchmove', page(), 250, 200);
  assert.match(page().style.transform, /translateX\(-/);
  touch('touchend', page(), 250, 200);
  assert.equal(page().style.transform, '');
  assert.match(page().style.transition, /transform/);
  page().dispatchEvent(new a.w.Event('transitionend'));
  assert.equal(page().style.transition, '');
  assert.deepEqual(a.errors, []);
});
