"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const { firefox } = require("playwright");

const ITERATIONS = 1000;
const PORT = 4174;
const MATCH_SOURCE = "https://raw.githubusercontent.com/openfootball/football.json/master/2026-27/en.2.json";

const matchPayload = {
  name: "English League Championship",
  matches: [
    { date: "2026-12-29", time: "19:45", team1: "Bristol City", team2: "Stoke City", score: { ft: [0, 3] } },
    { date: "2027-01-01", time: "15:00", team1: "West Bromwich Albion", team2: "Stoke City" },
    { date: "2027-01-16", time: "15:00", team1: "Stoke City", team2: "Derby County" },
    { date: "2027-01-22", time: "20:00", team1: "Preston North End", team2: "Stoke City" },
    { date: "2027-01-26", time: "19:45", team1: "Stoke City", team2: "Blackburn Rovers" }
  ]
};

function assertState(condition, message) {
  if (!condition) throw new Error(message);
}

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
    const stokeConsoleErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error" && message.text().includes("Stoke:")) {
        stokeConsoleErrors.push(message.text());
      }
    });

    await page.route("**/2026-27/en.2.json*", route =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(matchPayload)
      })
    );
    await page.addInitScript(() => {
      localStorage.setItem("stoke-welcome-seen-v1", "1");
      // Rensa bara på första sidladdningen, inte vid reload-persistenstesterna.
      if (sessionStorage.getItem("stoke-full-site-test-initialized") !== "1") {
        localStorage.removeItem("stoke-match-predictions-v1");
        localStorage.removeItem("stoke-dream-lineup-v1");
        sessionStorage.setItem("stoke-full-site-test-initialized", "1");
      }
    });
    await page.goto("http://127.0.0.1:" + PORT + "/index.html", { waitUntil: "domcontentloaded" });

    await page.waitForFunction(() =>
      document.querySelectorAll("#squad .player-quickfacts").length === 31 &&
      document.querySelectorAll("#lineup-player-pool .lineup-player").length === 31 &&
      document.querySelectorAll("#player-cards .player-stat-card").length > 0 &&
      document.querySelectorAll("#season-records .season-record-card").length === 3 &&
      document.querySelectorAll("#calendar-grid .calendar-day").length >= 28
    );

    const initialAudit = await page.evaluate(() => {
      const ids = Array.from(document.querySelectorAll("[id]"), element => element.id);
      const duplicates = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
      const missingAnchors = Array.from(document.querySelectorAll('a[href^="#"]'))
        .map(anchor => anchor.getAttribute("href").slice(1))
        .filter(id => id && !document.getElementById(id));
      return {
        duplicates,
        missingAnchors,
        sections: Array.from(document.querySelectorAll("main section"), section => section.id || "(utan id)"),
        players: document.querySelectorAll("#squad .player").length,
        tableRows: document.querySelectorAll("#table tr").length,
        fixtures: document.querySelectorAll("#fixtures .fixture").length
      };
    });
    assert.deepEqual(initialAudit.duplicates, [], "HTML får inte ha dubbla id:n.");
    assert.deepEqual(initialAudit.missingAnchors, [], "Interna navigeringslänkar måste ha mål.");
    assert.equal(initialAudit.players, 31, "Alla 31 spelarkort ska laddas.");
    assert.equal(initialAudit.tableRows, 24, "Tabellen ska innehålla 24 lag.");
    assert.ok(initialAudit.sections.length >= 10, "Sidans huvudsektioner ska finnas.");
    assert.ok(await page.locator("#next-match-card .countdown").count(), "Nedräkningen ska visas.");
    assert.ok(await page.locator("#player-cards .player-stat-card").count(), "Spelarkorten ska visas.");
    assert.equal(await page.locator("#season-records .season-record-card").count(), 3,
      "Säsongsrekorden ska byggas från verifierade testresultat.");

    // Verifiera att Visa alla verkligen hanterar hela matchlistan.
    const fixtureToggle = page.locator(".fixtures-toggle");
    assert.equal(await fixtureToggle.count(), 1, "Spelschemat ska skapa knappen Visa alla matcher.");
    const fixtureCount = await page.locator("#fixtures .fixture").count();
    assert.ok(fixtureCount > 5, "Testdata ska innehålla fler än fem matcher.");
    const collapsedState = await page.locator("#fixtures .fixture").evaluateAll(cards => ({
      hiddenAttributes: cards.filter(card => card.hidden).length,
      hiddenButRendered: cards.filter(card => card.hidden && getComputedStyle(card).display !== "none").length
    }));
    assert.equal(collapsedState.hiddenAttributes, fixtureCount - 5,
      "Fem matcher ska visas och resten ha hidden-attributet.");
    assert.equal(collapsedState.hiddenButRendered, 0,
      "CSS får inte visa matchkort som JavaScript har dolt.");
    assert.equal(await page.locator("#fixtures .fixture:visible").count(), 5,
      "Spelschemat ska initialt visa fem kommande matcher.");
    await fixtureToggle.click();
    assert.equal(await page.locator("#fixtures .fixture:visible").count(), fixtureCount,
      "Visa alla ska visa hela spelschemat.");
    await fixtureToggle.click();
    assert.equal(await page.locator("#fixtures .fixture:visible").count(), 5,
      "Visa färre ska återställa den kompakta matchlistan.");

    // Matchcenter och gratistips.
    await page.locator("#nav .nav-group summary").first().click();
    await page.locator("#matchcenter-open").click();
    await page.waitForFunction(() =>
      document.querySelector("#matchcenter-list .mc-match") &&
      document.querySelector("#matchcenter-connection")?.textContent.includes("Ansluten")
    );
    assert.ok(await page.locator("#matchcenter-list .mc-tip-form").count(),
      "Minst en match med bekräftad framtida avspark ska kunna tippas.");
    assert.equal(await page.locator("header").isVisible(), false,
      "Sidhuvudet ska inte ligga ovanpå Matchcenters stängknapp.");

    const tipForm = page.locator("#matchcenter-list .mc-tip-form").first();
    await tipForm.locator('[aria-label="Mål för hemmalaget"]').fill("2");
    await tipForm.locator('[aria-label="Mål för bortalaget"]').fill("1");
    await tipForm.locator('button[type="submit"]').click();
    await page.waitForFunction(() => document.querySelector("#matchcenter-list .mc-saved"));
    assert.match(await page.locator("#matchcenter-list .mc-saved").first().innerText(), /2–1/,
      "Ett giltigt gratistips ska sparas och visas.");
    await page.locator("#matchcenter-close").click();
    assert.equal(await page.locator("#matchcenter-view").evaluate(el => el.hidden), true,
      "Matchcenter ska gå att stänga efter att tipset sparats.");

    // Kalenderexporten ska skapa en riktig .ics-fil.
    const downloadPromise = page.waitForEvent("download");
    await page.locator("#calendar-export").click();
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(), "stoke-city-matcher.ics");
    const icsPath = await download.path();
    assert.ok(icsPath, "Kalenderexporten ska skapa en nedladdningsbar fil.");
    const ics = fs.readFileSync(icsPath, "utf8");
    assert.ok(ics.includes("BEGIN:VCALENDAR") && ics.includes("END:VCALENDAR"),
      "ICS-exporten ska innehålla en komplett kalender.");
    assert.ok(ics.includes("TZID=Europe/Stockholm"), "Kalendern ska använda svensk tidszon.");
    assert.ok(ics.includes("Derby County") && ics.includes("Stoke City"),
      "Kalendern ska innehålla en kommande match från spelschemat.");

    // Mobil layout: tabellen får scrolla internt, inte hela sidan.
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileWidth = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth
    }));
    assert.ok(mobileWidth.document <= mobileWidth.viewport + 1,
      "Mobilvyn får inte skapa horisontell overflow på hela sidan: " + JSON.stringify(mobileWidth));
    await page.setViewportSize({ width: 1440, height: 1000 });

    const cycleResult = await page.evaluate(iterations => {
      let currentIteration = 0;
      const fail = (condition, message) => {
        if (!condition) throw new Error("Varv " + currentIteration + ": " + message);
      };
      const countVisible = selector =>
        Array.from(document.querySelectorAll(selector)).filter(element => !element.hidden).length;
      const tableButtons = Array.from(document.querySelectorAll(".zone-filter"));
      const tableExpected = {all:24, stoke:1, promotion:2, playoff:4, relegation:3};
      const search = document.getElementById("table-search");
      const tableHeader = document.querySelector("#table")?.closest("table")?.querySelectorAll("thead th")[1];
      const squad = document.getElementById("squad");
      const playerCards = Array.from(squad.querySelectorAll(".player"));
      const playerFilters = Array.from(document.querySelectorAll(".filter[data-filter]"));
      const playerDialog = document.getElementById("player-dialog");
      const playerDialogTitle = document.getElementById("player-dialog-title");
      const playerDialogClose = document.getElementById("player-dialog-close");
      const calendarMonth = document.getElementById("calendar-month");
      const calendarNext = document.getElementById("calendar-next");
      const calendarPrev = document.getElementById("calendar-prev");
      const calendarGrid = document.getElementById("calendar-grid");
      const lineupFormation = document.getElementById("lineup-formation");
      const lineupPool = document.getElementById("lineup-player-pool");
      const lineupRows = document.getElementById("lineup-rows");
      const lineupCount = document.getElementById("lineup-count");
      const lineupClear = document.getElementById("lineup-clear");
      const matchcenterOpen = document.getElementById("matchcenter-open");
      const matchcenterGroup = matchcenterOpen.closest("details");
      const matchcenterClose = document.getElementById("matchcenter-close");
      const matchcenterView = document.getElementById("matchcenter-view");
      const menu = document.getElementById("menu");
      const nav = document.getElementById("nav");
      const fixturesToggle = document.querySelector(".fixtures-toggle");
      const printButton = document.getElementById("lineup-print");
      const formations = ["433", "4231", "352", "442"];
      let checked = 0;

      fail(tableButtons.length === 5, "Alla fem tabellfilter ska finnas.");
      fail(playerFilters.length === 5, "Alla fem truppfilter ska finnas.");
      fail(playerCards.length === 31, "Alla 31 spelarkort ska finnas.");
      fail(typeof playerDialog.showModal === "function", "Riktig dialog.showModal ska finnas i Firefox.");
      fail(Boolean(fixturesToggle), "Spelschemat ska ha Visa alla-knappen.");
      fail(Boolean(lineupFormation && lineupPool && lineupRows), "Startelvans alla delar ska finnas.");

      for (let iteration = 0; iteration < iterations; iteration += 1) {
        currentIteration = iteration + 1;

        // Ligatabell: fem filter, fritextsökning och sortering.
        for (const button of tableButtons) {
          button.click();
          const zone = button.dataset.zone || "all";
          fail(countVisible("#table tr") === tableExpected[zone],
            "Tabellfilter " + zone + " gav fel antal rader: " + countVisible("#table tr"));
          checked++;
        }
        tableButtons.find(button => button.dataset.zone === "all").click();
        search.value = "Stoke";
        search.dispatchEvent(new Event("input", {bubbles:true}));
        fail(countVisible("#table tr") === 1, "Tabellsökningen ska hitta Stoke.");
        search.value = "inget-sådant-lag";
        search.dispatchEvent(new Event("input", {bubbles:true}));
        fail(countVisible("#table tr") === 0, "Sökning utan träff ska visa noll rader.");
        search.value = "";
        search.dispatchEvent(new Event("input", {bubbles:true}));
        fail(countVisible("#table tr") === 24, "Rensa sökning ska återställa alla 24 lag.");
        tableHeader.click();
        fail(["ascending","descending"].includes(tableHeader.getAttribute("aria-sort")),
          "Tabellsortering ska uppdatera aria-sort.");
        checked += 4;

        // Truppfilter: kontrollera varje position och återställ samtliga spelare.
        for (const button of playerFilters) {
          button.click();
          const filter = button.dataset.filter;
          const expected = filter === "Alla" ? playerCards.length :
            playerCards.filter(card => card.dataset.position === filter).length;
          fail(countVisible("#squad .player") === expected,
            "Truppfilter " + filter + " gav fel antal kort.");
          checked++;
        }
        playerFilters.find(button => button.dataset.filter === "Alla").click();

        // Växla mellan spelarprofiler; stängning får aldrig dölja spelarlistan.
        const card = playerCards[currentIteration % playerCards.length];
        const playerName = card.querySelector("strong")?.textContent.trim();
        card.click();
        fail(playerDialog.open, "Spelarprofilen öppnades inte för " + playerName);
        fail(playerDialogTitle.textContent.trim() === playerName,
          "Fel spelarprofil öppnades för " + playerName);
        fail(playerDialog.querySelectorAll(".profile-grid .profile-metric").length >= 10,
          "Spelarprofilen saknar fält för " + playerName);
        playerDialogClose.click();
        fail(!playerDialog.open, "Spelarprofilen stängdes inte för " + playerName);
        fail(!card.hidden, "Spelarkortet doldes efter profilens stängning: " + playerName);
        checked += 5;

        // Spelarkorten i statistikdelen ska öppna motsvarande huvudprofil.
        if (currentIteration % 20 === 0) {
          const statCard = document.querySelector("#player-cards .player-stat-card");
          fail(Boolean(statCard), "Statistikkorten saknas.");
          const expectedName = statCard.querySelector("strong")?.textContent.trim();
          statCard.click();
          fail(playerDialog.open && playerDialogTitle.textContent.trim() === expectedName,
            "Statistikkortet öppnade inte rätt spelarprofil.");
          playerDialogClose.click();
          checked += 2;
        }

        // Kalendern ska kunna bläddra fram och tillbaka utan att tappa månad.
        const monthBefore = calendarMonth.textContent;
        calendarNext.click();
        fail(calendarMonth.textContent !== monthBefore, "Nästa månad ändrade inte kalendern.");
        if (currentIteration % 10 === 0) {
          const matchDay = calendarGrid.querySelector(".calendar-day.has-match");
          fail(Boolean(matchDay), "Kalendern saknar matchdag i januari.");
          matchDay.click();
          fail(document.querySelectorAll("#calendar-events-list .calendar-event").length > 0,
            "Vald matchdag visar inga matcher.");
        }
        calendarPrev.click();
        fail(calendarMonth.textContent === monthBefore, "Föregående månad återställde inte kalendern.");
        checked += currentIteration % 10 === 0 ? 3 : 2;

        // Startelvan: fyra formationer, välj spelare, byt spelare på samma plats och rensa.
        const formation = formations[currentIteration % formations.length];
        lineupFormation.value = formation;
        lineupFormation.dispatchEvent(new Event("change", {bubbles:true}));
        fail(lineupFormation.value === formation, "Formation " + formation + " kunde inte väljas.");
        fail(lineupRows.querySelectorAll("[data-slot]").length === 11,
          "Formation " + formation + " ska ha elva positioner.");

        const firstPlayer = lineupPool.querySelector(".lineup-player");
        fail(Boolean(firstPlayer), "Spelarlistan för startelvan är tom.");
        firstPlayer.click();
        lineupRows.querySelector('[data-slot="0"]').click();
        fail(lineupCount.textContent.startsWith("1 av 11"), "Första spelaren lades inte till.");

        const replacement = lineupPool.querySelector(".lineup-player");
        fail(Boolean(replacement), "Det ska finnas en ersättningsspelare kvar.");
        const replacementName = replacement.querySelector("strong")?.textContent.trim();
        replacement.click();
        lineupRows.querySelector('[data-slot="0"]').click();
        fail(lineupCount.textContent.startsWith("1 av 11"),
          "Byte av spelare på samma position ska inte skapa en dubbelplacering.");
        fail(lineupRows.querySelector('[data-slot="0"]')?.textContent.includes(replacementName),
          "Den nya spelaren ska visas på vald position.");
        lineupClear.click();
        fail(lineupCount.textContent.startsWith("0 av 11"), "Rensa elvan ska tömma planen.");
        checked += 7;

        // Matchcenter: upprepade öppningar/stängningar och korrekt fokusstatus.
        if (matchcenterGroup && !matchcenterGroup.open) matchcenterGroup.querySelector("summary").click();
        matchcenterOpen.click();
        fail(!matchcenterView.hidden, "Matchcenter öppnades inte.");
        fail(matchcenterOpen.getAttribute("aria-expanded") === "true",
          "Matchcenterknappen ska ange aria-expanded=true.");
        fail(document.body.classList.contains("matchcenter-active"),
          "Matchcenter ska markera body som aktiv.");
        if (currentIteration % 2 === 0) matchcenterClose.click();
        else document.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true}));
        fail(matchcenterView.hidden, "Matchcenter stängdes inte.");
        fail(matchcenterOpen.getAttribute("aria-expanded") === "false",
          "Matchcenterknappen ska ange aria-expanded=false.");
        fail(!document.body.classList.contains("matchcenter-active"),
          "Matchcenter ska ta bort aktiv body-klass vid stängning.");
        checked += 6;

        // Mobilmenyn och matchlistans expandering ska kunna växlas utan att fastna.
        menu.click();
        fail(nav.classList.contains("open") && menu.getAttribute("aria-expanded") === "true",
          "Mobilmenyn öppnades inte.");
        menu.click();
        fail(!nav.classList.contains("open") && menu.getAttribute("aria-expanded") === "false",
          "Mobilmenyn stängdes inte.");
        fixturesToggle.click();
        fail(fixturesToggle.getAttribute("aria-expanded") === "true",
          "Visa alla matcher öppnade inte listan.");
        fixturesToggle.click();
        fail(fixturesToggle.getAttribute("aria-expanded") === "false",
          "Visa färre matcher stängde inte listan.");
        checked += 4;

        if (currentIteration % 50 === 0 && printButton) {
          window.__printCalls = 0;
          window.print = () => { window.__printCalls += 1; };
          printButton.click();
          fail(window.__printCalls === 1, "Skriv ut-knappen ska anropa utskriftsfunktionen.");
          checked++;
        }
      }

      return {iterations, checked};
    }, ITERATIONS);

    assert.equal(cycleResult.iterations, ITERATIONS,
      "Stressprovet ska genomföra exakt 1 000 fullständiga varv.");
    assert.ok(cycleResult.checked >= 30000,
      "Stressprovet ska utföra minst 30 000 separata tillståndskontroller.");
    assert.deepEqual(pageErrors, [], "Sidan får inte kasta ohanterade JavaScript-fel.");
    assert.deepEqual(stokeConsoleErrors, [],
      "Sidan får inte fånga och dölja initieringsfel: " + stokeConsoleErrors.join(" | "));

    // Kontrollera att startelvan överlever en riktig omladdning.
    await page.evaluate(() => {
      const pool = document.querySelector("#lineup-player-pool .lineup-player");
      pool.click();
      document.querySelector('#lineup-rows [data-slot="0"]').click();
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() =>
      document.querySelectorAll("#lineup-player-pool .lineup-player").length === 30
    );
    assert.equal(await page.locator("#lineup-count").innerText(), "1 av 11 spelare valda",
      "Sparad startelva ska överleva sidomladdning.");
    assert.ok(await page.locator('#lineup-rows [data-slot="0"].is-filled').count(),
      "Spelarens position ska återställas efter omladdning.");

    // Kontrollera att gratis-tipset finns kvar efter omladdning.
    await page.locator("#nav .nav-group summary").first().click();
    await page.locator("#matchcenter-open").click();
    await page.waitForFunction(() => document.querySelector("#matchcenter-list .mc-saved"));
    assert.match(await page.locator("#matchcenter-list .mc-saved").first().innerText(), /2–1/,
      "Sparat gratistips ska finnas kvar efter omladdning.");
    await page.locator("#matchcenter-close").click();

    assert.equal(await page.locator("#squad .player:visible").count(), 31,
      "Alla spelarkort ska vara synliga när testet är klart.");
    assert.equal(await page.locator("#player-dialog").evaluate(element => element.open), false,
      "Ingen spelarprofil får lämnas öppen.");
    assert.equal(await page.locator("#matchcenter-view").evaluate(element => element.hidden), true,
      "Matchcenter får inte lämnas öppet.");
    assert.deepEqual(pageErrors, [], "Inga JavaScript-fel får uppstå före avslut.");

    console.log(
      "FULL-SITE STRESS OK: " + cycleResult.iterations +
      " integrerade varv, " + cycleResult.checked +
      " tillståndskontroller, Firefox, alla huvudfunktioner och omladdningspersistens."
    );
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
