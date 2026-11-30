/* ============================================================
   Jazz Ear Studio : comptes utilisateurs et progression en ligne
   ------------------------------------------------------------
   - Au chargement : GET /api/auth/status. Sans backend (site servi par
     `python -m http.server`) ou si l'authentification est désactivée,
     l'application reste en mode local (progression dans le navigateur).
   - Premier lancement : écran « Créer le compte administrateur » avec le
     code d'installation affiché dans les logs du backend.
   - Connecté : la progression du compte est écrite dans localStorage avant
     le démarrage de l'application, puis chaque save() est renvoyé au serveur.
   - Administrateur : gestion des utilisateurs et suivi de leur progression.
   ============================================================ */
(() => {
  'use strict';
  const KEY = 'oreille-premium-v3';       // clé d'état de index.html
  const OWNER = 'jazzear-owner';          // id du compte propriétaire de l'état local
  const DIRTY = 'jazzear-dirty';          // modifications locales pas encore envoyées
  const BASE = 'jazzear-base';            // updatedAt serveur de la dernière version connue

  const ls = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* stockage plein ou bloqué */ } },
    del: k => { try { localStorage.removeItem(k); } catch (e) { /* idem */ } },
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const $ = (s, r = document) => r.querySelector(s);

  let mode = 'local';   // 'local' | 'server'
  let me = null;
  let status = null;
  let pendingToast = null;

  /* ---------- API ---------- */
  async function api(method, url, body, opts = {}) {
    const headers = {'X-Requested-With': 'JazzEar'};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    // URL relative : l'appli fonctionne aussi sous un préfixe (pods de dev
    // intégrés dans server-control, servis sous /dev/jazzear/).
    const r = await fetch('api' + url, {
      method, headers, credentials: 'same-origin',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      keepalive: !!opts.keepalive, signal: opts.signal,
    });
    let data = null;
    try { data = await r.json(); } catch (e) { /* réponse non JSON */ }
    if (!r.ok) {
      const err = new Error((data && data.message) || `Erreur ${r.status}`);
      err.status = r.status; err.code = data && data.error;
      throw err;
    }
    return data;
  }

  /* ---------- styles (reprennent les variables de index.html) ---------- */
  const css = `
  .acct-gate{position:fixed;inset:0;z-index:80;display:grid;place-items:center;padding:16px;overflow:auto;background:
    radial-gradient(900px 520px at 100% 0%,rgba(91,140,255,.16),transparent 60%),radial-gradient(700px 480px at 0% 100%,rgba(255,122,168,.10),transparent 60%),var(--night)}
  .acct-card{width:100%;max-width:420px;background:var(--panel);border:1px solid var(--line2);border-radius:24px;padding:28px 24px;box-shadow:0 40px 90px rgba(0,0,0,.5)}
  .acct-card .brand{display:flex;align-items:center;gap:12px;margin-bottom:18px}
  .acct-card .brand b{font-family:var(--display);font-size:22px;letter-spacing:.02em;text-transform:uppercase}
  .acct-card h1{font-family:var(--display);font-size:30px;line-height:1.05;margin:0 0 6px;text-transform:uppercase;letter-spacing:.01em}
  .acct-card p.lead{color:var(--mute);margin:0 0 18px;line-height:1.45}
  .acct-f{display:flex;flex-direction:column;gap:12px}
  .acct-f label{display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:600;color:var(--mute)}
  .acct-f input,.acct-f select,.acct-in{font:inherit;color:var(--text);background:var(--night2);border:1px solid var(--line2);border-radius:12px;padding:11px 12px;width:100%}
  .acct-f input:focus,.acct-f select:focus,.acct-in:focus{outline:2px solid var(--brass);outline-offset:1px;border-color:transparent}
  .acct-f .code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:20px;letter-spacing:.18em;text-transform:uppercase;text-align:center}
  .acct-help{font-size:12.5px;color:var(--dim);line-height:1.45;font-weight:400}
  .acct-help code,.acct-tmp code{font-family:ui-monospace,Menlo,Consolas,monospace;background:var(--night2);border:1px solid var(--line);border-radius:6px;padding:1px 5px;color:var(--text);word-break:break-all}
  .acct-err{min-height:20px;color:var(--ko);font-size:13.5px;font-weight:600}
  .acct-link{background:none;border:0;color:var(--brass);cursor:pointer;padding:0;font-weight:600;text-decoration:underline;text-underline-offset:3px}
  .acct-alt{margin-top:14px;font-size:13.5px;color:var(--mute);text-align:center}
  .acct-box{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid var(--line);border-radius:14px;background:color-mix(in srgb,var(--panel) 70%,transparent)}
  .acct-who{display:flex;align-items:center;gap:10px;min-width:0}
  .acct-av{width:32px;height:32px;border-radius:50%;flex:none;display:grid;place-items:center;font-weight:800;color:var(--ink);background:var(--brass)}
  .acct-who div{min-width:0}.acct-who b{display:block;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .acct-who span{font-size:12px;color:var(--mute)}
  .acct-sync{font-size:11.5px;color:var(--dim)}.acct-sync.err{color:var(--ko)}
  .acct-row{display:flex;gap:6px;flex-wrap:wrap}
  .acct-row .tbtn{flex:1}
  .acct-modal .box{max-width:1040px;padding:22px}
  .acct-modal .box.narrow{max-width:460px}
  .acct-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}
  .acct-head h2{font-family:var(--display);font-size:28px;margin:0;text-transform:uppercase}
  .acct-x{border:1px solid var(--line2);background:var(--panel2);border-radius:10px;width:36px;height:36px;cursor:pointer;flex:none}
  .acct-sec{border-top:1px solid var(--line);padding-top:14px;margin-top:14px}
  .acct-sec h3{margin:0 0 10px;font-size:14px;text-transform:uppercase;letter-spacing:.06em;color:var(--mute)}
  .acct-new{display:grid;grid-template-columns:1.3fr 1fr auto auto;gap:8px;align-items:end}
  @media (max-width:720px){.acct-new{grid-template-columns:1fr}}
  .acct-tw{overflow-x:auto;border:1px solid var(--line);border-radius:14px}
  .acct-t{width:100%;border-collapse:collapse;font-size:13.5px;min-width:820px}
  .acct-t th{text-align:left;font-size:11.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--dim);font-weight:700;padding:10px;border-bottom:1px solid var(--line);white-space:nowrap}
  .acct-t td{padding:10px;border-bottom:1px solid var(--line);vertical-align:middle}
  .acct-t tr:last-child td{border-bottom:0}
  .acct-t td.num{font-variant-numeric:tabular-nums;white-space:nowrap}
  .acct-t .sub{display:block;color:var(--mute);font-size:12px}
  .acct-pill{display:inline-block;border-radius:99px;padding:2px 8px;font-size:11.5px;font-weight:700;border:1px solid var(--line2)}
  .acct-pill.admin{background:var(--brass);color:var(--ink);border-color:var(--brass)}
  .acct-pill.off{color:var(--ko);border-color:color-mix(in srgb,var(--ko) 50%,transparent)}
  .acct-pill.tmp{color:var(--orange);border-color:color-mix(in srgb,var(--orange) 50%,transparent)}
  .acct-acts{display:flex;gap:4px;flex-wrap:wrap}
  .acct-mini{border:1px solid var(--line2);background:var(--panel2);border-radius:9px;padding:5px 9px;font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap}
  .acct-mini:hover{border-color:var(--brass)}
  .acct-mini.danger{color:var(--ko)}
  .acct-mini.armed{background:var(--ko);color:#fff;border-color:var(--ko)}
  .acct-tmp{border:1px dashed var(--brass);border-radius:14px;padding:12px;margin-top:10px;font-size:13.5px;line-height:1.5}
  .acct-switch{display:flex;align-items:center;gap:10px;cursor:pointer;font-weight:600}
  .acct-switch input{width:18px;height:18px;accent-color:var(--brass)}
  .acct-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}
  .acct-kpi{background:var(--night2);border:1px solid var(--line);border-radius:14px;padding:12px}
  .acct-kpi b{display:block;font-family:var(--display);font-size:26px;font-variant-numeric:tabular-nums}
  .acct-kpi span{font-size:12px;color:var(--mute)}
  .acct-chart{width:100%;height:150px;display:block}
  .acct-chart .bar{fill:var(--brass)}.acct-chart .bar:hover{fill:#ffc547}
  .acct-chart .axis{stroke:var(--line);stroke-width:1}
  .acct-chart text{fill:var(--dim);font-size:10px}
  .acct-banner{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:70;background:var(--panel2);border:1px solid var(--ko);border-radius:14px;padding:10px 14px;display:flex;gap:12px;align-items:center;box-shadow:0 14px 34px rgba(0,0,0,.45);max-width:calc(100vw - 32px)}
  `;
  function injectCss() {
    if ($('#acct-css')) return;
    const s = document.createElement('style'); s.id = 'acct-css'; s.textContent = css; document.head.appendChild(s);
  }

  const LOGO = '<svg width="38" height="38" viewBox="0 0 38 38" aria-hidden="true"><circle cx="19" cy="19" r="18" fill="#0b0f26"/><circle cx="19" cy="19" r="14" fill="none" stroke="#2b3570"/><circle cx="19" cy="19" r="10.5" fill="none" stroke="#2b3570"/><circle cx="19" cy="19" r="7" fill="#f2b632"/><circle cx="19" cy="19" r="1.6" fill="#0b0f26"/></svg>';

  /* ---------- petits utilitaires d'interface ---------- */
  function toast(ic, title, sub) {
    const tb = $('#toasts'); if (!tb) return;
    const d = document.createElement('div'); d.className = 'toast';
    d.innerHTML = `<div class="ic">${esc(ic)}</div><div><b>${esc(title)}</b><span>${esc(sub || '')}</span></div>`;
    tb.appendChild(d);
    setTimeout(() => { d.style.transition = 'opacity .4s'; d.style.opacity = 0; setTimeout(() => d.remove(), 400); }, 4500);
  }
  /** Bouton à double clic : le premier arme (« Confirmer ? »), le second exécute. */
  function armed(btn, label, run) {
    let t = null;
    btn.addEventListener('click', () => {
      if (!btn.classList.contains('armed')) {
        const prev = btn.textContent; btn.classList.add('armed'); btn.textContent = label;
        t = setTimeout(() => { btn.classList.remove('armed'); btn.textContent = prev; }, 3500);
        return;
      }
      clearTimeout(t); run();
    });
  }
  const todayNum = () => { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 864e5); };
  const dayLabel = (day, opts = {day: 'numeric', month: 'short', year: 'numeric'}) => new Date(day * 864e5).toLocaleDateString('fr-FR', {timeZone: 'UTC', ...opts});
  const ago = day => {
    if (day == null) return '—';
    const n = todayNum() - day;
    return n <= 0 ? "aujourd'hui" : n === 1 ? 'hier' : n < 30 ? `il y a ${n} j` : dayLabel(day);
  };
  const dateTime = iso => iso ? new Date(iso).toLocaleString('fr-FR', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}) : 'jamais';
  const duration = s => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`; };
  const pct = (ok, n) => n ? Math.round(ok / n * 100) + ' %' : '—';
  const fmt = n => (n || 0).toLocaleString('fr-FR');

  /* ============================================================
     ÉCRANS AVANT LE DÉMARRAGE (plein écran)
     ============================================================ */
  function gate(html) {
    let g = $('#acct-gate');
    if (!g) { g = document.createElement('div'); g.id = 'acct-gate'; g.className = 'acct-gate'; document.body.appendChild(g); }
    g.innerHTML = `<div class="acct-card" role="dialog" aria-modal="true"><div class="brand">${LOGO}<b>Jazz Ear Studio</b></div>${html}</div>`;
    const first = g.querySelector('input'); if (first) setTimeout(() => first.focus(), 30);
    return g;
  }
  const closeGate = () => { const g = $('#acct-gate'); if (g) g.remove(); };

  function bindForm(g, onSubmit) {
    const f = g.querySelector('form'), err = g.querySelector('.acct-err'), btn = f.querySelector('button[type=submit]');
    f.addEventListener('submit', async e => {
      e.preventDefault();
      err.textContent = ''; btn.disabled = true;
      try { await onSubmit(Object.fromEntries(new FormData(f))); }
      catch (x) { err.textContent = x.message || 'Erreur'; }
      finally { btn.disabled = false; }
    });
  }

  /** Affiche connexion / inscription / création de l'admin ; résout avec l'utilisateur connecté. */
  function authScreen(initial) {
    return new Promise(resolve => {
      const min = status.passwordMinLength || 12;
      const show = view => {
        if (view === 'bootstrap') {
          const g = gate(`
            <h1>Créer le compte administrateur</h1>
            <p class="lead">Première connexion : ce compte gérera les utilisateurs. Recopie le code d'installation à usage unique affiché dans les logs du backend.</p>
            <form class="acct-f" autocomplete="on">
              <label>Code d'installation<input name="setupCode" class="code" required autocomplete="one-time-code" placeholder="XXXX-XXXX" maxlength="20" spellcheck="false">
                <span class="acct-help">Sur le serveur : <code>kubectl -n prod logs deploy/jazzear-backend | grep "BOOTSTRAP SETUP"</code>. Valable 15 min ; un nouveau code est émis si besoin.</span></label>
              <label>E-mail<input name="email" type="email" required autocomplete="email"></label>
              <label>Nom<input name="name" required maxlength="80" autocomplete="name"></label>
              <label>Mot de passe<input name="password" type="password" required minlength="${min}" autocomplete="new-password"><span class="acct-help">Au moins ${min} caractères.</span></label>
              <label>Confirmer le mot de passe<input name="confirm" type="password" required minlength="${min}" autocomplete="new-password"></label>
              <div class="acct-err" role="alert"></div>
              <button class="btn primary lg" type="submit">Créer le compte administrateur</button>
            </form>`);
          bindForm(g, async v => {
            if (v.password !== v.confirm) throw new Error('Les mots de passe ne correspondent pas');
            const r = await api('POST', '/auth/register', {email: v.email, name: v.name, password: v.password, setupCode: v.setupCode});
            pendingToast = ['★', 'Compte administrateur créé', 'Tu peux maintenant ajouter des utilisateurs.'];
            resolve(r.user);
          });
        } else if (view === 'register') {
          const g = gate(`
            <h1>Créer un compte</h1>
            <p class="lead">Ta progression sera enregistrée sur ton compte et retrouvée sur tous tes appareils.</p>
            <form class="acct-f">
              <label>E-mail<input name="email" type="email" required autocomplete="email"></label>
              <label>Nom<input name="name" required maxlength="80" autocomplete="name"></label>
              <label>Mot de passe<input name="password" type="password" required minlength="${min}" autocomplete="new-password"><span class="acct-help">Au moins ${min} caractères.</span></label>
              <label>Confirmer le mot de passe<input name="confirm" type="password" required minlength="${min}" autocomplete="new-password"></label>
              <div class="acct-err" role="alert"></div>
              <button class="btn primary lg" type="submit">Créer mon compte</button>
            </form>
            <div class="acct-alt">Déjà un compte ? <button class="acct-link" data-go="login">Se connecter</button></div>`);
          bindForm(g, async v => {
            if (v.password !== v.confirm) throw new Error('Les mots de passe ne correspondent pas');
            const r = await api('POST', '/auth/register', {email: v.email, name: v.name, password: v.password});
            pendingToast = ['♪', `Bienvenue ${r.user.name}`, 'Ton compte est créé.'];
            resolve(r.user);
          });
          g.querySelector('[data-go]').onclick = () => show('login');
        } else {
          const g = gate(`
            <h1>Connexion</h1>
            <p class="lead">Connecte-toi pour retrouver ta progression.</p>
            <form class="acct-f">
              <label>E-mail<input name="email" type="email" required autocomplete="username"></label>
              <label>Mot de passe<input name="password" type="password" required autocomplete="current-password"></label>
              <div class="acct-err" role="alert"></div>
              <button class="btn primary lg" type="submit">Se connecter</button>
            </form>
            <div class="acct-alt">${status.registrationEnabled
              ? 'Pas encore de compte ? <button class="acct-link" data-go="register">Créer un compte</button>'
              : "Pas de compte ? Demande à l'administrateur de t'en créer un."}</div>`);
          bindForm(g, async v => {
            const r = await api('POST', '/auth/login', {email: v.email, password: v.password});
            resolve(r.user);
          });
          const go = g.querySelector('[data-go]'); if (go) go.onclick = () => show('register');
        }
      };
      show(initial);
    });
  }

  /** Changement de mot de passe (obligatoire si mot de passe provisoire). */
  function passwordForm(container, {forced, onDone}) {
    const min = (status && status.passwordMinLength) || 12;
    container.innerHTML = `
      ${forced ? '<h1>Nouveau mot de passe</h1><p class="lead">Ton mot de passe est provisoire : choisis-en un nouveau pour continuer.</p>' : ''}
      <form class="acct-f">
        <label>${forced ? 'Mot de passe provisoire' : 'Mot de passe actuel'}<input name="currentPassword" type="password" required autocomplete="current-password"></label>
        <label>Nouveau mot de passe<input name="newPassword" type="password" required minlength="${min}" autocomplete="new-password"><span class="acct-help">Au moins ${min} caractères.</span></label>
        <label>Confirmer<input name="confirm" type="password" required minlength="${min}" autocomplete="new-password"></label>
        <div class="acct-err" role="alert"></div>
        <button class="btn primary" type="submit">Enregistrer le mot de passe</button>
      </form>`;
    bindForm(container, async v => {
      if (v.newPassword !== v.confirm) throw new Error('Les mots de passe ne correspondent pas');
      const r = await api('POST', '/auth/password', {currentPassword: v.currentPassword, newPassword: v.newPassword});
      onDone(r.user);
    });
  }
  const forcedPasswordScreen = () => new Promise(resolve => {
    const g = gate('<div data-pw></div>');
    passwordForm(g.querySelector('[data-pw]'), {forced: true, onDone: u => { pendingToast = ['✓', 'Mot de passe enregistré', '']; resolve(u); }});
    setTimeout(() => { const i = g.querySelector('input'); if (i) i.focus(); }, 30);
  });

  /* ============================================================
     SYNCHRONISATION DE LA PROGRESSION
     ============================================================ */
  let pushTimer = null, pushing = false, syncState = 'ok', lastSync = null;

  function clearLocal() {
    ls.del(KEY); ls.del(BASE); ls.del(DIRTY);
    ls.del('oreille-relative-v2'); // ancienne version : ne pas la donner au compte suivant
  }

  async function pullProgress() {
    const owner = ls.get(OWNER), local = ls.get(KEY), dirty = ls.get(DIRTY) === '1', base = ls.get(BASE);
    let srv;
    try { srv = await api('GET', '/progress'); }
    catch (e) {
      // Serveur momentanément indisponible : on garde l'état local seulement s'il est à ce compte.
      if (owner !== me.id) clearLocal();
      ls.set(OWNER, me.id); setSync('err');
      return;
    }
    if (srv.state) {
      if (owner === me.id && dirty && local && base === srv.updatedAt) {
        schedulePush(500); // modifications locales faites sur la dernière version serveur
      } else {
        ls.set(KEY, JSON.stringify(srv.state)); ls.set(BASE, srv.updatedAt); ls.del(DIRTY);
      }
      lastSync = srv.updatedAt;
    } else if (local && !owner) {
      // Première connexion depuis ce navigateur : on reprend la progression locale existante.
      ls.set(DIRTY, '1'); schedulePush(500);
      pendingToast = pendingToast || ['⇪', 'Progression importée', 'Ta progression de ce navigateur est maintenant liée à ton compte.'];
    } else {
      clearLocal();
    }
    ls.set(OWNER, me.id);
  }

  function schedulePush(ms) { clearTimeout(pushTimer); pushTimer = setTimeout(() => push(false), ms); }

  async function push(keepalive) {
    if (mode !== 'server' || !me) return;
    if (pushing) { schedulePush(1500); return; }
    const raw = ls.get(KEY); if (!raw) return;
    let state; try { state = JSON.parse(raw); } catch (e) { return; }
    pushing = true; setSync('saving');
    try {
      const r = await api('PUT', '/progress', {state}, {keepalive});
      ls.set(BASE, r.updatedAt); lastSync = r.updatedAt;
      if (ls.get(KEY) === raw) ls.del(DIRTY);
      setSync('ok');
    } catch (e) {
      if (e.status === 401 || e.status === 403) { setSync('auth'); sessionLost(); }
      else { setSync('err'); schedulePush(30000); }
    } finally { pushing = false; }
  }

  function flush() { if (mode === 'server' && me && ls.get(DIRTY) === '1') push(true); }
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  addEventListener('online', () => { if (ls.get(DIRTY) === '1') schedulePush(500); });

  function setSync(s) {
    syncState = s;
    document.querySelectorAll('[data-acct-sync]').forEach(el => {
      el.classList.toggle('err', s === 'err' || s === 'auth');
      el.textContent = s === 'saving' ? 'Enregistrement…'
        : s === 'err' ? 'Hors ligne : enregistrement local, nouvel essai bientôt'
        : s === 'auth' ? 'Session expirée'
        : lastSync ? `Synchronisé · ${new Date(lastSync).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})}` : 'Synchronisé';
    });
  }

  function sessionLost() {
    if ($('.acct-banner')) return;
    const b = document.createElement('div'); b.className = 'acct-banner';
    b.innerHTML = '<span>Ta session a expiré. Ta progression récente est gardée sur cet appareil.</span><button class="btn primary">Se reconnecter</button>';
    b.querySelector('button').onclick = () => location.reload();
    document.body.appendChild(b);
  }

  async function logout() {
    clearTimeout(pushTimer);
    if (ls.get(DIRTY) === '1') { try { await push(false); } catch (e) { /* tant pis */ } }
    try { await api('POST', '/auth/logout'); } catch (e) { /* cookie expiré : rien à faire */ }
    clearLocal(); ls.del(OWNER);
    location.reload();
  }

  /* ============================================================
     INTERFACE APRÈS DÉMARRAGE : bloc compte + fenêtres
     ============================================================ */
  function mountAccountUi() {
    const initial = esc((me.name || me.email).trim().charAt(0).toUpperCase());
    const box = document.createElement('div');
    box.className = 'acct-box'; box.id = 'acct-box';
    box.innerHTML = `
      <div class="acct-who"><div class="acct-av" aria-hidden="true">${initial}</div><div><b>${esc(me.name)}</b><span>${me.role === 'ADMIN' ? 'Administrateur' : esc(me.email)}</span></div></div>
      <div class="acct-sync" data-acct-sync></div>
      <div class="acct-row">${me.role === 'ADMIN' ? '<button class="tbtn" data-acct="admin">Utilisateurs</button>' : ''}<button class="tbtn" data-acct="account">Compte</button><button class="tbtn" data-acct="logout">Sortir</button></div>`;
    const foot = $('.rail .rail-foot'); if (foot) foot.prepend(box);

    // En-tête mobile : un bouton qui ouvre la fenêtre du compte.
    const mh = $('.mobilehead');
    if (mh) {
      const b = document.createElement('button');
      b.className = 'tbtn'; b.dataset.acct = 'account'; b.style.cssText = 'flex:none;width:40px;font-weight:800';
      b.setAttribute('aria-label', 'Mon compte'); b.textContent = initial;
      mh.appendChild(b);
    }
    document.addEventListener('click', e => {
      const t = e.target.closest('[data-acct]'); if (!t) return;
      const a = t.dataset.acct;
      if (a === 'admin') openAdmin();
      else if (a === 'account') openAccount();
      else if (a === 'logout') logout();
    });
    const note = $('#progressNote'); if (note) note.textContent = 'Ta progression est enregistrée sur ton compte.';
    setSync(syncState);
  }

  function modal(html, narrow) {
    closeModal();
    const m = document.createElement('div');
    m.className = 'modal acct-modal'; m.id = 'acct-modal';
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
    m.innerHTML = `<div class="box ${narrow ? 'narrow' : ''}">${html}</div>`;
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('.acct-x')) closeModal(); });
    document.body.appendChild(m);
    return m.firstElementChild;
  }
  function closeModal() { const m = $('#acct-modal'); if (m) m.remove(); }
  addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

  function openAccount() {
    const box = modal(`
      <div class="acct-head"><h2>Mon compte</h2><button class="acct-x" aria-label="Fermer">✕</button></div>
      <div class="acct-who"><div class="acct-av">${esc(me.name.charAt(0).toUpperCase())}</div><div><b>${esc(me.name)}</b><span>${esc(me.email)} · ${me.role === 'ADMIN' ? 'administrateur' : 'utilisateur'}</span></div></div>
      <div class="acct-sync" data-acct-sync style="margin-top:8px"></div>
      <div class="acct-sec"><h3>Changer de mot de passe</h3><div data-pw></div></div>
      <div class="acct-sec acct-row">${me.role === 'ADMIN' ? '<button class="btn" data-acct="admin">Gérer les utilisateurs</button>' : ''}<button class="btn ghost" data-acct="logout">Se déconnecter</button></div>`, true);
    passwordForm(box.querySelector('[data-pw]'), {forced: false, onDone: u => { me = u; closeModal(); toast('✓', 'Mot de passe modifié', 'Tes autres sessions ont été déconnectées.'); }});
    setSync(syncState);
  }

  /* ---------- Administration ---------- */
  async function openAdmin() {
    const box = modal(`
      <div class="acct-head"><h2>Utilisateurs</h2><button class="acct-x" aria-label="Fermer">✕</button></div>
      <div data-body><p class="acct-help">Chargement…</p></div>`);
    const body = box.querySelector('[data-body]');
    let users, settings;
    try {
      [{users}, settings] = await Promise.all([api('GET', '/admin/users'), api('GET', '/admin/settings')]);
    } catch (e) { body.innerHTML = `<p class="acct-err">${esc(e.message)}</p>`; return; }

    const row = u => {
      const p = u.progress || {};
      const pills = [
        u.role === 'ADMIN' ? '<span class="acct-pill admin">Admin</span>' : '<span class="acct-pill">Utilisateur</span>',
        !u.isActive ? '<span class="acct-pill off">Désactivé</span>' : '',
        u.mustResetPassword ? '<span class="acct-pill tmp">Mot de passe provisoire</span>' : '',
      ].join(' ');
      const self = u.id === me.id;
      return `<tr data-id="${esc(u.id)}">
        <td><b>${esc(u.name)}</b>${self ? ' <span class="acct-help">(toi)</span>' : ''}<span class="sub">${esc(u.email)}</span></td>
        <td>${pills}</td>
        <td class="num">${fmt(p.xp)}</td>
        <td class="num">${fmt(p.answers)}<span class="sub">${pct(p.correct, p.answers)} justes</span></td>
        <td class="num">${fmt(p.lessons)}</td>
        <td class="num">${duration(p.seconds)}</td>
        <td class="num">${ago(p.lastActive)}<span class="sub">connexion ${dateTime(u.lastLoginAt)}</span></td>
        <td><div class="acct-acts">
          <button class="acct-mini" data-a="detail">Progression</button>
          ${self ? '' : `<button class="acct-mini" data-a="pw">Mot de passe</button>
          <button class="acct-mini" data-a="role">${u.role === 'ADMIN' ? 'Retirer admin' : 'Rendre admin'}</button>
          <button class="acct-mini" data-a="active">${u.isActive ? 'Désactiver' : 'Réactiver'}</button>
          <button class="acct-mini danger" data-a="delete">Supprimer</button>`}
        </div></td></tr>`;
    };

    const render = () => {
      const active = users.filter(u => u.isActive).length;
      body.innerHTML = `
        <div class="acct-kpis">
          <div class="acct-kpi"><b>${users.length}</b><span>comptes</span></div>
          <div class="acct-kpi"><b>${active}</b><span>actifs</span></div>
          <div class="acct-kpi"><b>${users.filter(u => u.progress && u.progress.lastActive != null && todayNum() - u.progress.lastActive < 7).length}</b><span>entraînés cette semaine</span></div>
          <div class="acct-kpi"><b>${fmt(users.reduce((s, u) => s + ((u.progress && u.progress.xp) || 0), 0))}</b><span>XP au total</span></div>
        </div>
        <div class="acct-sec"><h3>Inscription</h3>
          <label class="acct-switch"><input type="checkbox" data-reg ${settings.registrationEnabled ? 'checked' : ''}> Inscription publique ouverte</label>
          <p class="acct-help">Fermée : seuls les comptes que tu crées ici peuvent se connecter.</p></div>
        <div class="acct-sec"><h3>Nouvel utilisateur</h3>
          <form class="acct-f acct-new" data-new>
            <label>E-mail<input name="email" type="email" required></label>
            <label>Nom<input name="name" required maxlength="80"></label>
            <label>Rôle<select name="role"><option value="USER">Utilisateur</option><option value="ADMIN">Administrateur</option></select></label>
            <button class="btn primary" type="submit">Créer</button>
          </form>
          <div class="acct-err" data-new-err role="alert"></div>
          <div data-tmp></div></div>
        <div class="acct-sec"><h3>Comptes et progression</h3>
          <div class="acct-tw"><table class="acct-t">
            <thead><tr><th>Utilisateur</th><th>Statut</th><th>XP</th><th>Réponses</th><th>Leçons</th><th>Temps</th><th>Dernière activité</th><th>Actions</th></tr></thead>
            <tbody>${users.map(row).join('')}</tbody></table></div>
          <div class="acct-err" data-err role="alert"></div></div>`;

      const err = body.querySelector('[data-err]');
      const showTmp = (u, pw) => {
        body.querySelector('[data-tmp]').innerHTML = `<div class="acct-tmp">Mot de passe provisoire de <b>${esc(u.name)}</b> (${esc(u.email)}) : <code>${esc(pw)}</code>
          <button class="acct-mini" data-copy>Copier</button><br><span class="acct-help">Il ne sera plus affiché. À transmettre à l'utilisateur, qui devra le changer à sa première connexion.</span></div>`;
        const c = body.querySelector('[data-copy]');
        c.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(pw).then(() => { c.textContent = 'Copié'; }); };
        body.querySelector('[data-tmp]').scrollIntoView({block: 'nearest', behavior: 'smooth'});
      };

      body.querySelector('[data-reg]').onchange = async e => {
        try { settings = await api('PATCH', '/admin/settings', {registrationEnabled: e.target.checked}); toast('✓', settings.registrationEnabled ? 'Inscription ouverte' : 'Inscription fermée', ''); }
        catch (x) { e.target.checked = !e.target.checked; err.textContent = x.message; }
      };

      const nf = body.querySelector('[data-new]');
      nf.onsubmit = async e => {
        e.preventDefault();
        const ne = body.querySelector('[data-new-err]'); ne.textContent = '';
        try {
          const r = await api('POST', '/admin/users', Object.fromEntries(new FormData(nf)));
          users.push(r.user); render(); showTmp(r.user, r.temporaryPassword);
        } catch (x) { ne.textContent = x.message; }
      };

      body.querySelectorAll('tr[data-id]').forEach(tr => {
        const id = tr.dataset.id, u = users.find(x => x.id === id);
        const act = a => tr.querySelector(`[data-a="${a}"]`);
        const replace = nu => { users = users.map(x => x.id === id ? nu : x); render(); };
        const guard = fn => async () => { err.textContent = ''; try { await fn(); } catch (x) { err.textContent = x.message; } };
        act('detail').onclick = () => openUserDetail(id);
        if (act('role')) act('role').onclick = guard(async () => replace((await api('PATCH', `/admin/users/${id}`, {role: u.role === 'ADMIN' ? 'USER' : 'ADMIN'})).user));
        if (act('active')) act('active').onclick = guard(async () => replace((await api('PATCH', `/admin/users/${id}`, {isActive: !u.isActive})).user));
        if (act('pw')) armed(act('pw'), 'Confirmer ?', guard(async () => {
          const r = await api('POST', `/admin/users/${id}/reset-password`);
          replace({...u, mustResetPassword: true}); showTmp(u, r.temporaryPassword);
        }));
        if (act('delete')) armed(act('delete'), 'Supprimer ?', guard(async () => {
          await api('DELETE', `/admin/users/${id}`);
          users = users.filter(x => x.id !== id); render(); toast('✕', 'Compte supprimé', u.email);
        }));
      });
    };
    render();
  }

  async function openUserDetail(id) {
    const box = modal(`<div class="acct-head"><h2>Progression</h2><button class="acct-x" aria-label="Fermer">✕</button></div><div data-body><p class="acct-help">Chargement…</p></div>`);
    const body = box.querySelector('[data-body]');
    let d;
    try { d = await api('GET', `/admin/users/${encodeURIComponent(id)}/activity?days=90`); }
    catch (e) { body.innerHTML = `<p class="acct-err">${esc(e.message)}</p>`; return; }
    const u = d.user, p = u.progress || {};
    const byDay = new Map(d.activity.map(a => [a.day, a]));
    const N = 90, end = Math.max(todayNum(), d.until - 1), start = end - N + 1;
    const max = Math.max(10, ...d.activity.map(a => a.xp));
    const W = 900, H = 150, pad = 18, bw = (W - 2) / N;
    const bars = Array.from({length: N}, (_, i) => {
      const day = start + i, a = byDay.get(day); if (!a || !a.xp) return '';
      const h = Math.max(2, (a.xp / max) * (H - pad - 8));
      return `<rect class="bar" x="${(1 + i * bw).toFixed(1)}" y="${(H - pad - h).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="2"><title>${dayLabel(day)} : ${a.xp} XP, ${a.questions} questions (${pct(a.correct, a.questions)} justes), ${duration(a.seconds)}</title></rect>`;
    }).join('');
    const ticks = [0, 30, 60, 89].map(i => `<text x="${(1 + i * bw + bw / 2).toFixed(1)}" y="${H - 4}" text-anchor="${i === 0 ? 'start' : i === 89 ? 'end' : 'middle'}">${dayLabel(start + i, {day: 'numeric', month: 'short'})}</text>`).join('');
    const days30 = d.activity.filter(a => a.day > end - 30);
    const sum = k => days30.reduce((s, a) => s + a[k], 0);

    body.innerHTML = `
      <div class="acct-who"><div class="acct-av">${esc(u.name.charAt(0).toUpperCase())}</div><div><b>${esc(u.name)}</b><span>${esc(u.email)} · inscrit le ${new Date(u.createdAt).toLocaleDateString('fr-FR')}</span></div></div>
      <div class="acct-sec"><h3>Depuis le début</h3><div class="acct-kpis">
        <div class="acct-kpi"><b>${fmt(p.xp)}</b><span>XP</span></div>
        <div class="acct-kpi"><b>${fmt(p.answers)}</b><span>réponses · ${pct(p.correct, p.answers)} justes</span></div>
        <div class="acct-kpi"><b>${fmt(p.lessons)}</b><span>leçons réussies</span></div>
        <div class="acct-kpi"><b>${fmt(p.sessions)}</b><span>sessions</span></div>
        <div class="acct-kpi"><b>${fmt(p.bestCombo)}</b><span>meilleure série</span></div>
        <div class="acct-kpi"><b>${duration(p.seconds)}</b><span>d'entraînement</span></div>
      </div></div>
      <div class="acct-sec"><h3>30 derniers jours</h3><div class="acct-kpis">
        <div class="acct-kpi"><b>${days30.filter(a => a.xp || a.questions).length}</b><span>jours d'entraînement</span></div>
        <div class="acct-kpi"><b>${fmt(sum('xp'))}</b><span>XP gagnés</span></div>
        <div class="acct-kpi"><b>${fmt(sum('questions'))}</b><span>questions · ${pct(sum('correct'), sum('questions'))} justes</span></div>
        <div class="acct-kpi"><b>${duration(sum('seconds'))}</b><span>d'entraînement</span></div>
      </div></div>
      <div class="acct-sec"><h3>XP par jour (90 jours)</h3>
        ${d.activity.length ? `<svg class="acct-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="XP par jour sur 90 jours"><line class="axis" x1="0" x2="${W}" y1="${H - pad}" y2="${H - pad}"/>${bars}${ticks}</svg>` : '<p class="acct-help">Aucune activité enregistrée pour l\'instant.</p>'}
        <p class="acct-help">Dernière synchronisation : ${p.updatedAt ? dateTime(p.updatedAt) : 'jamais'}.</p></div>
      <div class="acct-sec acct-row">
        <button class="btn" data-back>← Tous les utilisateurs</button>
        ${p.updatedAt ? '<button class="btn ghost" data-reset style="color:var(--ko)">Réinitialiser sa progression</button>' : ''}
      </div>
      <div class="acct-err" role="alert"></div>`;
    body.querySelector('[data-back]').onclick = openAdmin;
    const rb = body.querySelector('[data-reset]');
    if (rb) armed(rb, 'Confirmer : tout effacer', async () => {
      try {
        await api('DELETE', `/admin/users/${encodeURIComponent(id)}/progress`);
        if (id === me.id) { clearLocal(); location.reload(); return; }
        toast('↺', 'Progression réinitialisée', u.email); openUserDetail(id);
      } catch (x) { body.querySelector('.acct-err').textContent = x.message; }
    });
  }

  /* ============================================================
     POINTS D'ENTRÉE (appelés par index.html)
     ============================================================ */
  async function boot() {
    try {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const t = ctl && setTimeout(() => ctl.abort(), 6000);
      status = await api('GET', '/auth/status', undefined, {signal: ctl && ctl.signal});
      clearTimeout(t);
    } catch (e) { return; } // pas de backend : mode local
    if (!status || typeof status !== 'object' || !status.authEnabled) return;

    mode = 'server';
    injectCss();
    let user = status.user;
    if (!user) user = await authScreen(status.bootstrapRequired ? 'bootstrap' : 'login');
    if (user.mustResetPassword) { status.passwordMinLength = status.passwordMinLength || 12; user = await forcedPasswordScreen(); }
    me = user;
    await pullProgress();
    closeGate();
  }

  function afterStart() {
    if (mode !== 'server' || !me) return;
    mountAccountUi();
    if (pendingToast) { toast(...pendingToast); pendingToast = null; }
  }

  function changed() {
    if (mode !== 'server' || !me) return;
    ls.set(DIRTY, '1');
    schedulePush(2500);
  }

  window.JazzAccount = {boot, afterStart, changed, get user() { return me; }, get mode() { return mode; }};
})();
