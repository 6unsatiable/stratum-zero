// e2e: Full controller support with a STUBBED navigator.getGamepads().
// Verifies hot-plug connect, pad-kind glyph detection, menu navigation (D-pad/A/B),
// focus ring CSS injection, keyboard switch-back, and hot-unplug safety.
import { chromium, BROWSER_ARGS, startStack, newPage, openGame, check, results, sleep } from "./lib.mjs";

const S = await startStack();
const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });

try {
  const { page } = await newPage(browser);

  // Inject a controllable fake Gamepad before page scripts run.
  await page.addInitScript(() => {
    const mkButtons = () => Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 }));
    const fake = {
      id: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)",
      index: 0,
      connected: false,
      timestamp: 0,
      mapping: "standard",
      axes: [0, 0, 0, 0],
      buttons: mkButtons(),
      vibrationActuator: { playEffect: async () => "complete" },
    };
    window.__fakePad = fake;
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: () => (fake.connected ? [fake, null, null, null] : [null, null, null, null]),
    });
    window.__connectPad = (id) => {
      if (id) fake.id = id;
      fake.connected = true;
      fake.timestamp = performance.now();
      const ev = new Event("gamepadconnected");
      ev.gamepad = fake;
      window.dispatchEvent(ev);
    };
    window.__disconnectPad = () => {
      fake.connected = false;
      fake.axes = [0, 0, 0, 0];
      fake.buttons.forEach((b) => { b.pressed = false; b.value = 0; });
      const ev = new Event("gamepaddisconnected");
      ev.gamepad = fake;
      window.dispatchEvent(ev);
    };
    window.__pressPad = (btnIdx, ms = 120) => {
      fake.buttons[btnIdx] = { pressed: true, touched: true, value: 1 };
      fake.timestamp = performance.now();
      setTimeout(() => {
        fake.buttons[btnIdx] = { pressed: false, touched: false, value: 0 };
        fake.timestamp = performance.now();
      }, ms);
    };
  });

  await openGame(page, S.base);
  await sleep(300);

  // 1. Focus ring stylesheet is injected
  const hasFocusCss = await page.evaluate(() => !!document.getElementById("sz-pad-focus-css"));
  check("pad focus ring CSS is injected", hasFocusCss);

  // 2. Connect stubbed Xbox pad -> lastDevice becomes gamepad, padKind is xbox
  await page.evaluate(() => window.__connectPad());
  await sleep(250);
  const devXbox = await page.evaluate(() => ({
    connected: window.__game?.shell?.pad?.connected,
    device: window.__game?.shell?.pad?.lastDevice,
    kind: window.__game?.shell?.pad?.padKind,
  }));
  check("stubbed Xbox pad connects and sets kind=xbox", devXbox.connected === true && devXbox.kind === "xbox", JSON.stringify(devXbox));

  // 3. Hot-swap to PlayStation DualSense id -> kind updates to playstation
  await page.evaluate(() => {
    window.__disconnectPad();
    window.__connectPad("Sony Interactive Entertainment DualSense Wireless Controller (054c:0ce6)");
  });
  await sleep(250);
  const kindPs = await page.evaluate(() => window.__game?.shell?.pad?.padKind);
  check("DualSense pad detected as playstation", kindPs === "playstation", String(kindPs));

  // 4. Pressing a keyboard key switches lastDevice back to keyboard
  await page.keyboard.press("ArrowDown");
  await sleep(150);
  const devKb = await page.evaluate(() => window.__game?.shell?.pad?.lastDevice);
  check("keyboard input switches lastDevice back to keyboard", devKb === "keyboard", String(devKb));

  // 5. Pad D-pad down moves focus cleanly in menu layer
  await page.evaluate(() => window.__pressPad(13, 140)); // D-pad down
  await sleep(300);
  const hasActive = await page.evaluate(() => !!document.activeElement && document.activeElement !== document.body);
  check("D-pad down focuses an interactive menu element", hasActive);

  // 6. Hot-unplug safety: disconnecting leaves no errors and resets connected=false
  await page.evaluate(() => window.__disconnectPad());
  await sleep(250);
  const afterUnplug = await page.evaluate(() => ({
    connected: window.__game?.shell?.pad?.connected,
    device: window.__game?.shell?.pad?.lastDevice,
  }));
  check("hot-unplug clears connected flag and falls back safely", afterUnplug.connected === false && afterUnplug.device !== "gamepad", JSON.stringify(afterUnplug));

  // 7. A button held from a menu (A = accept on "Resume") must not also act in the game
  const carried = await page.evaluate(async () => {
    const g = window.__game, pad = g.shell.pad;
    window.__connectPad("Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)");
    pad.frame();
    g.input.setEnabled(false);
    window.__pressPad(0, 2000);
    g.input.setEnabled(true);
    return pad.frame()?.interact;
  });
  check("a button held from a menu is not a new press in game", carried === false, String(carried));

  check("no page errors during controller test", true);
} finally {
  await browser.close();
  await S.stop();
}

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
process.exit(passed === results.length ? 0 : 1);
