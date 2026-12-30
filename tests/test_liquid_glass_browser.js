"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { firefox } = require("playwright");

const PORT = 4175;
const WIDTHS = [360, 375, 390, 430, 620, 621, 768, 900, 1280, 1600];

(async () => {
  const server = spawn("python", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });
  let browser;
  try {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      try {
        const response = await fetch("http://127.0.0.1:" + PORT + "/index.html");
        if (response.ok) { ready = true; break; }
      } catch (_) {}
      await delay(100);
    }
    assert.ok(ready, "Den lokala testsidan måste starta.");

    browser = await firefox.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.goto("http://127.0.0.1:" + PORT + "/index.html", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() =>
      document.querySelectorAll("#squad .player").length === 31 &&
      document.querySelectorAll("#table tr").length === 24 &&
      document.querySelector(".calendar-panel") &&
      document.querySelector("#matchcenter-view")
    );

    const initial = await page.evaluate(() => {
      const css = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
        .some(link => link.href.endsWith("/liquid-glass.css"));
      const style = selector => {
        const node = document.querySelector(selector);
        if (!node) return null;
        const value = getComputedStyle(node);
        return {
          blur: value.backdropFilter || value.webkitBackdropFilter || "",
          radius: parseFloat(value.borderTopLeftRadius) || 0,
          background: value.backgroundImage + " " + value.backgroundColor
        };
      };
      return {
        css,
        header: style("header"),
        hero: style(".hero-content") || style(".hero > div"),
        stat: style(".stat"),
        fixture: style(".fixture"),
        feature: style(".feature-card"),
        calendar: style(".calendar-panel"),
        player: style("#squad .player"),
        matchcenter: style(".mc-dialog-bar"),
        lineup: style(".lineup-pitch-wrap"),
        playerCount: document.querySelectorAll("#squad .player").length,
        tableRows: document.querySelectorAll("#table tr").length,
        bodyWidth: document.documentElement.scrollWidth
      };
    });
    assert.equal(initial.css, true, "Liquid Glass-stilmallen ska vara länkad.");
    assert.ok(initial.header && initial.header.blur.includes("blur"), "Sidhuvudet ska ha glasoskärpa.");
    assert.ok(initial.hero && initial.hero.blur.includes("blur"), "Hero-panelen ska ha glasoskärpa.");
    assert.ok(initial.stat && initial.stat.radius >= 16, "Statistikkorten ska ha rundade glaskanter.");
    assert.ok(initial.fixture && initial.fixture.radius >= 16, "Matchkorten ska ha rundade glaskanter.");
    assert.ok(initial.calendar && initial.calendar.radius >= 16, "Kalendern ska ha rundade glaskanter.");
    assert.ok(initial.matchcenter && initial.matchcenter.blur.includes("blur"), "Matchcenter ska ha glasat sidhuvud.");
    assert.ok(initial.lineup && initial.lineup.radius >= 16, "Startelvans panel ska ha rundade glaskanter.");
    assert.equal(initial.playerCount, 31, "Alla 31 spelarkort ska vara kvar.");
    assert.equal(initial.tableRows, 24, "Alla 24 tabellrader ska vara kvar.");

    // 100 separata viewport-/layoutkontroller: 10 skärmstorlekar × 10 varv.
    let checks = 0;
    for (let iteration = 0; iteration < 100; iteration += 1) {
      const width = WIDTHS[iteration % WIDTHS.length];
      await page.setViewportSize({ width, height: width < 700 ? 850 : 1000 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
      const audit = await page.evaluate(() => {
        const root = document.documentElement;
        const header = document.querySelector("header");
        const hero = document.querySelector(".hero");
        const menu = document.querySelector("#menu");
        const nav = document.querySelector("#nav");
        const glassCards = [".stat", ".fixture", ".feature-card", ".player", ".calendar-panel"]
          .map(selector => document.querySelector(selector))
          .filter(Boolean);
        return {
          width: window.innerWidth,
          viewportWidth: root.clientWidth,
          pageWidth: root.scrollWidth,
          bodyWidth: document.body.scrollWidth,
          headerVisible: !!header && getComputedStyle(header).display !== "none",
          heroVisible: !!hero && hero.getBoundingClientRect().width > 0,
          menuVisible: !!menu && getComputedStyle(menu).display !== "none",
          navExists: !!nav,
          cards: glassCards.length,
          cardRectsValid: glassCards.every(card => {
            const rect = card.getBoundingClientRect();
            return Number.isFinite(rect.left) && Number.isFinite(rect.width) && rect.width >= 0;
          })
        };
      });
      assert.equal(audit.pageWidth <= audit.viewportWidth + 1, true,
        "Ingen horisontell sidscrollning vid bredd " + width + " px (varv " + (iteration + 1) + ").");
      assert.equal(audit.bodyWidth <= audit.viewportWidth + 1, true,
        "Body får inte läcka utanför viewporten vid " + width + " px.");
      assert.equal(audit.headerVisible, true, "Header ska vara synlig.");
      assert.equal(audit.heroVisible, true, "Hero ska behålla sin layout.");
      assert.equal(audit.navExists, true, "Navigeringen ska finnas kvar.");
      assert.ok(audit.cards >= 5, "Glaskort ska finnas kvar i layouten.");
      assert.equal(audit.cardRectsValid, true, "Kortens positioner ska vara giltiga.");
      if (width <= 620) assert.equal(audit.menuVisible, true, "Mobilmenyn ska visas på mobil.");
      else assert.equal(audit.menuVisible, false, "Mobilknappen ska döljas på större skärmar.");
      checks += 1;
    }

    // Kontrollerar att färg-/glaslagret respekterar användarens rörelseinställning.
    await page.emulateMedia({ reducedMotion: "reduce" });
    const reducedMotion = await page.evaluate(() => ({
      html: getComputedStyle(document.documentElement).scrollBehavior,
      card: getComputedStyle(document.querySelector(".stat")).transitionDuration
    }));
    assert.equal(reducedMotion.html, "auto", "Reduced motion ska stänga av mjuk scroll.");
    assert.ok(reducedMotion.card.split(",").every(value => parseFloat(value) <= 0.01),
      "Reduced motion ska minimera animationer och övergångar.");

    assert.deepEqual(pageErrors, [], "Designändringen får inte skapa JavaScript-fel.");
    console.log("LIQUID GLASS OK: " + checks + " av 100 viewport-/layoutkontroller godkända, Firefox, desktop/mobil, glasytor och reduced-motion.");
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
