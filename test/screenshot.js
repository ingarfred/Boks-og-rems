const { chromium } = require('playwright');
const BASE = 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();

  await page.goto(`${BASE}/#/login`);
  await page.waitForSelector('#username');
  await page.fill('#username', 'alice');
  await page.fill('#password', 'password1');
  await page.click('button[type="submit"]');
  await page.waitForFunction(() => location.hash === '#/dashboard');
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/tmp/shot_dashboard.png' });

  await page.goto(`${BASE}/#/game/1`);
  await page.waitForSelector('table');
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/tmp/shot_game.png', fullPage: true });

  await page.goto(`${BASE}/#/game/4`);
  await page.waitForSelector('table');
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/tmp/shot_game_guest.png', fullPage: true });

  // Log in as bob for game 5 (Eve created it; alice isn't a player in it).
  // Click the real logout link so the app's in-memory currentUser resets too
  // (a raw fetch() would clear the server session but leave the client
  // thinking it's still logged in, which then hangs the router).
  await page.click('#logout-link');
  await page.waitForSelector('#username');
  await page.fill('#username', 'bob');
  await page.fill('#password', 'password1');
  await page.click('button[type="submit"]');
  await page.waitForFunction(() => location.hash === '#/dashboard');
  await page.goto(`${BASE}/#/game/5`);
  await page.waitForSelector('table');
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/tmp/shot_game_invalid.png', fullPage: true });

  // Back to alice for the stats page.
  await page.click('#logout-link');
  await page.waitForSelector('#username');
  await page.fill('#username', 'alice');
  await page.fill('#password', 'password1');
  await page.click('button[type="submit"]');
  await page.waitForFunction(() => location.hash === '#/dashboard');

  await page.goto(`${BASE}/#/new-game`);
  await page.waitForSelector('#guest-name-input');
  await page.fill('#guest-name-input', 'Grandma');
  await page.click('#add-guest-btn');
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/tmp/shot_new_game_guest.png', fullPage: true });

  await page.goto(`${BASE}/#/stats`);
  await page.waitForSelector('.tiles');
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/tmp/shot_stats.png', fullPage: true });

  await browser.close();
  console.log('done');
})();
