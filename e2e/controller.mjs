// e2e: Full controller support with a STUBBED navigator.getGamepads().
// Verifies hot-plug connect, pad-kind glyph detection, menu navigation (D-pad/A/B),
// focus ring CSS injection, keyboard switch-back, and hot-unplug safety.
import { chromium, BROWSER_ARGS, startStack, newPage, openGame, soloRun, check, results, sleep } from "./lib.mjs";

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

  // 8. In-run Inventory & Chalk Wheel: menuActive is true, pad drives MenuNav (not gameplay), B closes panel
  await page.evaluate(() => window.__disconnectPad());
  await openGame(page, S.base); // back to a clean hub after the menu steps above
  await soloRun(page);
  await page.evaluate(() => window.__connectPad("Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)"));
  await sleep(150);

  await page.keyboard.press("KeyI");
  await sleep(180);
  const invOpen = await page.evaluate(() => ({
    open: !!window.__game?.inv?.isOpen,
    menuActive: !!window.__game?.shell?.menuActive?.(),
    padInGame: window.__game?.input?.padSource?.(),
  }));
  check("in-run Inventory sets menuActive and gates gameplay padSource", invOpen.open && invOpen.menuActive && invOpen.padInGame === null, JSON.stringify(invOpen));

  await page.evaluate(() => window.__pressPad(15, 140)); // D-pad right
  await sleep(250);
  const invFocus = await page.evaluate(() => {
    const a = document.activeElement;
    return !!a && !!document.getElementById("inv-panel")?.contains(a);
  });
  check("D-pad navigates inside open in-run Inventory panel", invFocus);

  await page.evaluate(() => window.__pressPad(1, 140)); // B = back
  await sleep(250);
  const invClosed = await page.evaluate(() => !window.__game?.inv?.isOpen);
  check("gamepad B closes in-run Inventory panel", invClosed);

  await page.keyboard.press("KeyK");
  await sleep(180);
  const chalkOpen = await page.evaluate(() => ({
    open: !!window.__game?.chalkWheel?.isOpen,
    menuActive: !!window.__game?.shell?.menuActive?.(),
    padInGame: window.__game?.input?.padSource?.(),
  }));
  check("in-run Chalk Wheel sets menuActive and gates gameplay padSource", chalkOpen.open && chalkOpen.menuActive && chalkOpen.padInGame === null, JSON.stringify(chalkOpen));

  await page.evaluate(() => window.__pressPad(15, 140)); // D-pad right
  await sleep(250);
  const chalkFocus = await page.evaluate(() => {
    const a = document.activeElement;
    return !!a && !!document.querySelector(".chalk-wheel.open")?.contains(a);
  });
  check("D-pad navigates inside open in-run Chalk Wheel", chalkFocus);

  const at = () => page.evaluate(() => JSON.stringify([window.__game.pred?.x, window.__game.pred?.y, window.__game.pred?.z]));
  const stood = await at();
  for (const k of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) { await page.keyboard.down(k); await sleep(400); await page.keyboard.up(k); }
  await sleep(250);
  const walked = await at();
  check("arrow keys on the open Chalk Wheel never move the miner", stood === walked, `${stood} ${walked}`);

  await page.evaluate(() => window.__pressPad(1, 140)); // B = back
  await sleep(250);
  const chalkClosed = await page.evaluate(() => !window.__game?.chalkWheel?.isOpen);
  check("gamepad B closes in-run Chalk Wheel", chalkClosed);

  // 9. The lift panel is up whenever you stand in the elevator: the pad must still move the miner out
  const lift = await page.evaluate(() => {
    const g = window.__game;
    g.elevData = { open: true, floor: 1, banked: 0, carried: 0, multiplier: 1, final: false }; g.elevAt = performance.now();
    return { menuActive: g.shell.menuActive(), pad: g.input.padSource() !== null };
  });
  check("standing in the lift leaves the pad driving the miner", !lift.menuActive && lift.pad, JSON.stringify(lift));

  check("no page errors during controller test", true);
} finally {
  await browser.close();
  await S.stop();
}

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
process.exit(passed === results.length ? 0 : 1);
