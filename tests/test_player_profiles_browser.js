"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { firefox } = require("playwright");

(async () => {
  const server = spawn("python", ["-m", "http.server", "4173", "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });
  let browser;

  try {
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      try {
        const response = await fetch("http://127.0.0.1:4173/");
        if (response.ok) {
          ready = true;
          break;
        }
      } catch (_) {
        // Servern startar separat; prova igen kort därefter.
      }
      await delay(100);
    }
    assert.ok(ready, "Den lokala testsidan måste starta.");

    browser = await firefox.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));

    await page.addInitScript(() => {
      localStorage.setItem("stoke-welcome-seen-v1", "1");
    });
    await page.goto("http://127.0.0.1:4173/", { waitUntil: "domcontentloaded" });

    const cards = page.locator("#squad .player");
    const dialog = page.locator("#player-dialog");
    const title = page.locator("#player-dialog-title");
    const closeButton = page.locator("#player-dialog-close");

    await page.waitForFunction(() =>
      document.querySelectorAll("#squad .player-quickfacts").length === 31
    );
    assert.equal(await cards.count(), 31, "Firefox ska hitta alla 31 spelarkort.");

    // Verifiera den riktiga dialog.showModal()-funktionen i Firefox,
    // inte en stub som i DOM-testet.
    assert.equal(
      await dialog.evaluate(element => typeof element.showModal),
      "function",
      "Firefox ska tillhandahålla dialog.showModal()."
    );

    for (let index = 0; index < await cards.count(); index += 1) {
      const card = cards.nth(index);
      const name = (await card.locator("strong").innerText()).trim();
      await card.click();
      await page.waitForFunction(() =>
        document.getElementById("player-dialog")?.open === true
      );
      assert.equal((await title.innerText()).trim(), name,
        name + ": klick ska öppna just den spelarens profil.");
      assert.ok(await dialog.locator(".profile-grid .profile-metric").count() >= 10,
        name + ": profilen ska visa sina uppgifter.");
      await closeButton.click();
      assert.equal(await dialog.evaluate(element => element.open), false,
        name + ": stängknappen ska stänga den riktiga dialogen.");
      assert.equal(await card.isVisible(), true,
        name + ": spelarkortet ska fortfarande vara synligt efter att profilen stängts.");
    }

    // Testa även tangentbordsöppning med riktig Firefox-händelsehantering.
    const firstCard = cards.first();
    await firstCard.focus();
    await page.keyboard.press("Enter");
    assert.equal(await dialog.evaluate(element => element.open), true,
      "Enter ska öppna spelarprofilen.");
    await closeButton.click();

    await firstCard.focus();
    await page.keyboard.press("Space");
    assert.equal(await dialog.evaluate(element => element.open), true,
      "Mellanslag ska öppna spelarprofilen.");
    await closeButton.click();

    assert.deepEqual(pageErrors, [],
      "Sidan får inte kasta JavaScript-fel i Firefox vid laddning eller profilöppning.");

    console.log("Firefox E2E OK: alla 31 profiler öppnas och stängs med dialog.showModal(); Enter och mellanslag fungerar.");
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
