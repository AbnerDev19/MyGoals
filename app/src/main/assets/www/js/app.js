/* MyGoals — aplicação: estado, renderização, eventos e integração com o Android.
 * A lógica de negócio está nos outros módulos; aqui só orquestramos a interface. */
(function (g) {
  'use strict';
  const MG = (g.MG = g.MG || {});
  MG.VERSION = '3.0.1';
  const D = MG.dates, H = MG.habits, ST = MG.storage, A = MG.actions, B = MG.backup, G = MG.gamification, V = MG.views, SH = MG.sheets;
  const { esc } = MG.util;
  const I = MG.icons.icon;
  const $ = (id) => document.getElementById(id);

  const adapter = ST.browserAdapter();
  const loaded = ST.load(adapter);
  let S = loaded.state, hold = loaded.status === 'stale';
  const ui = { tab: 'hoje', sel: D.todayKey(), asel: D.todayKey(), awk: D.weekStartKey(D.todayKey()), aview: g.innerWidth < 600 ? 'dia' : 'semana', jtab: 'miss', achf: 'all', histN: 30, rg: '12m', q: '', tg: '', ov: null, day: D.todayKey(), banners: [], doneOpen: false };
  let lastFocus = null, toastTimer = null, nameTimer = null, pendingName = null, saveFailed = false;

  const ctx = () => ({ s: S, ui, today: D.todayKey(), now: D.now(), doneOpen: ui.doneOpen });
  const TABS = [['hoje', 'Hoje', 'today'], ['prog', 'Jornada', 'journey'], ['agenda', 'Agenda', 'agenda'], ['dia', 'Diário', 'diary']];

  /* ---------- tema e barras do sistema ---------- */
  function applyTheme() {
    const t = S.prefs.theme, root = document.documentElement;
    if (t === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
    const dark = t === 'dark' || (t === 'auto' && g.matchMedia && g.matchMedia('(prefers-color-scheme: dark)').matches);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#111317' : '#f5f5f7');
    try { if (g.AndroidBridge && g.AndroidBridge.setSystemBars) g.AndroidBridge.setSystemBars(dark); } catch (e) { /* fora do app Android */ }
  }

  /* ---------- avisos ---------- */
  function toast(msg, ms) {
    if (!msg) return;
    const t = $('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms || 2600);
  }
  function banner(id, kind, text, dismissible) {
    ui.banners = ui.banners.filter((b) => b.id !== id);
    if (text) ui.banners.push({ id, kind, text, dismissible: dismissible !== false });
  }
  const bannersHtml = () => ui.banners.map((b) => '<div class="banner' + (b.kind === 'info' ? ' info' : '') + '" role="' + (b.kind === 'info' ? 'status' : 'alert') + '">' + I(b.kind === 'info' ? 'info' : 'alert') + '<div class="grow">' + esc(b.text) + (b.id === 'save' ? '<br><button class="btn sm" data-a="retrysave">Tentar salvar de novo</button> <button class="btn sm" data-a="export">Exportar backup</button>' : b.id === 'stale' ? '<br><button class="btn sm" data-a="usestale">Usar dados antigos</button>' : '') + '</div>' + (b.dismissible ? '<button class="icon-btn" style="width:44px;height:44px" data-a="dismiss" data-id="' + b.id + '" aria-label="Fechar aviso">' + I('x') + '</button>' : '') + '</div>').join('');

  /* ---------- persistência ---------- */
  function persist() {
    if (hold) return false;
    const r = ST.save(adapter, S);
    if (!r.ok) { saveFailed = true; banner('save', 'error', 'Não foi possível salvar suas alterações. ' + (ST.ERROR_TEXT[r.error] || ''), false); }
    else if (saveFailed) { saveFailed = false; banner('save', 'error', null); }
    return r.ok;
  }

  /* ---------- renderização ---------- */
  function render(opts) {
    const keepOverlay = !!(opts && opts.keepOverlay);
    const c = ctx();
    const page = { hoje: V.hoje, prog: V.prog, agenda: V.agenda, dia: V.dia, aju: V.aju }[ui.tab](c);
    const focus = captureFocus();
    $('app').innerHTML = '<div class="page">' + bannersHtml() + page + '</div>';
    $('nv').innerHTML = '<div class="bar-in" role="group" aria-label="Navegação principal">' + TABS.map((t) => '<button data-a="tab" data-v="' + t[0] + '"' + (ui.tab === t[0] ? ' aria-current="page"' : '') + '>' + I(t[2]) + '<span>' + t[1] + '</span></button>').join('') + '</div>';
    const fab = ui.tab === 'hoje' || ui.tab === 'agenda' ? '<button class="fab" data-a="menu" aria-label="Adicionar hábito, tarefa ou nota">' + I('plus') + '<span>Novo</span></button>' : ui.tab === 'dia' ? '<button class="fab" data-a="nnew" aria-label="Nova nota">' + I('plus') + '<span>Nota</span></button>' : '';
    $('fabbox').innerHTML = fab;
    if (!keepOverlay) renderOverlay(c);
    restoreFocus(focus);
    scrollHeatToEnd();
  }
  /** O mapa abre mostrando o período mais recente (como no GitHub). */
  function scrollHeatToEnd() { document.querySelectorAll('.gh-scroll').forEach((el) => { el.scrollLeft = el.scrollWidth; }); }
  function renderOverlay(c) {
    const box = $('overlay'), open = !!ui.ov;
    const had = box.innerHTML !== '';
    box.innerHTML = open ? SH.render(c) : '';
    document.documentElement.classList.toggle('ov-open', open);
    document.body.classList.toggle('ov-open', open);
    ['app', 'nv', 'fabbox'].forEach((id) => { const el = $(id); if (open) { el.setAttribute('inert', ''); el.setAttribute('aria-hidden', 'true'); } else { el.removeAttribute('inert'); el.removeAttribute('aria-hidden'); } });
    if (open && !had) {
      const first = box.querySelector('#cf-cancel, input:not([type=hidden]):not([disabled]), textarea, button.btn.primary, button');
      if (first) setTimeout(() => first.focus({ preventScroll: true }), 30);
    }
    if (!open && had && lastFocus && document.contains(lastFocus)) { try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* elemento removido */ } }
  }
  const captureFocus = () => { const el = document.activeElement; return el && el.dataset && el.dataset.a && $('app').contains(el) ? { a: el.dataset.a, id: el.dataset.id, d: el.dataset.d, v: el.dataset.v } : null; };
  function restoreFocus(f) {
    if (!f) return;
    const sel = '[data-a="' + f.a + '"]' + (f.id ? '[data-id="' + CSS.escape(f.id) + '"]' : '') + (f.d ? '[data-d="' + f.d + '"]' : '') + (f.v != null ? '[data-v="' + CSS.escape(f.v) + '"]' : '');
    const el = $('app').querySelector(sel) || $('nv').querySelector(sel);
    if (el && !el.disabled) el.focus({ preventScroll: true });
  }
  function openOv(ov) { lastFocus = lastFocus && ui.ov ? lastFocus : document.activeElement; ui.ov = ov; render(); }
  /** Fecha a camada atual; se for uma confirmação aberta sobre outra camada, volta para ela (sem perder o que foi digitado). */
  function closeOv() { ui.ov = ui.ov && ui.ov.k === 'confirm' && ui.ov.back ? ui.ov.back : null; render(); }

  /* ---------- mutações ---------- */
  function mutate(fn, after) {
    const r = fn();
    if (r && r.ok === false) { if (r.error) toast(r.error, 4000); return r; }
    persist();
    toast(A.describe(r));
    if (r && r.achievements && r.achievements.length) setTimeout(() => toast('Conquista desbloqueada: ' + r.achievements.map((a) => a.title).join(', '), 3200), 1400);
    if (after) after(r);
    render();
    return r;
  }
  function flushName() {
    if (!nameTimer && pendingName === null) return false;
    clearTimeout(nameTimer);
    nameTimer = null;
    const nextName = pendingName !== null ? pendingName : ($('nm') ? $('nm').value : null);
    pendingName = null;
    if (nextName !== null) { A.setName(S, nextName); return true; }
    return false;
  }
  function replaceState(next) {
    clearTimeout(nameTimer);
    nameTimer = null;
    pendingName = null;
    hold = false;
    banner('stale', 'error', null);
    S = next; applyTheme(); ui.ov = null; ui.q = ''; ui.tg = '';
  }

  function openConfirm(o) { openOv(Object.assign({ k: 'confirm', danger: true, label: 'Confirmar', back: ui.ov && ui.ov.k !== 'confirm' ? ui.ov : null }, o)); }
  const CONFIRM = {
    delHabit(id) { mutate(() => A.archiveHabit(S, id), (r) => { ui.ov = null; lastFocus = null; const d = A.describe(r); toast(d ? 'Hábito arquivado · ' + d : 'Hábito arquivado'); }); },
    delTask(id) { mutate(() => A.deleteTask(S, id), (r) => { ui.ov = null; const d = A.describe(r); toast(d ? 'Tarefa excluída · ' + d : 'Tarefa excluída'); }); },
    delNote(id) { mutate(() => A.deleteNote(S, id), (r) => { ui.ov = null; const d = A.describe(r); toast(d ? 'Nota excluída · ' + d : 'Nota excluída'); }); },
    clear() {
      const snap = ST.snapshot(adapter, S);
      if (!snap.ok) { toast('Não foi possível guardar a cópia de segurança. Exporte um backup antes.', 5000); return; }
      const n = MG.schema.emptyState(); n.p = S.p; n.prefs = S.prefs;
      replaceState(n); persist(); render(); toast('Dados apagados. Você pode restaurar a cópia anterior em Ajustes.', 4500);
    },
    sample() {
      const snap = ST.snapshot(adapter, S);
      if (!snap.ok) { toast('Não foi possível guardar a cópia de segurança. Exporte um backup antes.', 5000); return; }
      const n = A.sampleState(D.todayKey()); n.p = S.p.name || S.p.photo ? S.p : n.p; n.prefs = S.prefs;
      G.syncAchievements(n, D.todayKey());
      replaceState(n); persist(); render(); toast('Dados de exemplo carregados. Sua cópia anterior foi guardada.', 4500);
    },
    restore() {
      const old = ST.readSnapshot(adapter);
      if (!old) { toast('Não há cópia anterior.', 3000); return; }
      ST.snapshot(adapter, S); // permite desfazer a restauração
      replaceState(old); persist(); render(); toast('Cópia anterior restaurada.');
    }
  };

  /* ---------- backup ---------- */
  function exportFile() {
    if (flushName()) persist();
    const json = B.toJson(S), name = B.fileName();
    try {
      if (g.AndroidBridge && g.AndroidBridge.saveFile) { g.AndroidBridge.saveFile(name, json); return; }
    } catch (e) { /* tenta o método do navegador */ }
    try {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' })), a = document.createElement('a');
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast('Backup exportado.');
    } catch (e) { toast('Não foi possível exportar. Use "Copiar backup".', 4000); }
  }
  function copyBackup() {
    if (flushName()) persist();
    const json = B.toJson(S);
    const fallback = () => { const ta = document.createElement('textarea'); ta.value = json; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; } ta.remove(); toast(ok ? 'Backup copiado.' : 'Não foi possível copiar. Use "Exportar para arquivo".', ok ? 2600 : 4500); };
    if (g.navigator.clipboard && g.navigator.clipboard.writeText) g.navigator.clipboard.writeText(json).then(() => toast('Backup copiado.'), fallback); else fallback();
  }
  function analyzeImport(text) {
    ui.ov.text = text; ui.ov.analysis = B.analyze(text); ui.ov.error = ''; render();
  }
  function readTextFile(file) {
    if (!file) return;
    if (file.size > B.MAX_BYTES) { ui.ov.analysis = { ok: false, errors: ['O arquivo é grande demais (limite de 12 MB).'], warnings: [] }; render(); return; }
    const fr = new FileReader();
    fr.onload = () => analyzeImport(String(fr.result || ''));
    fr.onerror = () => { ui.ov.analysis = { ok: false, errors: ['Não foi possível ler o arquivo.'], warnings: [] }; render(); };
    fr.readAsText(file);
  }

  /* ---------- foto de perfil ---------- */
  function handlePhoto(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast('Escolha um arquivo de imagem.', 3500); return; }
    if (file.size > 15 * 1024 * 1024) { toast('A imagem é grande demais (máximo 15 MB).', 3500); return; }
    const fr = new FileReader();
    fr.onerror = () => toast('Não foi possível ler a imagem.', 3500);
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => toast('Essa imagem não pôde ser aberta. Tente outra.', 4000);
      img.onload = () => {
        try {
          const size = 192, cv = document.createElement('canvas'); cv.width = cv.height = size;
          const sc = Math.max(size / img.width, size / img.height), w = img.width * sc, h = img.height * sc;
          cv.getContext('2d').drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
          let url = '';
          for (const q of [0.82, 0.65, 0.5]) { url = cv.toDataURL('image/jpeg', q); if (url.length <= MG.schema.LIMITS.photo) break; }
          if (!MG.schema.PHOTO_RE.test(url) || url.length > MG.schema.LIMITS.photo) { toast('Não foi possível usar essa imagem.', 4000); return; }
          S.p.photo = url; if (persist()) toast('Foto atualizada.'); render();
        } catch (e) { toast('Não foi possível processar a imagem.', 4000); }
      };
      img.src = String(fr.result);
    };
    fr.readAsDataURL(file);
  }

  /* ---------- formulários ---------- */
  const val = (id) => { const el = $(id); return el ? el.value : ''; };
  function showFormError(msg) {
    if (ui.ov) ui.ov.error = msg;
    const el = $('f-err');
    if (el) { el.hidden = false; el.innerHTML = I('alert') + esc(msg); const f = el.closest('.sheet') && el.closest('.sheet').querySelector('[aria-invalid="true"]'); if (f) f.focus(); }
  }
  function syncNote() {
    if (!ui.ov || ui.ov.k !== 'note') return;
    const n = ui.ov.note;
    if ($('nt')) n.t = $('nt').value;
    if ($('nb')) n.b = $('nb').value;
    if ($('ntg')) n.tags = $('ntg').value.split(',').map((x) => x.trim()).filter(Boolean);
  }
  function saveNoteAndClose() {
    syncNote();
    const r = A.saveNote(S, ui.ov.note);
    if (r.empty) {
      // Nota nova apagada por completo: remove o rascunho salvo automaticamente.
      if (ui.ov.isNew && A.deleteNote(S, ui.ov.note.id).ok) persist();
      ui.ov = null; render(); return;
    }
    persist(); toast(A.describe(r)); ui.ov = null; render();
  }

  /* ---------- navegação ---------- */
  function switchTab(tabId, dir) {
    const at = (v) => TABS.findIndex((t) => t[0] === v);
    if (ui.tab === tabId) {
      if (ui.ov) { ui.ov = null; render(); }
      return;
    }
    const from = at(ui.tab), to = at(tabId);
    ui.tab = tabId; ui.ov = null; render(); g.scrollTo(0, 0);
    const p = $('app').firstChild;
    if (p) {
      const cls = dir === 'in-left' || dir === 'in-right' ? dir : (to < 0 ? 'in-right' : from < 0 ? 'in-left' : to > from ? 'in-right' : 'in-left');
      p.classList.add(cls);
    }
  }
  function clearInvalid(ids) { ids.forEach((id) => { const el = $(id); if (el) el.removeAttribute('aria-invalid'); }); }

  /* ---------- ações (delegação de eventos) ---------- */
  const ACTIONS = {
    usestale() { hold = false; banner('stale', 'error', null); persist(); render(); },
    unarchive(el) {
      mutate(() => A.unarchiveHabit(S, el.dataset.id), (r) => {
        const d = A.describe(r);
        toast(d ? 'Hábito restaurado · ' + d : 'Hábito restaurado');
      });
    },
    tmove(el) { mutate(() => A.updateTask(S, el.dataset.id, { date: D.todayKey() })); },
    tab(el) { switchTab(el.dataset.v); },
    sel(el) { ui.sel = el.dataset.d; render(); },
    selwk(el) { ui.sel = D.addKey(ui.sel, +el.dataset.v); render(); },
    seltoday() { ui.sel = D.todayKey(); render(); },
    htog(el) { mutate(() => A.toggleHabit(S, el.dataset.id, el.dataset.d)); },
    hinc(el) { mutate(() => A.adjustHabit(S, el.dataset.id, el.dataset.d, 1)); },
    hdec(el) { mutate(() => A.adjustHabit(S, el.dataset.id, el.dataset.d, -1)); },
    ttog(el) { mutate(() => A.toggleTask(S, el.dataset.id)); },
    hdet(el) { openOv({ k: 'det', id: el.dataset.id }); },
    menu() { openOv({ k: 'menu' }); },
    hnew() { openOv({ k: 'habit', id: null, draft: { name: '', emoji: '', color: MG.schema.COLORS[0], type: 'check', target: 1, unit: '' } }); },
    hedit(el) { const gl = S.goals.find((x) => x.id === el.dataset.id); if (gl) { ui.ov = null; openOv({ k: 'habit', id: gl.id, draft: { name: gl.name, emoji: gl.emoji, color: gl.color, type: gl.type, target: gl.type === 'check' ? 1 : H.targetAt(gl, D.todayKey()), unit: gl.unit, start: gl.start, end: gl.end || '' } }); } },
    col(el) { ui.ov.draft.color = el.dataset.v; el.parentNode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === el))); },
    hsave() {
      const ov = ui.ov, d = { name: val('f-name'), emoji: val('f-emoji'), color: ov.draft.color, type: $('f-type').value, target: val('f-target'), unit: val('f-unit'), start: val('f-start'), end: val('f-end') };
      ov.draft = d;
      clearInvalid(['f-name', 'f-type', 'f-target', 'f-start', 'f-end']);
      const r = ov.id ? A.updateHabit(S, ov.id, d) : A.createHabit(S, d);
      if (r.ok === false) {
        const fid = r.field || (/meta/i.test(r.error) ? 'f-target' : /fim|data/i.test(r.error) ? 'f-end' : /tipo/i.test(r.error) ? 'f-type' : 'f-name');
        if ($(fid)) $(fid).setAttribute('aria-invalid', 'true');
        showFormError(r.error); return;
      }
      persist();
      const desc = A.describe(r);
      toast([ov.id ? 'Hábito atualizado.' : 'Hábito criado.', desc].filter(Boolean).join(' '));
      ui.ov = null; render();
    },
    hdelask(el) { syncOverlayDraft(); const gl = S.goals.find((x) => x.id === el.dataset.id); openConfirm({ title: 'Arquivar "' + (gl ? gl.name : 'hábito') + '"?', body: 'Ele sai das listas, mas os registros e a sequência continuam. Dá para restaurar em Ajustes.', label: 'Arquivar hábito', what: 'delHabit', arg: el.dataset.id }); },
    tnew() { openOv({ k: 'task', id: null, draft: { t: '', date: ui.tab === 'agenda' ? ui.asel : ui.sel, time: '', prio: false } }); },
    tedit(el) { const t = S.tasks.find((x) => x.id === el.dataset.id); if (t) openOv({ k: 'task', id: t.id, draft: { t: t.t, date: t.date, time: t.time, prio: t.prio === 1 } }); },
    tsave() {
      const ov = ui.ov, d = { t: val('f-title'), date: val('f-date'), time: val('f-time'), prio: $('f-prio').checked ? 1 : 0 };
      ov.draft = { t: d.t, date: d.date, time: d.time, prio: d.prio === 1 };
      clearInvalid(['f-title', 'f-date', 'f-time']);
      const r = ov.id ? A.updateTask(S, ov.id, d) : A.createTask(S, d);
      if (r.ok === false) {
        const fid = r.field || (/data/i.test(r.error) ? 'f-date' : /horário|hora/i.test(r.error) ? 'f-time' : 'f-title');
        if ($(fid)) $(fid).setAttribute('aria-invalid', 'true');
        showFormError(r.error); return;
      }
      persist(); toast(ov.id ? 'Tarefa atualizada.' : 'Tarefa criada.'); ui.ov = null; render();
    },
    tdelask(el) { syncOverlayDraft(); const t = S.tasks.find((x) => x.id === el.dataset.id); openConfirm({ title: 'Excluir tarefa?', body: t && t.done ? 'A tarefa está concluída: o XP dela será estornado (o estorno fica no histórico).' : 'Esta ação não pode ser desfeita.', label: 'Excluir tarefa', what: 'delTask', arg: el.dataset.id }); },
    nnew() { openOv({ k: 'note', note: A.newNote(), isNew: true }); },
    nopen(el) { const n = S.notes.find((x) => x.id === el.dataset.id); if (n) openOv({ k: 'note', note: JSON.parse(JSON.stringify(n)) }); },
    nsave() { saveNoteAndClose(); },
    npin(el) {
      syncNote();
      const pinned = !ui.ov.note.pin;
      ui.ov.note.pin = pinned;
      el.setAttribute('aria-pressed', String(pinned));
      el.setAttribute('aria-label', pinned ? 'Desafixar nota' : 'Fixar nota');
      let sr = el.querySelector('.sr');
      if (pinned && !sr) { sr = document.createElement('span'); sr.className = 'sr'; sr.textContent = 'Fixada'; el.appendChild(sr); }
      else if (!pinned && sr) sr.remove();
    },
    ncol(el) {
      syncNote();
      const c = +el.dataset.v;
      ui.ov.note.c = c;
      el.parentNode.querySelectorAll('[data-a="ncol"]').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
      const ed = el.closest('.editor');
      const col = c ? V.NOTE_COLORS[c] : '';
      if (ed) {
        ed.classList.toggle('tinted', !!col);
        if (col) ed.style.setProperty('--nc', col);
        else ed.style.removeProperty('--nc');
      }
    },
    ndelask() { syncNote(); const id = ui.ov.note.id, exists = S.notes.some((n) => n.id === id); if (!exists) { ui.ov = null; render(); return; } openConfirm({ title: 'Excluir nota?', body: 'A nota será apagada. O XP da criação dela será estornado.', label: 'Excluir nota', what: 'delNote', arg: id }); },
    tagf(el) { ui.tg = el.dataset.v; render(); },
    claim(el) { mutate(() => A.claimMission(S, el.dataset.id)); },
    jtab(el) { ui.jtab = el.dataset.v; render(); },
    achf(el) { ui.achf = el.dataset.v; render(); },
    histmore() { ui.histN += 40; render(); },
    rg(el) { ui.rg = el.dataset.v; render(); },
    aview(el) { ui.aview = el.dataset.v; render(); },
    awk(el) { ui.awk = D.addKey(ui.awk, +el.dataset.v); ui.asel = D.weekKeys(ui.awk)[0]; render(); },
    atoday() { ui.awk = D.weekStartKey(D.todayKey()); ui.asel = D.todayKey(); render(); },
    aday(el) { ui.asel = el.dataset.d; render(); },
    theme(el) { A.setTheme(S, el.dataset.v); persist(); applyTheme(); render(); },
    photo() { $('pf').click(); },
    photorm() { S.p.photo = ''; persist(); render(); toast('Foto removida.'); },
    export() { exportFile(); },
    copy() { copyBackup(); },
    importopen() { openOv({ k: 'import', text: '', analysis: null, error: '' }); },
    pickfile() { $('bf').click(); },
    impanalyze() { analyzeImport(val('imp-text')); },
    impapply() {
      const a = ui.ov.analysis;
      const r = B.apply(adapter, S, a);
      if (!r.ok) { showFormError(r.error); return; }
      replaceState(r.state); G.syncAchievements(S, D.todayKey()); persist(); render(); toast('Backup importado. Seus dados anteriores foram guardados em Ajustes › Restaurar cópia anterior.', 5000);
    },
    clear() { openConfirm({ title: 'Começar do zero?', body: 'Hábitos, tarefas, notas, XP e histórico serão apagados. Seu nome, foto e tema são mantidos. Uma cópia automática permite restaurar.', label: 'Apagar tudo', what: 'clear' }); },
    sample() { openConfirm({ title: 'Carregar dados de exemplo?', body: 'Seus dados atuais serão substituídos por dados fictícios para teste. Uma cópia automática permite restaurar.', label: 'Substituir por exemplo', what: 'sample' }); },
    restoresnap() { openConfirm({ title: 'Restaurar cópia anterior?', body: 'Os dados atuais serão trocados pela última cópia automática. Os atuais ficam guardados para desfazer.', label: 'Restaurar', what: 'restore', danger: false }); },
    yes() { const o = ui.ov; if (o && CONFIRM[o.what]) { const f = CONFIRM[o.what]; f(o.arg); if (ui.ov && ui.ov.k === 'confirm') closeOv(); } },
    close() { closeOv(); },
    scrim(el, ev) { if (ev.target === el) { if (ui.ov && ui.ov.k === 'note') saveNoteAndClose(); else closeOv(); } },
    dismiss(el) { ui.banners = ui.banners.filter((b) => b.id !== el.dataset.id); render(); },
    retrysave() { if (persist()) { toast('Salvo.'); render(); } else render(); }
  };

  let suppressClickUntil = 0;
  function toggleHeatCell(cell) {
    const gh = cell.closest('.gh');
    if (!gh) return;
    const tip = gh.querySelector('.gh-tip');
    const wasSelected = cell.classList.contains('sel');
    gh.querySelectorAll('.gh-cells i.sel').forEach((el) => el.classList.remove('sel'));
    if (wasSelected) {
      if (tip) tip.textContent = tip.dataset.default;
    } else {
      cell.classList.add('sel');
      if (tip) tip.textContent = cell.dataset.tip;
    }
  }
  function syncOverlayDraft() {
    if (!ui.ov) return;
    if (ui.ov.k === 'note') { syncNote(); return; }
    if (ui.ov.k === 'import') { if ($('imp-text')) ui.ov.text = $('imp-text').value; return; }
    if (ui.ov.k === 'habit' && ui.ov.draft) {
      const d = ui.ov.draft;
      if ($('f-name')) d.name = val('f-name');
      if ($('f-emoji')) d.emoji = val('f-emoji');
      if ($('f-type')) d.type = $('f-type').value;
      if ($('f-target')) d.target = val('f-target');
      if ($('f-unit')) d.unit = val('f-unit');
      if ($('f-start')) d.start = val('f-start');
      if ($('f-end')) d.end = val('f-end');
      return;
    }
    if (ui.ov.k === 'task' && ui.ov.draft) {
      const d = ui.ov.draft;
      if ($('f-title')) d.t = val('f-title');
      if ($('f-date')) d.date = val('f-date');
      if ($('f-time')) d.time = val('f-time');
      if ($('f-prio')) d.prio = $('f-prio').checked;
    }
  }

  document.addEventListener('click', (ev) => {
    if (Date.now() < suppressClickUntil) { ev.preventDefault(); ev.stopPropagation(); }
  }, true);
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-a]');
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    const fn = ACTIONS[el.dataset.a];
    if (!fn) return;
    if (ui.ov && ui.ov.k === 'note' && !['npin', 'ncol', 'nsave', 'ndelask', 'scrim'].includes(el.dataset.a)) syncNote();
    fn(el, ev);
  });
  document.addEventListener('click', (ev) => {
    const cell = ev.target.closest && ev.target.closest('.gh-cells i[data-tip]');
    if (!cell) return;
    toggleHeatCell(cell);
  });
  document.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.id === 'q') { ui.q = t.value; const nl = $('nl'); if (nl) nl.innerHTML = V.noteList(ctx()); }
    else if (t.id === 'nm') { pendingName = t.value; clearTimeout(nameTimer); nameTimer = setTimeout(() => { flushName(); persist(); }, 400); }
  });
  document.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.id === 'f-type' && $('qty')) { $('qty').hidden = t.value === 'check'; ui.ov.draft.type = t.value; }
  });
  document.addEventListener('toggle', (ev) => {
    const t = ev.target;
    if (t && t.matches && t.matches('details[data-fold="done"]')) ui.doneOpen = t.open;
  }, true);
  document.addEventListener('focusin', (ev) => { const t = ev.target; if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'auto' }), 250); });
  document.addEventListener('keydown', (ev) => {
    const cell = ev.target && ev.target.matches && ev.target.matches('.gh-cells i[data-tip]') ? ev.target : null;
    if (cell && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); toggleHeatCell(cell); return; }
    if (ev.key === 'Escape' && ui.ov) { ev.preventDefault(); MGApp.handleBack(); return; }
    if (ev.key === 'Tab' && ui.ov) {
      const f = [...$('overlay').querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]')].filter((e) => e.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); } else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    }
  });
  $('pf').addEventListener('change', (ev) => { handlePhoto(ev.target.files[0]); ev.target.value = ''; });
  $('bf').addEventListener('change', (ev) => { readTextFile(ev.target.files[0]); ev.target.value = ''; });
  if (g.matchMedia) { const mq = g.matchMedia('(prefers-color-scheme: dark)'); (mq.addEventListener ? mq.addEventListener.bind(mq, 'change') : mq.addListener.bind(mq))(() => applyTheme()); }

  /* ---------- virada de dia e ciclo de vida ---------- */
  function checkDay() {
    const t = D.todayKey();
    if (t === ui.day) return;
    const wasToday = ui.sel === ui.day, aWas = ui.asel === ui.day;
    ui.day = t;
    if (wasToday) ui.sel = t;
    if (aWas) { ui.asel = t; ui.awk = D.weekStartKey(t); }
    syncOverlayDraft();
    const keepOverlay = !!(ui.ov && ['habit', 'task', 'import', 'note'].includes(ui.ov.k));
    const fresh = G.syncAchievements(S, t);
    persist(); render({ keepOverlay });
    if (fresh.length) toast('Conquista desbloqueada: ' + fresh.map((a) => a.title).join(', '), 3200);
  }
  const MGApp = {
    /** Chamado pelo botão Voltar do Android. Devolve 'exit' apenas quando o app pode fechar. */
    handleBack() {
      if (ui.ov) { if (ui.ov.k === 'note') saveNoteAndClose(); else closeOv(); return 'modal'; }
      if (ui.tab !== 'hoje') { switchTab('hoje', 'in-left'); return 'tab'; }
      return 'exit';
    },
    flush() { flushName(); if (ui.ov && ui.ov.k === 'note') { syncNote(); A.saveNote(S, ui.ov.note); } persist(); },
    onResume() { checkDay(); },
    onNativeSave(ok) { toast(ok ? 'Backup salvo no arquivo escolhido.' : 'O backup não foi salvo.', ok ? 3000 : 4500); }
  };
  g.MGApp = MGApp;
  document.addEventListener('visibilitychange', () => { if (document.hidden) MGApp.flush(); else checkDay(); });
  g.addEventListener('pagehide', () => MGApp.flush());
  setInterval(checkDay, 30000);

  /* ---------- arrastar para o lado troca de página ---------- */
  let swipe = null, swipeResetTimer = null, swipeTransitionEnd = null, swipeTransitionPage = null;
  const detachSwipeTransition = () => {
    if (swipeTransitionPage && swipeTransitionEnd) {
      swipeTransitionPage.removeEventListener('transitionend', swipeTransitionEnd);
    }
    swipeTransitionPage = null;
    swipeTransitionEnd = null;
  };
  const resetSwipe = (animate) => {
    const page = swipe && swipe.page ? swipe.page : ($('app') && $('app').firstChild);
    clearTimeout(swipeResetTimer);
    swipeResetTimer = null;
    detachSwipeTransition();
    if (page && page.style) {
      if (animate && page.style.transform && page.style.transform !== 'translateX(0px)') {
        page.style.transition = 'transform .18s ease-out';
        page.style.transform = '';
        const clear = (ev) => {
          if (ev && ev.target !== page) return;
          page.style.transition = '';
          detachSwipeTransition();
          clearTimeout(swipeResetTimer);
          swipeResetTimer = null;
        };
        swipeTransitionPage = page;
        swipeTransitionEnd = clear;
        page.addEventListener('transitionend', clear);
        swipeResetTimer = setTimeout(clear, 220);
      } else {
        page.style.transition = '';
        page.style.transform = '';
      }
    }
    swipe = null;
  };
  const rolaDeLado = (el) => { for (; el && el !== document.body; el = el.parentElement) { if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true; } return false; };
  document.addEventListener('touchstart', (ev) => {
    if (ui.ov || !ev.touches || ev.touches.length !== 1) { resetSwipe(); return; }
    const raw = ev.target;
    const el = raw && raw.nodeType === 1 ? raw : raw && raw.parentElement;
    if (!el || el.closest('input,textarea,select,#nv,.fab,[data-no-swipe]') || rolaDeLado(el)) { resetSwipe(); return; }
    const x = ev.touches[0].clientX, y = ev.touches[0].clientY;
    // Ignora a borda lateral reservada para o gesto "Voltar" do Android.
    if (x < 24 || x > g.innerWidth - 24) { resetSwipe(); return; }
    resetSwipe();
    swipe = { x, y, t: Date.now(), locked: null, page: $('app') && $('app').firstChild };
  }, { passive: true });
  document.addEventListener('touchmove', (ev) => {
    if (!swipe) return;
    if (ui.ov || !ev.touches || ev.touches.length !== 1) { resetSwipe(true); return; }
    const dx = ev.touches[0].clientX - swipe.x, dy = ev.touches[0].clientY - swipe.y;
    if (!swipe.locked) {
      if (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx)) { resetSwipe(true); return; }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) swipe.locked = 'x';
    }
    if (swipe.locked === 'x' && swipe.page && swipe.page.style) {
      const i = TABS.findIndex((t) => t[0] === ui.tab);
      const canGo = i >= 0 && !!TABS[i + (dx < 0 ? 1 : -1)];
      const offset = canGo ? Math.max(-72, Math.min(72, dx * 0.35)) : Math.max(-18, Math.min(18, dx * 0.12));
      swipe.page.style.transition = 'none';
      swipe.page.style.transform = 'translateX(' + offset.toFixed(1) + 'px)';
    }
  }, { passive: true });
  document.addEventListener('touchcancel', () => resetSwipe(true), { passive: true });
  document.addEventListener('touchend', (ev) => {
    if (!swipe) return;
    const s0 = swipe;
    if (ui.ov || !ev.changedTouches || !ev.changedTouches.length) { resetSwipe(); return; }
    const dx = ev.changedTouches[0].clientX - s0.x, dy = ev.changedTouches[0].clientY - s0.y, dt = Date.now() - s0.t;
    const i = TABS.findIndex((t) => t[0] === ui.tab), next = TABS[i + (dx < 0 ? 1 : -1)];
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8 || dt > 600 || i < 0 || !next) { resetSwipe(true); return; }
    resetSwipe();
    suppressClickUntil = Date.now() + 120;
    switchTab(next[0], dx < 0 ? 'in-right' : 'in-left');
  }, { passive: true });

  /* ---------- inicialização ---------- */
  applyTheme();
  const today = D.todayKey();
  if (loaded.status === 'migrated') banner('mig', 'info', 'Seus dados foram atualizados para a versão 3 do MyGoals. Uma cópia dos dados antigos continua guardada no aparelho.');
  if (loaded.status === 'stale') banner('stale', 'error', loaded.message, false);
  if (loaded.status === 'recovered') banner('rec', 'error', loaded.message);
  if (loaded.status === 'unavailable') banner('unav', 'error', loaded.message, false);
  if (loaded.warnings && loaded.warnings.length) banner('warn', 'info', loaded.warnings.join(' '));
  const fresh = G.syncAchievements(S, today);
  if (loaded.status !== 'unavailable') persist();
  render();
  if (fresh.length && loaded.status !== 'fresh') toast(fresh.length === 1 ? 'Conquista desbloqueada: ' + fresh[0].title : fresh.length + ' conquistas desbloqueadas', 3500);

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
})(window);
