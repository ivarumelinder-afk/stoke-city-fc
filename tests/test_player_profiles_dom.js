"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const { JSDOM, VirtualConsole } = require("jsdom");

(async () => {
  const html = fs.readFileSync("index.html", "utf8");
  const supporter = fs.readFileSync("supporter.js", "utf8");
  const virtualConsole = new VirtualConsole();
  const runtimeErrors = [];
  virtualConsole.on("jsdomError", error => runtimeErrors.push(error));

  const dom = new JSDOM(html, {
    url: "https://stoke.ivar.nu/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
    virtualConsole
  });
  const { window } = dom;
  const { document } = window;

  // jsdom does not implement the browser's native modal dialog API.
  // This stub preserves the open/close state so the click flow can be tested.
  const dialog = document.getElementById("player-dialog");
  assert.ok(dialog, "Spelarprofildialogen måste finnas.");
  dialog.showModal = function () { this.setAttribute("open", ""); };
  dialog.close = function () { this.removeAttribute("open"); };

  const ready = new Promise(resolve => {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", resolve, { once: true });
    } else {
      resolve();
    }
  });

  window.eval(supporter);
  await ready;

  assert.deepEqual(runtimeErrors, [], "Inga JavaScript-fel får uppstå när sidan initieras.");
  const squad = document.getElementById("squad");
  assert.ok(squad, "Spelartruppen måste finnas.");
  const cards = Array.from(squad.querySelectorAll(".player"));
  assert.equal(cards.length, 31, "Alla 31 spelarkort ska vara klickbara.");

  const title = document.getElementById("player-dialog-title");
  const body = document.getElementById("player-dialog-body");
  const closeButton = document.getElementById("player-dialog-close");
  assert.ok(title && body && closeButton, "Spelarprofilens titel, innehåll och stängknapp måste finnas.");

  for (const card of cards) {
    const name = card.querySelector("strong")?.textContent.trim();
    assert.ok(name, "Varje spelarkort måste ha ett namn.");
    card.querySelector("strong").click();
    assert.equal(dialog.open, true, name + ": klick ska öppna spelarprofilen.");
    assert.equal(title.textContent, name, name + ": rätt spelarprofil ska visas.");
    assert.ok(body.querySelector(".profile-grid"), name + ": profilen ska innehålla spelaruppgifter.");
    assert.ok(body.querySelector(".profile-metric"), name + ": profilen ska innehålla statistikfält.");
    closeButton.click();
    assert.equal(dialog.open, false, name + ": stängknappen ska stänga profilen.");
  }

  for (const key of ["Enter", " "]) {
    const card = cards[0];
    card.dispatchEvent(new window.KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true
    }));
    assert.equal(dialog.open, true, "Tangentbordstangenten " + key + " ska öppna spelarprofilen.");
    closeButton.click();
    assert.equal(dialog.open, false, "Spelarprofilen ska kunna stängas efter tangentbordsöppning.");
  }

  assert.equal(squad.querySelectorAll(".player-quickfacts").length, 31,
    "Snabbfakta ska läggas till för alla spelare.");
  assert.ok(document.querySelector(".zone-legend"),
    "Tabellens initiering ska fungera samtidigt som spelarprofilerna.");
  assert.ok(document.querySelector(".fixtures-toggle"),
    "Spelschemats initiering ska fungera samtidigt som spelarprofilerna.");

  window.close();
  console.log("Spelarprofiler OK: alla 31 kort öppnar rätt profil med klick och tangentbord; stängning och sidinitiering fungerar.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
