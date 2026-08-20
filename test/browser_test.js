const { chromium } = require('playwright');

const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' });
  const results = [];
  function log(msg, ok) {
    results.push(`${ok ? 'PASS' : 'FAIL'}: ${msg}`);
    console.log(`${ok ? 'PASS' : 'FAIL'}: ${msg}`);
  }

  try {
    // ---- Seed users via the API (each in their own context = own "device") ----
    const ctxAlice = await browser.newContext();
    const ctxBob = await browser.newContext();
    const ctxCarol = await browser.newContext();
    const ctxDave = await browser.newContext();

    async function register(ctx, username, display_name) {
      const res = await ctx.request.post(`${BASE}/api/auth/register`, {
        data: { username, password: 'password1', display_name },
      });
      const body = await res.json();
      return body.user.id;
    }

    const aliceId = await register(ctxAlice, 'alice', 'Alice');
    const bobId = await register(ctxBob, 'bob', 'Bob');
    const carolId = await register(ctxCarol, 'carol', 'Carol');
    const daveId = await register(ctxDave, 'dave', 'Dave');
    log('seeded 4 users via API', !!(aliceId && bobId && carolId && daveId));

    async function createGame(ctx, playerIds, guestNames) {
      const res = await ctx.request.post(`${BASE}/api/games`, {
        data: { player_ids: playerIds, guest_names: guestNames || [] },
      });
      const body = await res.json();
      return body.game;
    }
    async function scoreRaw(ctx, gameId, playerId, round, val) {
      const res = await ctx.request.post(`${BASE}/api/games/${gameId}/scores`, {
        data: { player_id: playerId, round_number: round, score: val },
      });
      return { status: res.status(), body: await res.json() };
    }
    async function score(ctx, gameId, playerId, round, val) {
      const r = await scoreRaw(ctx, gameId, playerId, round, val);
      if (r.status !== 200) throw new Error(`score failed: ${JSON.stringify(r.body)}`);
      return r.body.game;
    }
    async function getGame(ctx, gameId) {
      const res = await ctx.request.get(`${BASE}/api/games/${gameId}`);
      return { status: res.status(), body: (await res.json()) };
    }
    async function finishRaw(ctx, gameId) {
      const res = await ctx.request.post(`${BASE}/api/games/${gameId}/finish`);
      return { status: res.status(), body: await res.json() };
    }
    async function finish(ctx, gameId) {
      const r = await finishRaw(ctx, gameId);
      if (r.status !== 200) throw new Error(`finish failed: ${JSON.stringify(r.body)}`);
      return r.body.game;
    }
    async function abandonRaw(ctx, gameId) {
      const res = await ctx.request.post(`${BASE}/api/games/${gameId}/abandon`);
      return { status: res.status(), body: await res.json() };
    }
    async function resumeRaw(ctx, gameId) {
      const res = await ctx.request.post(`${BASE}/api/games/${gameId}/resume`);
      return { status: res.status(), body: await res.json() };
    }
    async function deleteGameRaw(ctx, gameId) {
      const res = await ctx.request.delete(`${BASE}/api/games/${gameId}`);
      return { status: res.status(), body: await res.json() };
    }
    async function editLockRaw(ctx, gameId, roundNumber) {
      const res = await ctx.request.post(`${BASE}/api/games/${gameId}/edit-lock`, { data: { round_number: roundNumber } });
      return { status: res.status(), body: await res.json() };
    }
    async function editUnlockRaw(ctx, gameId) {
      const res = await ctx.request.post(`${BASE}/api/games/${gameId}/edit-unlock`);
      return { status: res.status(), body: await res.json() };
    }
    async function renameRaw(ctx, gameId, name) {
      const res = await ctx.request.patch(`${BASE}/api/games/${gameId}`, { data: { name } });
      return { status: res.status(), body: await res.json() };
    }

    // ---- Game 1: 3-player game played to completion (Alice scores 0 every
    // round — she's the "target hitter" each time — Bob and Carol take
    // penalty points. Satisfies the "exactly one 0 per round" rule.) ----
    let game1 = await createGame(ctxAlice, [bobId, carolId]);
    const p1 = {};
    for (const p of game1.players) p1[p.user_id] = p.player_id;
    let lastGame1;
    for (let r = 1; r <= 16; r++) {
      await score(ctxAlice, game1.id, p1[aliceId], r, 0);
      await score(ctxBob, game1.id, p1[bobId], r, 10);
      lastGame1 = await score(ctxCarol, game1.id, p1[carolId], r, 15);
    }
    log(
      'game 1 (3 players): all 16 rounds valid, but stays "ongoing" until explicitly confirmed',
      lastGame1.status === 'ongoing' && lastGame1.current_round_number === null
    );
    const finishTooEarly = await finishRaw(ctxDave, game1.id); // dave isn't a player
    log('a non-participant cannot finish someone else\'s game', finishTooEarly.status === 403);
    lastGame1 = await finish(ctxAlice, game1.id);
    log('confirming via POST /finish completes game 1 with Alice as winner (total 0)', lastGame1.status === 'completed' && lastGame1.winner_player_ids.includes(p1[aliceId]));

    // ---- Game with Dave too (4 players), so the leaderboard has separate
    // data for 3-player and 4-player games. ----
    let game4p = await createGame(ctxAlice, [bobId, carolId, daveId]);
    const p4 = {};
    for (const p of game4p.players) p4[p.user_id] = p.player_id;
    for (let r = 1; r <= 16; r++) {
      await score(ctxAlice, game4p.id, p4[aliceId], r, 0);
      await score(ctxBob, game4p.id, p4[bobId], r, 10);
      await score(ctxCarol, game4p.id, p4[carolId], r, 15);
      await score(ctxDave, game4p.id, p4[daveId], r, 20);
    }
    const finishedGame4p = await finish(ctxBob, game4p.id); // any participant can confirm, not just the creator
    log('4-player game also completed once confirmed', finishedGame4p.status === 'completed');

    // ---- Score rule validation: min/max/step ----
    const ruleTestGame = await createGame(ctxAlice, [bobId, carolId]);
    const rt = {};
    for (const p of ruleTestGame.players) rt[p.user_id] = p.player_id;

    const notMultipleOf5 = await scoreRaw(ctxAlice, ruleTestGame.id, rt[aliceId], 1, 7);
    log('score not divisible by 5 is rejected', notMultipleOf5.status === 400);

    const belowMin = await scoreRaw(ctxAlice, ruleTestGame.id, rt[aliceId], 1, -5);
    log('score below 0 is rejected', belowMin.status === 400);

    const aboveMax = await scoreRaw(ctxAlice, ruleTestGame.id, rt[aliceId], 1, 455);
    log('score above 450 is rejected', aboveMax.status === 400);

    const atMax = await scoreRaw(ctxAlice, ruleTestGame.id, rt[aliceId], 1, 450);
    log('score exactly at max (450) is accepted', atMax.status === 200);

    // ---- Sequential round lock + "exactly one 0" validation ----
    // Round 1 gets completed with NO zero at all — should flag the round
    // instead of letting anyone move to round 2.
    await score(ctxBob, ruleTestGame.id, rt[bobId], 1, 20); // alice already has 450 from above
    const afterRound1NoZero = await score(ctxCarol, ruleTestGame.id, rt[carolId], 1, 30);
    log(
      'round with no 0 at all is flagged (current_round_issue = no_zero)',
      afterRound1NoZero.current_round_number === 1 && afterRound1NoZero.current_round_issue?.type === 'no_zero'
    );

    const blockedRound2 = await scoreRaw(ctxAlice, ruleTestGame.id, rt[aliceId], 2, 0);
    log('round 2 is blocked while round 1 is unresolved', blockedRound2.status === 400);

    // The round is still "current" (unresolved), so a participant can still
    // fix it: give alice the 0 instead of 450.
    const fixRound1 = await score(ctxAlice, ruleTestGame.id, rt[aliceId], 1, 0);
    log(
      'fixing the round (giving exactly one player 0) unlocks round 2',
      fixRound1.current_round_number === 2 && fixRound1.current_round_issue === null
    );

    const nowRound2Works = await scoreRaw(ctxBob, ruleTestGame.id, rt[bobId], 2, 10);
    log('round 2 now accepts scores', nowRound2Works.status === 200);

    const lockedRound1AfterValid = await scoreRaw(ctxAlice, ruleTestGame.id, rt[aliceId], 1, 5);
    log('round 1 is locked again now that it is valid and round 2 has started (must use the edit icon instead)', lockedRound1AfterValid.status === 400);

    // ---- Guest player: added at creation, scored by another participant ----
    const guestGame = await createGame(ctxAlice, [bobId, carolId], ['Frank']);
    const frankRow = guestGame.players.find((p) => p.is_guest);
    log('game created with a guest player ("Frank")', !!frankRow && frankRow.display_name === 'Frank');
    const aliceGuestGamePlayerId = guestGame.players.find((p) => p.user_id === aliceId).player_id;
    await score(ctxAlice, guestGame.id, aliceGuestGamePlayerId, 1, 40);
    // Alice (not the guest, who has no session at all) enters Frank's round-1 score.
    await score(ctxAlice, guestGame.id, frankRow.player_id, 1, 15);
    const guestGameAfter = (await getGame(ctxAlice, guestGame.id)).body.game;
    log(
      "another participant can enter the guest's score on their behalf",
      guestGameAfter.players.find((p) => p.is_guest).scores['1'] === 15
    );

    // ---- Renaming a game (participants only) ----
    const renameForbidden = await renameRaw(ctxDave, guestGame.id, 'Skal ikke funke');
    log('a non-participant cannot rename a game', renameForbidden.status === 403);
    const renamed = await renameRaw(ctxAlice, guestGame.id, 'Kveldens spill hos Alice');
    log('a participant can rename the game', renamed.status === 200 && renamed.body.game.name === 'Kveldens spill hos Alice');
    const renameTooLong = await renameRaw(ctxAlice, guestGame.id, 'x'.repeat(61));
    log('a game name over 60 characters is rejected', renameTooLong.status === 400);

    // ---- Favorites ----
    const favAdd = await ctxAlice.request.post(`${BASE}/api/users/${bobId}/favorite`);
    log('alice can favorite bob', favAdd.status() === 201);
    const usersAfterFav = await (await ctxAlice.request.get(`${BASE}/api/users`)).json();
    const bobEntry = usersAfterFav.users.find((u) => u.id === bobId);
    log('bob is flagged is_favorite for alice', !!bobEntry && bobEntry.is_favorite === true);
    const favIndex = usersAfterFav.users.findIndex((u) => u.id === bobId);
    const nonFavBeforeBob = usersAfterFav.users.slice(0, favIndex).some((u) => !u.is_favorite);
    log('favorites are sorted before non-favorites', !nonFavBeforeBob);
    const favoritesList = await (await ctxAlice.request.get(`${BASE}/api/users/favorites`)).json();
    log('dedicated favorites endpoint returns bob', favoritesList.favorites.some((u) => u.id === bobId));

    // ---- Leaderboard split by player count, with a link back to the game ----
    const leaderboardRes = await (await ctxAlice.request.get(`${BASE}/api/stats/leaderboard`)).json();
    const board3 = leaderboardRes.leaderboard['3'] || [];
    const board4 = leaderboardRes.leaderboard['4'] || [];
    const aliceIn3 = board3.find((u) => u.id === aliceId);
    const aliceIn4 = board4.find((u) => u.id === aliceId);
    log('3-player leaderboard has Alice with personal_best 0', aliceIn3 && aliceIn3.personal_best === 0);
    log('4-player leaderboard has Alice with personal_best 0 too, but as a separate entry', !!aliceIn4);
    log('dave only appears in the 4-player leaderboard, not the 3-player one', !board3.some((u) => u.id === daveId) && board4.some((u) => u.id === daveId));
    log('3-player leaderboard entry links to the actual game (personal_best_game_id)', aliceIn3.personal_best_game_id === game1.id);
    log('4-player leaderboard entry links to the actual game (personal_best_game_id)', aliceIn4.personal_best_game_id === game4p.id);

    // ---- Viewing a game you're not a participant in (e.g. via a leaderboard
    // link) is allowed read-only, but editing/deleting/finishing it is not. ----
    const viewerLookup = await getGame(ctxDave, game1.id); // dave isn't in game1
    log('a non-participant can still fetch (view) a game', viewerLookup.status === 200);
    // Use the still-ongoing ruleTestGame (not game1, which is already
    // completed and would fail on the "not ongoing" check first).
    const viewerScoreAttempt = await scoreRaw(ctxDave, ruleTestGame.id, rt[aliceId], 3, 100);
    log('a non-participant cannot submit scores for a game they are not in', viewerScoreAttempt.status === 403);
    const viewerAbandonAttempt = await abandonRaw(ctxDave, ruleTestGame.id);
    log('a non-participant cannot abandon a game they are not in', viewerAbandonAttempt.status === 403);

    // ---- Editing an earlier, already-completed round while the game is
    // still ongoing (fixing a typo), including the temporary lock this puts
    // on new entries for the active round. ----
    const editGame = await createGame(ctxAlice, [bobId, carolId]);
    const eg = {};
    for (const p of editGame.players) eg[p.user_id] = p.player_id;
    // Rounds 1 and 2 fully valid; round 3 only half-entered, so it's current.
    await score(ctxAlice, editGame.id, eg[aliceId], 1, 0);
    await score(ctxBob, editGame.id, eg[bobId], 1, 10);
    await score(ctxCarol, editGame.id, eg[carolId], 1, 15);
    await score(ctxAlice, editGame.id, eg[aliceId], 2, 0);
    await score(ctxBob, editGame.id, eg[bobId], 2, 10);
    await score(ctxCarol, editGame.id, eg[carolId], 2, 15);
    await score(ctxAlice, editGame.id, eg[aliceId], 3, 0);
    await score(ctxBob, editGame.id, eg[bobId], 3, 10);
    // carol hasn't entered round 3 yet -> current_round_number === 3

    const daveLockAttempt = await editLockRaw(ctxDave, editGame.id, 1);
    log('a non-participant cannot open an edit lock', daveLockAttempt.status === 403);

    const lockCurrentRoundAttempt = await editLockRaw(ctxAlice, editGame.id, 3);
    log('the current (not-yet-finished) round cannot be opened for editing', lockCurrentRoundAttempt.status === 400);

    const aliceLock = await editLockRaw(ctxAlice, editGame.id, 1);
    log('a participant can open an edit lock on an earlier, completed round', aliceLock.status === 200 && aliceLock.body.game.editing_round === 1);

    const bobLockOther = await editLockRaw(ctxBob, editGame.id, 2);
    log('a second round cannot be locked while another edit is already open', bobLockOther.status === 409);

    const carolBlockedDuringEdit = await scoreRaw(ctxCarol, editGame.id, eg[carolId], 3, 15);
    log('new entries on the active round are blocked while an earlier round is being edited', carolBlockedDuringEdit.status === 400);

    const correctedRound1 = await scoreRaw(ctxAlice, editGame.id, eg[bobId], 1, 20);
    log('the locked round itself can still be corrected while the edit session is open', correctedRound1.status === 200 && correctedRound1.body.game.players.find((p) => p.player_id === eg[bobId]).scores['1'] === 20);

    const bobUnlock = await editUnlockRaw(ctxBob, editGame.id); // a different participant than the one who opened it
    log('any participant (not just the one who opened it) can close the edit session', bobUnlock.status === 200 && bobUnlock.body.game.editing_round === null);

    const carolNowWorks = await scoreRaw(ctxCarol, editGame.id, eg[carolId], 3, 15);
    log('the active round accepts new entries again once the edit session is closed', carolNowWorks.status === 200);

    // ---- Abandoning an ongoing game, resuming it, and deleting it ----
    const abandonGame = await createGame(ctxAlice, [bobId, carolId]);
    await score(ctxAlice, abandonGame.id, abandonGame.players.find((p) => p.user_id === aliceId).player_id, 1, 0);

    const nonParticipantAbandon = await abandonRaw(ctxDave, abandonGame.id);
    log('a non-participant cannot abandon a game', nonParticipantAbandon.status === 403);

    const abandoned = await abandonRaw(ctxBob, abandonGame.id); // bob, not the creator
    log('any participant can abandon an ongoing game as unfinished', abandoned.status === 200 && abandoned.body.game.status === 'abandoned');

    const scoreAfterAbandon = await scoreRaw(ctxAlice, abandonGame.id, abandonGame.players.find((p) => p.user_id === aliceId).player_id, 2, 10);
    log('scores cannot be entered on an abandoned game', scoreAfterAbandon.status === 400);

    const abandonedGamesList = await (await ctxAlice.request.get(`${BASE}/api/games`)).json();
    log('the abandoned game still shows up in the game list with status "abandoned"', abandonedGamesList.games.find((g) => g.id === abandonGame.id)?.status === 'abandoned');

    const deleteBeforeResume = await deleteGameRaw(ctxDave, abandonGame.id);
    log('a non-participant cannot delete an abandoned game', deleteBeforeResume.status === 403);

    const resumed = await resumeRaw(ctxCarol, abandonGame.id); // carol, yet another participant
    log('any participant can resume an abandoned game', resumed.status === 200 && resumed.body.game.status === 'ongoing');

    const resumedGameDetail = (await getGame(ctxAlice, abandonGame.id)).body.game;
    log('a resumed game keeps its previously entered scores', resumedGameDetail.players.find((p) => p.user_id === aliceId).scores['1'] === 0);

    const abandonAgain = await abandonRaw(ctxAlice, abandonGame.id);
    log('the resumed game can be abandoned again', abandonAgain.status === 200);
    const deleted = await deleteGameRaw(ctxAlice, abandonGame.id);
    log('an abandoned game can be deleted by a participant', deleted.status === 200);
    const goneNow = await getGame(ctxAlice, abandonGame.id);
    log('a deleted game is really gone (404)', goneNow.status === 404);

    const cannotDeleteOngoing = await deleteGameRaw(ctxAlice, ruleTestGame.id);
    log('an ongoing (not-abandoned) game cannot be deleted', cannotDeleteOngoing.status === 400);

    // ---- Eve registers fresh through the actual UI, and plays through the UI ----
    const eveCtx = await browser.newContext();
    const page = await eveCtx.newPage();
    page.on('dialog', (dialog) => dialog.accept());
    page.on('pageerror', (err) => log(`ingen page error (så: ${err.message})`, false));
    page.on('console', (msg) => { if (msg.type() === 'error') log(`ingen console error (så: ${msg.text()})`, false); });

    await page.goto(BASE);
    await page.waitForSelector('#auth-form', { timeout: 5000 });
    await page.click('a[href="#/register"]');
    await page.waitForSelector('#display_name');
    await page.fill('#display_name', 'Eve');
    await page.fill('#username', 'eve');
    await page.fill('#password', 'password1');
    await page.click('button[type="submit"]');
    await page.waitForFunction(() => location.hash === '#/dashboard', { timeout: 5000 });
    await page.waitForSelector('h1');
    log('eve registrert & videresendt til dashboard', (await page.textContent('h1')).includes('Dine spill'));

    const meRes = await page.request.get(`${BASE}/api/auth/me`);
    const eveId = (await meRes.json()).user.id;

    // ---- New game flow via UI: favorite star + guest ----
    await page.goto(`${BASE}/#/new-game`);
    await page.waitForSelector('.player-pick');
    // Eve favorites Bob via the star in the picker.
    await page.locator(`.player-pick[data-id="${bobId}"] .fav-star`).click();
    await page.waitForTimeout(300);
    const bobStarActive = await page.locator(`.player-pick[data-id="${bobId}"] .fav-star`).evaluate((el) => el.classList.contains('active'));
    log('stjerneknapp markerer bob som favoritt i grensesnittet', bobStarActive);
    const eveFavorites = await (await page.request.get(`${BASE}/api/users/favorites`)).json();
    log('favoritten er lagret på server (eve -> bob)', eveFavorites.favorites.some((u) => u.id === bobId));

    await page.fill('#player-search', 'bob');
    await page.waitForTimeout(400);
    await page.click('.player-pick[data-id="' + bobId + '"]');
    await page.fill('#player-search', 'carol');
    await page.waitForTimeout(400);
    await page.click('.player-pick[data-id="' + carolId + '"]');
    await page.fill('#guest-name-input', 'Grandma');
    await page.click('#add-guest-btn');
    const guestListHtml = await page.content();
    log('gjesten "Grandma" vises i gjestelisten', guestListHtml.includes('Grandma'));
    const countText = await page.textContent('#select-count');
    log('valgt-tekst viser 4/6 med gjest', countText.includes('4/6'));

    await page.click('#create-game-btn');
    await page.waitForFunction(() => /^#\/game\/\d+$/.test(location.hash), { timeout: 5000 });
    await page.waitForSelector('h1');
    const newGameId = Number((await page.evaluate(() => location.hash)).match(/\d+/)[0]);
    const newGameDetail = (await getGame(eveCtx, newGameId)).body.game;
    const evePlayerId = newGameDetail.players.find((p) => p.user_id === eveId).player_id;
    const grandmaPlayerId = newGameDetail.players.find((p) => p.is_guest).player_id;

    const gameHtml1 = await page.content();
    log('runde 1 ("2K") vises', gameHtml1.includes('<td>2K</td>'));
    log('gjesten "Grandma" vises forkortet som "GRA" i tabellhodet (ett navn -> tre bokstaver)', gameHtml1.includes('>GRA<'));
    log('hele gjestenavnet ligger i data-fullname for pop-up-en', gameHtml1.includes('data-fullname="Grandma (gjest)"'));
    log('Eve sitt navn vises forkortet som "EVE"', gameHtml1.includes('>EVE<'));
    log('eget navn+"(deg)" ligger i data-fullname for pop-up-en', gameHtml1.includes('data-fullname="Eve (deg)"'));
    log('"Sum så langt"-raden (redundant med Stilling) er fjernet', !gameHtml1.includes('Sum så langt'));
    log('"Tilbake til spill"-lenken er fjernet (menyen nederst gjør det samme)', !gameHtml1.includes('Tilbake til spill'));
    log('det eget "registrer din poengsum"-kortet over stillingen er fjernet', !gameHtml1.includes('Registrer din poengsum'));

    // Tapping the abbreviated name should pop up the full name (works both
    // as a tap on mobile and a click on desktop).
    await page.click(`.name-abbr[data-fullname="Eve (deg)"]`);
    await page.waitForSelector('.name-tooltip');
    const tooltipText = await page.textContent('.name-tooltip');
    log('pop-up viser hele navnet når man trykker på forkortelsen', tooltipText.trim() === 'Eve (deg)');
    await page.click('h1'); // click elsewhere to dismiss
    await page.waitForTimeout(150);

    // The score-cell-input for the current round should carry the
    // min/max/step attributes, whether it's your own column or someone
    // else's — there's no separate "quick entry" input anymore, you enter
    // your own score the exact same way as everyone else's.
    const ownCellAttrs = await page.evaluate((playerId) => {
      const el = document.querySelector(`.score-cell-input[data-player="${playerId}"][data-round="1"]`);
      return el && { min: el.min, max: el.max, step: el.step };
    }, evePlayerId);
    log('poeng-input i egen kolonne har min=0, max=450, step=5', ownCellAttrs && ownCellAttrs.min === '0' && ownCellAttrs.max === '450' && ownCellAttrs.step === '5');

    // Eve enters her own round-1 score directly in the table, in her own
    // column — the same way as entering anyone else's.
    await page.fill(`.score-cell-input[data-player="${evePlayerId}"][data-round="1"]`, '25');
    await page.dispatchEvent(`.score-cell-input[data-player="${evePlayerId}"][data-round="1"]`, 'change');
    await page.waitForTimeout(400);

    // Eve also enters Grandma's round-1 score directly in the table (any
    // participant can score a guest).
    await page.fill(`.score-cell-input[data-player="${grandmaPlayerId}"][data-round="1"]`, '30');
    await page.dispatchEvent(`.score-cell-input[data-player="${grandmaPlayerId}"][data-round="1"]`, 'change');
    await page.waitForTimeout(400);

    // Now Bob and Carol finish round 1 with nobody at 0 -> row should turn invalid/red.
    await score(ctxBob, newGameId, newGameDetail.players.find((p) => p.user_id === bobId).player_id, 1, 10);
    await score(ctxCarol, newGameId, newGameDetail.players.find((p) => p.user_id === carolId).player_id, 1, 5);

    await page.reload();
    await page.waitForSelector('table');
    const invalidHtml = await page.content();
    log('runde uten noen 0-score markeres som ugyldig i grensesnittet', invalidHtml.includes('row-invalid'));

    // ---- Renaming a game through the UI ----
    await page.click('#rename-game-btn');
    await page.waitForSelector('#rename-input');
    await page.fill('#rename-input', 'Fredagskveld');
    await page.click('#rename-save-btn');
    await page.waitForTimeout(300);
    const renamedHtml = await page.content();
    log('spillnavn satt via UI vises som "Spill #n - navn"', renamedHtml.includes(`Spill #${newGameId} - Fredagskveld`));

    // ---- Abandoning + resuming a game through the UI, and the dashboard's
    // separate "avsluttede uferdige spill" list with its action buttons ----
    await page.click('#abandon-game-btn'); // dialog auto-accepted via the 'dialog' handler above
    await page.waitForTimeout(300);
    const abandonedHtml = await page.content();
    log('spillsiden viser uferdig-banner etter at spillet er avsluttet som uferdig', abandonedHtml.includes('Uferdig spill'));

    await page.goto(`${BASE}/#/dashboard`);
    await page.waitForSelector('h1');
    const dashHtmlAbandoned = await page.content();
    log('dashbordet har en egen liste for avsluttede uferdige spill', dashHtmlAbandoned.includes('Avsluttede uferdige spill'));
    log('det uferdige spillet har en "Gjenoppta"-knapp', dashHtmlAbandoned.includes('Gjenoppta'));
    log('det uferdige spillet har en "Slett"-knapp', dashHtmlAbandoned.includes('Slett'));

    await page.click(`.resume-btn[data-id="${newGameId}"]`);
    await page.waitForTimeout(300);
    const dashHtmlAfterResume = await page.content();
    log('etter "Gjenoppta" ligger spillet under "Pågående" igjen', /Pågående[\s\S]*Fredagskveld/.test(dashHtmlAfterResume));

    // ---- Confirming a finished game via the UI button (instead of the old
    // silent auto-complete) ----
    const finishUiGame = await createGame(ctxAlice, [bobId, carolId]);
    const fu = {};
    for (const p of finishUiGame.players) fu[p.user_id] = p.player_id;
    for (let r = 1; r <= 16; r++) {
      await score(ctxAlice, finishUiGame.id, fu[aliceId], r, 0);
      await score(ctxBob, finishUiGame.id, fu[bobId], r, 10);
      await score(ctxCarol, finishUiGame.id, fu[carolId], r, 15);
    }
    const stillOngoing = (await getGame(ctxAlice, finishUiGame.id)).body.game;
    log('spillet blir IKKE automatisk fullført lenger når siste runde er fylt ut', stillOngoing.status === 'ongoing');

    const aliceCtxWithCookies = ctxAlice; // reuse alice's own logged-in context via API for this specific check
    // Log alice in via a real page to click the button in the UI too.
    const alicePage = await ctxAlice.newPage();
    await alicePage.goto(`${BASE}/#/game/${finishUiGame.id}`);
    await alicePage.waitForSelector('#finish-game-btn', { timeout: 5000 });
    const finishBtnText = await alicePage.textContent('#finish-game-btn');
    log('en "Fullfør spill"-knapp vises når alle runder er gyldige', finishBtnText.includes('Fullfør spill'));
    await alicePage.click('#finish-game-btn');
    await alicePage.waitForTimeout(300);
    const afterFinishHtml = await alicePage.content();
    log('spillet vises som fullført etter å ha trykket "Fullfør spill"', afterFinishHtml.includes('Sluttresultat'));
    await alicePage.close();

    // ---- Live refresh: a browser tab left open on the game page should
    // pick up a round unlocking automatically within a few seconds, without
    // a manual reload, once polling (every 3s) kicks in. ----
    const pollGame = await createGame(ctxAlice, [bobId, carolId]);
    const pg = {};
    for (const p of pollGame.players) pg[p.user_id] = p.player_id;
    const bobPage = await ctxBob.newPage(); // reuses bob's existing logged-in session cookie
    await bobPage.goto(`${BASE}/#/game/${pollGame.id}`);
    await bobPage.waitForSelector('table');
    const round2EditableBefore = await bobPage.evaluate(
      () => document.querySelectorAll('.score-cell-input[data-round="2"]').length
    );
    log('runde 2 er ikke redigerbar før runde 1 er fullført', round2EditableBefore === 0);

    // Alice and Carol score round 1 via the API from "other devices" while
    // bob's tab just sits there. Bob himself also scores via the API (as if
    // from his phone) rather than through this already-open tab, so the tab
    // only finds out about the completed round through polling.
    await score(ctxAlice, pollGame.id, pg[aliceId], 1, 0);
    await score(ctxCarol, pollGame.id, pg[carolId], 1, 15);
    await score(ctxBob, pollGame.id, pg[bobId], 1, 10);

    let pollDetected = false;
    try {
      await bobPage.waitForFunction(
        () => document.querySelectorAll('.score-cell-input[data-round="2"]').length > 0,
        { timeout: 6000 }
      );
      pollDetected = true;
    } catch (e) {
      pollDetected = false;
    }
    log('åpen fane oppdager selv (uten manuell refresh) at runde 2 er åpnet, via polling', pollDetected);
    await bobPage.close();

    // ---- Viewer mode: someone who is NOT a participant can open a game
    // (e.g. via a leaderboard link) but sees no editing controls. ----
    const boardAfter = await (await ctxAlice.request.get(`${BASE}/api/stats/leaderboard`)).json();
    const aliceBoard3Entry = (boardAfter.leaderboard['3'] || []).find((u) => u.id === aliceId);
    log('ledertavlens "beste"-lenke peker på et gyldig spill-id', !!aliceBoard3Entry && !!aliceBoard3Entry.personal_best_game_id);

    const davePage = await ctxDave.newPage();
    davePage.on('dialog', (dialog) => dialog.accept());
    await davePage.goto(`${BASE}/#/stats`);
    await davePage.waitForSelector('.tiles');
    await davePage.goto(`${BASE}/#/game/${aliceBoard3Entry.personal_best_game_id}`);
    await davePage.waitForSelector('table');
    const daveViewHtml = await davePage.content();
    log('dave (ikke deltager) kan åpne spillet via lenken', daveViewHtml.includes('du ser det bare'));
    log('dave ser ingen "Fullfør spill"-knapp i et spill han ikke er med i', !daveViewHtml.includes('id="finish-game-btn"'));
    log('dave ser ingen rediger-ikon for spillnavn i et spill han ikke er med i', !daveViewHtml.includes('id="rename-game-btn"'));
    log('dave ser ingen "Avslutt som uferdig"-knapp i et spill han ikke er med i', !daveViewHtml.includes('id="abandon-game-btn"'));
    await davePage.close();

    // ---- Stats page: per-size leaderboard tabs ----
    await page.goto(`${BASE}/#/stats`);
    await page.waitForSelector('.tiles');
    const statsHtml = await page.content();
    log('statistikksiden viser "Personlig beste"-flis', statsHtml.includes('Personlig beste'));
    log('ledertavle-faner for spillerantall vises', statsHtml.includes('3 spillere') && statsHtml.includes('4 spillere'));
    log('gjester (Frank) vises ikke i ledertavlen', !statsHtml.includes('>Frank<'));

    await page.click('.tab-btn[data-size="4"]');
    await page.waitForTimeout(200);
    const board4Html = await page.content();
    log('bytte til "4 spillere"-fane oppdaterer tabellen (Dave vises)', board4Html.includes('Dave'));

    await eveCtx.close();
    await ctxAlice.close();
    await ctxBob.close();
    await ctxCarol.close();
    await ctxDave.close();
  } catch (err) {
    log(`uventet feil: ${err.message}`, false);
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => r.startsWith('FAIL'));
  console.log(`\n${results.length - failed.length}/${results.length} sjekker bestått`);
  process.exit(failed.length ? 1 : 0);
})();
