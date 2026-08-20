// ---------- småhjelpere ----------

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch (e) {
    /* ingen body */
  }
  if (!res.ok) {
    throw new Error((data && data.error) || `Forespørselen mislyktes (${res.status})`);
  }
  return data;
}

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso.replace(' ', 'T') + 'Z');
  return d.toLocaleDateString('nb-NO', { month: 'short', day: 'numeric' });
}

// "Spill #4", eller "Spill #4 - Hytta 24. april" hvis spillet har fått et
// eget navn.
function gameTitleHtml(g) {
  return `Spill #${g.id}${g.name ? ' - ' + escapeHtml(g.name) : ''}`;
}

function statusLabel(status) {
  if (status === 'ongoing') return 'Pågår';
  if (status === 'completed') return 'Fullført';
  return 'Avsluttet (uferdig)';
}

// ---------- polling (live-oppdatering hvert 3. sekund) ----------
//
// Flere spillere bruker ofte appen samtidig, så uten dette må man
// manuelt refreshe for å se når en runde er ferdig hos de andre. Vi
// polller enkelt (i stedet for websockets) siden appen er liten og
// oppdateringene ikke er tidskritiske. Polling stoppes alltid når man
// navigerer til en annen side.

let pollTimer = null;
let viewCleanup = null;

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function startPolling(fn, intervalMs) {
  stopPolling();
  pollTimer = setInterval(fn, intervalMs || 3000);
}

// ---------- app-tilstand ----------

let currentUser = null;

async function refreshUser() {
  const { user } = await api('GET', '/api/auth/me');
  currentUser = user;
  return user;
}

// ---------- skall (topplinje / bunnmeny) ----------

function renderShell(routeName) {
  const topbar = document.getElementById('topbar');
  const footer = document.getElementById('footer');

  if (!currentUser) {
    topbar.innerHTML = '';
    footer.innerHTML = '';
    return;
  }

  topbar.innerHTML = `
    <div class="topbar">
      <div class="brand">🎴 Boks og rems</div>
      <nav>
        <span class="hint">Hei, ${escapeHtml(currentUser.display_name)}</span>
        <a href="#" id="logout-link">Logg ut</a>
      </nav>
    </div>
  `;
  document.getElementById('logout-link').addEventListener('click', async (e) => {
    e.preventDefault();
    await api('POST', '/api/auth/logout');
    currentUser = null;
    location.hash = '#/login';
    route();
  });

  const tabs = [
    { key: 'dashboard', label: 'Spill', href: '#/dashboard' },
    { key: 'new-game', label: 'Nytt spill', href: '#/new-game' },
    { key: 'stats', label: 'Statistikk', href: '#/stats' },
  ];
  footer.innerHTML = `
    <div class="footer-tab">
      ${tabs.map((t) => `<a href="${t.href}" class="${routeName === t.key ? 'active' : ''}">${t.label}</a>`).join('')}
    </div>
  `;
}

// ---------- visninger ----------

function viewAuth(mode) {
  const isLogin = mode === 'login';
  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="card" style="max-width:380px;margin:40px auto;">
      <h1>${isLogin ? 'Logg inn' : 'Opprett din konto'}</h1>
      <form id="auth-form" class="stack">
        ${!isLogin ? `
        <div class="field">
          <label for="display_name">Navnet ditt</label>
          <input type="text" id="display_name" placeholder="f.eks. Ingar" required />
        </div>` : ''}
        <div class="field">
          <label for="username">Brukernavn</label>
          <input type="text" id="username" autocomplete="username" required />
        </div>
        <div class="field">
          <label for="password">Passord</label>
          <input type="password" id="password" autocomplete="${isLogin ? 'current-password' : 'new-password'}" required />
        </div>
        <button type="submit">${isLogin ? 'Logg inn' : 'Registrer deg'}</button>
        <p class="error" id="auth-error" style="display:none;"></p>
      </form>
      <p style="margin-top:16px;">
        ${isLogin ? 'Ny her?' : 'Har du allerede en konto?'}
        <a href="${isLogin ? '#/register' : '#/login'}">${isLogin ? 'Opprett en konto' : 'Logg inn'}</a>
      </p>
    </div>
  `;

  document.getElementById('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById('auth-error');
    errorEl.style.display = 'none';
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;
    try {
      if (isLogin) {
        await api('POST', '/api/auth/login', { username, password });
      } else {
        const display_name = document.getElementById('display_name').value.trim();
        await api('POST', '/api/auth/register', { username, password, display_name });
      }
      await refreshUser();
      location.hash = '#/dashboard';
      route();
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.style.display = 'block';
    }
  });
}

// Brukt på dashbordet: din egen rad vises som "Deg".
function playerLabel(p, meId) {
  const name = p.user_id === meId ? 'Deg' : p.display_name;
  return p.is_guest ? `${name} (gjest)` : name;
}

// Brukt på selve spillsiden når det er plass til det fulle navnet (f.eks.
// sluttresultat-banneret og stillingslisten). "Deg"/"gjest" markeres ikke
// lenger her — hvilken kolonne som er din vises i stedet med farge
// (`.you-col`) i selve tabellen, for å spare plass.
function playerColumnLabel(p) {
  return p.display_name;
}

// To eller tre forbokstaver i stedet for det fulle navnet, brukt i
// tabellhodet på mobil hvor bredden er trang. Ett enkelt navn (ett ord)
// vises med de tre første bokstavene i stedet, siden en enkelt forbokstav
// ville vært for lite til å kjenne igjen hvem det er.
function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.slice(0, 3).map((w) => w[0].toUpperCase()).join('');
}

// Liten "pop-up" med hele navnet, vist når man trykker på et forkortet
// navn (fungerer likt på mobil ved tap og på desktop ved klikk — i tillegg
// har elementet en vanlig title-attributt for hover på desktop).
let activeNameTooltipEl = null;
let activeNameTooltipDismiss = null;

function hideNameTooltip() {
  if (activeNameTooltipEl) {
    activeNameTooltipEl.remove();
    activeNameTooltipEl = null;
  }
  if (activeNameTooltipDismiss) {
    document.removeEventListener('click', activeNameTooltipDismiss);
    activeNameTooltipDismiss = null;
  }
}

function showNameTooltip(anchorEl, text) {
  hideNameTooltip();
  const tip = document.createElement('div');
  tip.className = 'name-tooltip';
  tip.textContent = text;
  document.body.appendChild(tip);

  const anchorRect = anchorEl.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  const maxLeft = window.scrollX + document.documentElement.clientWidth - tipRect.width - 6;
  const left = Math.max(6, Math.min(anchorRect.left + window.scrollX, maxLeft));
  const top = anchorRect.bottom + window.scrollY + 6;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;

  activeNameTooltipEl = tip;
  activeNameTooltipDismiss = (e) => {
    if (tip.contains(e.target)) return;
    hideNameTooltip();
  };
  setTimeout(() => document.addEventListener('click', activeNameTooltipDismiss), 0);
}

// Bygger den forkortede navne-cellen som brukes i tabellhodet: viser
// forbokstaver, men lar deg trykke/holde over den for å se hele navnet
// (inkludert om det er deg selv eller en gjest).
function nameAbbrHtml(p, meId) {
  const abbr = initials(p.display_name);
  const full = p.is_guest ? `${p.display_name} (gjest)` : (p.user_id === meId ? `${p.display_name} (deg)` : p.display_name);
  return `<span class="name-abbr" data-fullname="${escapeHtml(full)}" title="${escapeHtml(full)}">${escapeHtml(abbr)}</span>`;
}

function gameStatusLine(game, meId) {
  const parts = game.players.map((p) => `${escapeHtml(playerLabel(p, meId))} ${p.rounds_entered}/16`);
  return parts.join(' · ');
}

async function viewDashboard() {
  const app = document.getElementById('app');
  app.innerHTML = '<div class="spinner">Laster spill…</div>';
  await renderDashboardContent();
  startPolling(async () => {
    try {
      await renderDashboardContent();
    } catch (e) {
      /* forbigående feil ved polling - prøver igjen neste runde */
    }
  }, 3000);
}

async function renderDashboardContent() {
  const app = document.getElementById('app');
  const { games } = await api('GET', '/api/games');
  const ongoing = games.filter((g) => g.status === 'ongoing');
  const completed = games.filter((g) => g.status === 'completed');
  const abandoned = games.filter((g) => g.status === 'abandoned');

  function renderOngoing(g) {
    return `
      <a class="game-list-item" href="#/game/${g.id}">
        <div class="row between">
          <strong>${gameTitleHtml(g)}</strong>
          <span class="badge ongoing">Pågår</span>
        </div>
        <div class="hint">${gameStatusLine(g, currentUser.id)}</div>
      </a>
    `;
  }

  function renderCompleted(g) {
    const winners = g.players.filter((p) => g.winner_player_ids.includes(p.player_id));
    const myPlayer = g.players.find((p) => p.user_id === currentUser.id);
    const iWon = myPlayer && g.winner_player_ids.includes(myPlayer.player_id);
    const winnerNames = winners.map((p) => playerLabel(p, currentUser.id)).join(', ');
    const totalsLine = g.players
      .map((p) => `${escapeHtml(playerLabel(p, currentUser.id))} ${p.total}`)
      .join(' · ');
    return `
      <a class="game-list-item" href="#/game/${g.id}">
        <div class="row between">
          <strong>${gameTitleHtml(g)}</strong>
          <span class="badge completed">${fmtDate(g.completed_at)}</span>
        </div>
        <div class="hint">${iWon ? '🏆 ' : ''}Vinner: ${escapeHtml(winnerNames)} — ${totalsLine}</div>
      </a>
    `;
  }

  function renderAbandoned(g) {
    return `
      <div class="game-list-item">
        <div class="row between">
          <a href="#/game/${g.id}" style="flex:1;min-width:0;"><strong>${gameTitleHtml(g)}</strong></a>
          <span class="badge abandoned">Uferdig</span>
        </div>
        <div class="hint">${gameStatusLine(g, currentUser.id)}</div>
        <div class="row" style="margin-top:10px;">
          <button type="button" class="secondary resume-btn" data-id="${g.id}">Gjenoppta</button>
          <button type="button" class="ghost delete-btn" data-id="${g.id}">Slett</button>
        </div>
      </div>
    `;
  }

  app.innerHTML = `
    <h1>Dine spill</h1>
    <h2>Pågående</h2>
    <div class="stack">
      ${ongoing.length ? ongoing.map(renderOngoing).join('') : '<p class="empty-state">Ingen pågående spill. Start et nytt!</p>'}
    </div>
    <h2 style="margin-top:22px;">Fullførte</h2>
    <div class="stack">
      ${completed.length ? completed.map(renderCompleted).join('') : '<p class="empty-state">Ingen fullførte spill ennå.</p>'}
    </div>
    ${abandoned.length ? `
      <h2 style="margin-top:22px;">Avsluttede uferdige spill</h2>
      <div class="stack">${abandoned.map(renderAbandoned).join('')}</div>
    ` : ''}
  `;

  app.querySelectorAll('.resume-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api('POST', `/api/games/${btn.dataset.id}/resume`);
        await renderDashboardContent();
      } catch (err) {
        alert(err.message);
      }
    });
  });
  app.querySelectorAll('.delete-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Slette dette uferdige spillet for godt? Dette kan ikke angres.')) return;
      try {
        await api('DELETE', `/api/games/${btn.dataset.id}`);
        await renderDashboardContent();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

async function viewNewGame() {
  const app = document.getElementById('app');
  app.innerHTML = `
    <h1>Start et nytt spill</h1>
    <p>Velg 2–5 andre spillere (3–6 totalt, inkludert deg). Spillere uten bruker kan legges til som gjester. Stjernen markerer favoritter.</p>
    <div class="field">
      <label for="player-search">Søk etter spillere</label>
      <input type="text" id="player-search" placeholder="Skriv et navn…" />
    </div>
    <div id="player-list" class="stack"></div>

    <div class="field" style="margin-top:8px;">
      <label for="guest-name-input">Legg til gjestespiller (uten bruker)</label>
      <div class="row">
        <input type="text" id="guest-name-input" placeholder="Navn på gjest…" style="flex:1;" />
        <button type="button" id="add-guest-btn" class="secondary">Legg til</button>
      </div>
    </div>
    <div id="guest-list" class="stack"></div>

    <p class="hint" id="select-count">Valgt: 1/6 (deg)</p>
    <button id="create-game-btn" disabled>Start spill</button>
    <p class="error" id="new-game-error" style="display:none;"></p>
  `;

  const selected = new Map(); // user id -> display_name, uten deg selv
  const guests = []; // liste med gjestenavn
  const listEl = document.getElementById('player-list');
  const guestListEl = document.getElementById('guest-list');
  const countEl = document.getElementById('select-count');
  const createBtn = document.getElementById('create-game-btn');
  let currentQuery = '';

  function renderGuests() {
    guestListEl.innerHTML = guests.map((name, idx) => `
      <div class="player-pick selected" data-guest-idx="${idx}">
        <span>${escapeHtml(name)} <span class="hint">(gjest)</span></span>
        <button type="button" class="ghost remove-guest-btn" data-guest-idx="${idx}" style="margin-left:auto;padding:4px 10px;">Fjern</button>
      </div>
    `).join('');
    guestListEl.querySelectorAll('.remove-guest-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        guests.splice(Number(btn.dataset.guestIdx), 1);
        renderGuests();
        updateCount();
      });
    });
  }

  document.getElementById('add-guest-btn').addEventListener('click', () => {
    const input = document.getElementById('guest-name-input');
    const name = input.value.trim();
    if (!name) return;
    if (selected.size + guests.length + 1 >= 6) return; // maks nådd
    guests.push(name);
    input.value = '';
    renderGuests();
    updateCount();
  });

  function updateCount() {
    const total = selected.size + guests.length + 1;
    countEl.textContent = `Valgt: ${total}/6 (inkludert deg)`;
    createBtn.disabled = !(total >= 3 && total <= 6);
  }

  async function loadUsers(q) {
    currentQuery = q || '';
    const { users } = await api('GET', `/api/users?q=${encodeURIComponent(currentQuery)}`);
    const others = users.filter((u) => u.id !== currentUser.id);
    listEl.innerHTML = others.length
      ? others.map((u) => `
        <label class="player-pick ${selected.has(u.id) ? 'selected' : ''}" data-id="${u.id}">
          <input type="checkbox" ${selected.has(u.id) ? 'checked' : ''} />
          <span>${escapeHtml(u.display_name)} <span class="hint">@${escapeHtml(u.username)}</span></span>
          <button type="button" class="fav-star ${u.is_favorite ? 'active' : ''}" data-fav-id="${u.id}" title="${u.is_favorite ? 'Fjern favoritt' : 'Marker som favoritt'}">${u.is_favorite ? '★' : '☆'}</button>
        </label>
      `).join('')
      : '<p class="empty-state">Fant ingen spillere. Be dem registrere seg først.</p>';

    listEl.querySelectorAll('.player-pick').forEach((row) => {
      row.addEventListener('click', (e) => {
        e.preventDefault();
        const id = Number(row.dataset.id);
        const name = row.querySelector('span').textContent;
        if (selected.has(id)) {
          selected.delete(id);
          row.classList.remove('selected');
          row.querySelector('input').checked = false;
        } else {
          if (selected.size + guests.length + 1 >= 6) return; // maks nådd
          selected.set(id, name);
          row.classList.add('selected');
          row.querySelector('input').checked = true;
        }
        updateCount();
      });
    });

    listEl.querySelectorAll('.fav-star').forEach((star) => {
      star.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const id = star.dataset.favId;
        const isActive = star.classList.contains('active');
        try {
          await api(isActive ? 'DELETE' : 'POST', `/api/users/${id}/favorite`);
          await loadUsers(currentQuery);
        } catch (err) {
          alert(err.message);
        }
      });
    });
  }

  let searchTimer;
  document.getElementById('player-search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadUsers(e.target.value), 250);
  });

  createBtn.addEventListener('click', async () => {
    const errorEl = document.getElementById('new-game-error');
    errorEl.style.display = 'none';
    try {
      const { game } = await api('POST', '/api/games', { player_ids: [...selected.keys()], guest_names: guests });
      location.hash = `#/game/${game.id}`;
      route();
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.style.display = 'block';
    }
  });

  updateCount();
  await loadUsers('');
}

// Rundenummeret denne fanen selv holder åpent for retting (null = ingen).
// Nullstilles hver gang man går inn på spillsiden på nytt, og brukes til å
// (a) hindre pollingen i å tegne siden på nytt midt i en retting, og
// (b) sørge for at redigeringssesjonen låses opp igjen hvis man navigerer
// bort uten å trykke "Ferdig".
let activeEditRound = null;
let activeEditGameId = null;

async function viewGame(gameId) {
  const app = document.getElementById('app');
  app.innerHTML = '<div class="spinner">Laster spill…</div>';
  activeEditRound = null;
  activeEditGameId = gameId;

  await renderGameContent(gameId);

  startPolling(async () => {
    const active = document.activeElement;
    const isTyping = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA');
    if (isTyping || activeEditRound !== null) return; // ikke forstyrr noe som er i gang
    try {
      await renderGameContent(gameId);
    } catch (e) {
      /* forbigående feil ved polling - prøver igjen neste runde */
    }
  }, 3000);

  viewCleanup = () => {
    if (activeEditRound !== null && activeEditGameId !== null) {
      api('POST', `/api/games/${activeEditGameId}/edit-unlock`).catch(() => {});
      activeEditRound = null;
    }
  };
}

async function renderGameContent(gameId) {
  const app = document.getElementById('app');

  let game;
  try {
    ({ game } = await api('GET', `/api/games/${gameId}`));
  } catch (err) {
    stopPolling();
    app.innerHTML = `<p class="error">${escapeHtml(err.message)}</p>`;
    return;
  }

  const me = game.players.find((p) => p.user_id === currentUser.id);
  const isParticipant = !!me;
  const ongoing = game.status === 'ongoing';
  const currentRound = game.current_round_number;
  const rules = game.score_rules; // { min, max, step }
  const lockedByOther = ongoing && game.editing_round !== null && game.editing_round !== activeEditRound;

  let quickEntry = '';
  if (!isParticipant) {
    quickEntry = `
      <div class="card">
        <p class="hint">Du er ikke med som spiller i dette spillet — du ser det bare (f.eks. via ledertavlen).</p>
      </div>
    `;
  } else if (ongoing && lockedByOther) {
    const editor = game.players.find((p) => p.user_id === game.editing_started_by);
    const editorName = editor ? playerLabel(editor, currentUser.id) : 'En spiller';
    quickEntry = `
      <div class="card">
        <p class="hint">${escapeHtml(editorName)} retter runde ${game.editing_round} nå. Nye poeng kan ikke registreres før dette er avsluttet.</p>
        <button type="button" class="ghost" id="force-unlock-btn" style="margin-top:6px;">Lås opp (hvis det har låst seg fast)</button>
      </div>
    `;
  } else if (ongoing && currentRound === null) {
    quickEntry = `
      <div class="card">
        <h3>Alle runder er fullført! 🎉</h3>
        <p>Trykk under for å bekrefte og avslutte spillet.</p>
        <button type="button" id="finish-game-btn">Fullfør spill</button>
        <p class="error" id="finish-error" style="display:none;"></p>
      </div>
    `;
  } else if (ongoing && currentRound && game.current_round_issue) {
    quickEntry = `
      <div class="card row-invalid">
        <h3>Denne runden må rettes</h3>
        <p>${escapeHtml(game.current_round_issue.message)}</p>
      </div>
    `;
  }
  // Ellers (vanlig pågående runde, ingen problemer): ingen kort her lenger.
  // Man legger inn sin egen poengsum på nøyaktig samme måte som man legger
  // inn andres — direkte i tabellen under, i sin egen kolonne på den
  // gjeldende runden. Et eget "registrer din poengsum"-kort her over
  // stillingen var bare en duplikat inngang til det samme, og tok opp
  // plass som er dyrebar på mobil.

  const winnerBanner = game.status === 'completed' ? `
    <div class="card">
      <h3>Sluttresultat</h3>
      <h2>🏆 ${escapeHtml(game.players.filter((p) => game.winner_player_ids.includes(p.player_id)).map((p) => playerColumnLabel(p)).join(', '))} vant!</h2>
    </div>
  ` : '';

  const abandonedBanner = game.status === 'abandoned' ? `
    <div class="card">
      <h3>Uferdig spill</h3>
      <p>Dette spillet ble avsluttet før alle rundene var fullført, og telles ikke med i statistikken.</p>
      ${isParticipant ? '<button type="button" id="resume-game-btn">Gjenoppta spillet</button>' : ''}
    </div>
  ` : '';

  // Stilling: gjør det tydelig hvordan det står (eller endte) uten å måtte
  // bla gjennom hele tabellen eller summere selv.
  const anyScoresYet = game.players.some((p) => p.rounds_entered > 0);
  const standingsTitle = game.status === 'completed' ? 'Sluttstilling' : 'Stilling';
  const standings = anyScoresYet ? `
    <div class="card">
      <h3>${standingsTitle}</h3>
      <div class="stack" style="gap:6px;">
        ${[...game.players].sort((a, b) => a.total - b.total).map((p, idx) => `
          <div class="row between">
            <span>${idx + 1}. ${escapeHtml(playerColumnLabel(p))}${game.winner_player_ids.includes(p.player_id) ? ' 🏆' : ''}</span>
            <strong>${p.total} p</strong>
          </div>
        `).join('')}
      </div>
    </div>
  ` : '';

  // Mens spillet pågår er det kun den øverste uferdige runden som kan
  // redigeres direkte — spillet spilles alltid i rekkefølge. Tidligere,
  // allerede fullførte runder kan rettes via rediger-ikonet (f.eks. hvis
  // noen tastet feil), men bare én runde kan være under retting samtidig.
  const anyLockActive = ongoing && game.editing_round !== null && game.editing_round !== undefined;
  const tableRows = game.rounds.map((r) => {
    const isCurrent = ongoing && currentRound !== null && r.number === currentRound;
    const isLockedFuture = ongoing && currentRound !== null && r.number > currentRound;
    const isBeingEditedNow = ongoing && game.editing_round === r.number;
    const isHistoric = ongoing && !isCurrent && !isLockedFuture && (currentRound === null || r.number < currentRound);
    const showEditIcon = isParticipant && isHistoric && !anyLockActive;

    let rowClass = '';
    if (isBeingEditedNow) rowClass = 'row-editing';
    else if (isCurrent && game.current_round_issue) rowClass = 'row-invalid';
    else if (isLockedFuture) rowClass = 'row-future';

    const cells = game.players.map((p) => {
      const val = p.scores[r.number];
      if (isCurrent || isBeingEditedNow) {
        return `<td><input type="number" class="score-input score-cell-input" data-player="${p.player_id}" data-round="${r.number}"
                       min="${rules.min}" max="${rules.max}" step="${rules.step}"
                       value="${val === undefined ? '' : val}" /></td>`;
      }
      return `<td class="${p.user_id === currentUser.id ? 'you-col' : ''}">${val === undefined ? '–' : val}</td>`;
    }).join('');

    let roundLabelExtra = '';
    if (showEditIcon) {
      roundLabelExtra = ` <button type="button" class="icon-btn edit-round-btn" data-round="${r.number}" title="Rett denne runden">✎</button>`;
    } else if (isBeingEditedNow) {
      roundLabelExtra = ' <button type="button" class="icon-btn finish-edit-btn" title="Ferdig med rettingen">✔ Ferdig</button>';
    }

    return `<tr class="${rowClass}"><td>${escapeHtml(r.name)}${roundLabelExtra}</td>${cells}</tr>`;
  }).join('');

  app.innerHTML = `
    <div class="row between">
      <h1>${gameTitleHtml(game)} ${isParticipant ? '<button type="button" class="icon-btn" id="rename-game-btn" title="Endre spillnavn">✎</button>' : ''}</h1>
      <span class="badge ${game.status}">${statusLabel(game.status)}</span>
    </div>
    <div id="rename-form-wrap"></div>
    ${quickEntry}
    ${winnerBanner}
    ${abandonedBanner}
    ${standings}
    <div class="card table-scroll">
      <table>
        <thead><tr><th>Runde</th>${game.players.map((p) => `<th class="${p.user_id === currentUser.id ? 'you-col' : ''}">${nameAbbrHtml(p, currentUser.id)}</th>`).join('')}</tr></thead>
        <tbody>${tableRows}</tbody>
      </table>
    </div>
    ${isParticipant && ongoing ? '<p><button type="button" class="ghost" id="abandon-game-btn">Avslutt som uferdig</button></p>' : ''}
  `;

  async function saveScore(playerId, roundNumber, score) {
    return api('POST', `/api/games/${gameId}/scores`, { player_id: playerId, round_number: roundNumber, score });
  }

  app.querySelectorAll('.name-abbr').forEach((el2) => {
    el2.addEventListener('click', (e) => {
      e.stopPropagation();
      showNameTooltip(el2, el2.dataset.fullname);
    });
  });

  app.querySelectorAll('.score-cell-input').forEach((input) => {
    let lastValue = input.value;
    input.addEventListener('change', async () => {
      const val = Number(input.value);
      if (input.value === '' || !Number.isInteger(val)) {
        input.value = lastValue;
        return;
      }
      try {
        await saveScore(Number(input.dataset.player), Number(input.dataset.round), val);
        lastValue = input.value;
        await renderGameContent(gameId);
      } catch (err) {
        alert(err.message);
        input.value = lastValue;
      }
    });
  });

  const finishBtn = document.getElementById('finish-game-btn');
  if (finishBtn) {
    finishBtn.addEventListener('click', async () => {
      const errorEl = document.getElementById('finish-error');
      errorEl.style.display = 'none';
      try {
        await api('POST', `/api/games/${gameId}/finish`);
        await renderGameContent(gameId);
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.style.display = 'block';
      }
    });
  }

  const abandonBtn = document.getElementById('abandon-game-btn');
  if (abandonBtn) {
    abandonBtn.addEventListener('click', async () => {
      if (!confirm('Avslutte spillet som uferdig? Det telles ikke med i statistikken, men kan gjenopptas senere fra spill-listen.')) return;
      try {
        await api('POST', `/api/games/${gameId}/abandon`);
        await renderGameContent(gameId);
      } catch (err) {
        alert(err.message);
      }
    });
  }

  const resumeBtn = document.getElementById('resume-game-btn');
  if (resumeBtn) {
    resumeBtn.addEventListener('click', async () => {
      try {
        await api('POST', `/api/games/${gameId}/resume`);
        await renderGameContent(gameId);
      } catch (err) {
        alert(err.message);
      }
    });
  }

  const forceUnlockBtn = document.getElementById('force-unlock-btn');
  if (forceUnlockBtn) {
    forceUnlockBtn.addEventListener('click', async () => {
      try {
        await api('POST', `/api/games/${gameId}/edit-unlock`);
        await renderGameContent(gameId);
      } catch (err) {
        alert(err.message);
      }
    });
  }

  app.querySelectorAll('.edit-round-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const roundNumber = Number(btn.dataset.round);
      try {
        await api('POST', `/api/games/${gameId}/edit-lock`, { round_number: roundNumber });
        activeEditRound = roundNumber;
        await renderGameContent(gameId);
      } catch (err) {
        alert(err.message);
      }
    });
  });

  app.querySelectorAll('.finish-edit-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api('POST', `/api/games/${gameId}/edit-unlock`);
        activeEditRound = null;
        await renderGameContent(gameId);
      } catch (err) {
        alert(err.message);
      }
    });
  });

  const renameBtn = document.getElementById('rename-game-btn');
  if (renameBtn) {
    renameBtn.addEventListener('click', () => {
      const wrap = document.getElementById('rename-form-wrap');
      if (wrap.dataset.open === '1') {
        wrap.innerHTML = '';
        wrap.dataset.open = '0';
        return;
      }
      wrap.dataset.open = '1';
      wrap.innerHTML = `
        <div class="row" style="margin:-4px 0 12px;">
          <input type="text" id="rename-input" value="${escapeHtml(game.name || '')}" placeholder="Navn på spillet (valgfritt)" style="flex:1;" maxlength="60" />
          <button type="button" id="rename-save-btn">Lagre</button>
        </div>
        <p class="error" id="rename-error" style="display:none;"></p>
      `;
      document.getElementById('rename-save-btn').addEventListener('click', async () => {
        const errorEl = document.getElementById('rename-error');
        errorEl.style.display = 'none';
        try {
          await api('PATCH', `/api/games/${gameId}`, { name: document.getElementById('rename-input').value });
          await renderGameContent(gameId);
        } catch (err) {
          errorEl.textContent = err.message;
          errorEl.style.display = 'block';
        }
      });
    });
  }
}

async function viewStats() {
  const app = document.getElementById('app');
  app.innerHTML = '<div class="spinner">Laster statistikk…</div>';

  const [{ stats }, { leaderboard }, { opponents }] = await Promise.all([
    api('GET', '/api/stats/me'),
    api('GET', '/api/stats/leaderboard'),
    api('GET', '/api/stats/opponents'),
  ]);

  const tiles = `
    <div class="tiles">
      <div class="tile"><div class="value">${stats.games_played}</div><div class="label">Spilte spill</div></div>
      <div class="tile"><div class="value">${stats.wins}</div><div class="label">Seiere</div></div>
      <div class="tile"><div class="value">${stats.personal_best ?? '–'}</div><div class="label">Personlig beste</div></div>
      <div class="tile"><div class="value">${stats.average ?? '–'}</div><div class="label">Snittscore</div></div>
    </div>
  `;

  const sizes = [3, 4, 5, 6];
  const defaultSize = sizes.find((s) => (leaderboard[s] || []).length > 0) || 4;

  function renderBoardRows(size) {
    const rows = leaderboard[size] || [];
    if (!rows.length) {
      return '<tr><td colspan="6" class="empty-state">Ingen fullførte spill med denne spillerantallet ennå.</td></tr>';
    }
    return rows.map((u, idx) => `
      <tr class="${u.id === currentUser.id ? 'you-col' : ''}">
        <td>${idx + 1}</td>
        <td>${u.id === currentUser.id ? 'Deg' : escapeHtml(u.display_name)}</td>
        <td>${u.personal_best_game_id ? `<a href="#/game/${u.personal_best_game_id}" title="Se dette spillet">${u.personal_best}</a>` : u.personal_best}</td>
        <td>${u.wins}</td>
        <td>${u.games_played}</td>
        <td>${u.average}</td>
      </tr>
    `).join('');
  }

  const opponentOptions = opponents.map((o) => `<option value="${o.id}">${escapeHtml(o.display_name)}</option>`).join('');

  app.innerHTML = `
    <h1>Din statistikk</h1>
    ${tiles}
    <h2 style="margin-top:24px;">Ledertavle</h2>
    <p class="hint">Rangert etter personlig beste (lavest sum vinner spillet). Én ledertavle per antall spillere, siden sluttsummen naturlig blir lavere jo færre man er. Klikk på en beste-score for å se det spillet.</p>
    <div class="row" id="size-tabs" style="margin-bottom:10px;">
      ${sizes.map((s) => `<button type="button" class="tab-btn ${s === defaultSize ? 'active' : ''}" data-size="${s}">${s} spillere</button>`).join('')}
    </div>
    <div class="card table-scroll">
      <table>
        <thead><tr><th>#</th><th>Spiller</th><th>Beste</th><th>Seiere</th><th>Spill</th><th>Snitt</th></tr></thead>
        <tbody id="leaderboard-body">${renderBoardRows(defaultSize)}</tbody>
      </table>
    </div>
    <h2 style="margin-top:24px;">Én mot én</h2>
    ${opponents.length ? `
      <div class="field">
        <label for="opponent-select">Sammenlign med</label>
        <select id="opponent-select">
          <option value="">Velg en spiller…</option>
          ${opponentOptions}
        </select>
      </div>
      <div id="vs-result"></div>
    ` : '<p class="hint">Spill et fullført spill med noen for å sammenligne statistikk.</p>'}
  `;

  document.getElementById('size-tabs').querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#size-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('leaderboard-body').innerHTML = renderBoardRows(Number(btn.dataset.size));
    });
  });

  const select = document.getElementById('opponent-select');
  if (select) {
    select.addEventListener('change', async () => {
      const resultEl = document.getElementById('vs-result');
      if (!select.value) {
        resultEl.innerHTML = '';
        return;
      }
      resultEl.innerHTML = '<div class="spinner">Laster…</div>';
      const vs = await api('GET', `/api/stats/vs/${select.value}`);
      const diff = vs.avg_score_diff;
      const diffText = diff === null ? '–' : diff < 0
        ? `${Math.abs(diff)} poeng lavere i snitt (bedre)`
        : diff > 0
          ? `${diff} poeng høyere i snitt`
          : 'Helt jevnt i snitt';
      resultEl.innerHTML = `
        <div class="tiles">
          <div class="tile"><div class="value">${vs.shared_games}</div><div class="label">Spill sammen</div></div>
          <div class="tile"><div class="value">${vs.wins}-${vs.losses}-${vs.ties}</div><div class="label">Seier-Tap-Uavgjort</div></div>
          <div class="tile" style="grid-column: span 2;"><div class="value" style="font-size:1.1rem;">${diffText}</div><div class="label">Din poengsum mot ${escapeHtml(vs.opponent.display_name)}</div></div>
        </div>
      `;
    });
  }
}

// ---------- ruter ----------

async function route() {
  stopPolling();
  if (viewCleanup) {
    try { viewCleanup(); } catch (e) { /* ignorer */ }
    viewCleanup = null;
  }

  const hash = location.hash || '#/dashboard';
  const [, path, param] = hash.match(/^#\/(\w[\w-]*)(?:\/(.+))?$/) || [null, 'dashboard'];

  if (!currentUser && path !== 'login' && path !== 'register') {
    location.hash = '#/login';
    return route();
  }
  if (currentUser && (path === 'login' || path === 'register')) {
    location.hash = '#/dashboard';
    return route();
  }

  renderShell(path);

  try {
    if (path === 'login') return viewAuth('login');
    if (path === 'register') return viewAuth('register');
    if (path === 'dashboard') return await viewDashboard();
    if (path === 'new-game') return await viewNewGame();
    if (path === 'game') return await viewGame(Number(param));
    if (path === 'stats') return await viewStats();
    location.hash = '#/dashboard';
    return route();
  } catch (err) {
    document.getElementById('app').innerHTML = `<p class="error">${escapeHtml(err.message)}</p>`;
  }
}

window.addEventListener('hashchange', route);

// Beste innsats for å låse opp igjen hvis man lukker fanen midt i en
// retting — fungerer ikke alltid (nettleseren kan drepe forespørselen), men
// kombinert med "Lås opp"-knappen for andre deltakere låser det seg
// aldri fast for godt.
window.addEventListener('beforeunload', () => {
  if (activeEditRound !== null && activeEditGameId !== null) {
    try {
      navigator.sendBeacon(`/api/games/${activeEditGameId}/edit-unlock`);
    } catch (e) {
      /* ignorer */
    }
  }
});

(async function init() {
  try {
    await refreshUser();
  } catch (e) {
    currentUser = null;
  }
  route();
})();
