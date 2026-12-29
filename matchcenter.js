(() => {
  "use strict";
  const SOURCE_URL = "https://raw.githubusercontent.com/openfootball/football.json/master/2026-27/en.2.json";
  const STORAGE_KEY = "stoke-match-predictions-v1";
  const POLL_MS = 5 * 60 * 1000;
  const MONTHS = {jan:0,feb:1,mar:2,apr:3,maj:4,may:4,jun:5,jul:6,aug:7,sep:8,okt:9,oct:9,nov:10,dec:11};
  let fetchInFlight = false;

  function isStokeTeam(name) {
    return typeof name === "string" && name.trim().toLowerCase().startsWith("stoke city");
  }
  function validScore(value) {
    return Array.isArray(value) && value.length === 2 &&
      value.every(number => Number.isInteger(number) && number >= 0);
  }
  function finalScore(match) {
    const score = match && match.score;
    if (!score || Array.isArray(score) || !validScore(score.ft)) return null;
    return score.ft.slice();
  }
  function halfTimeScore(match) {
    const score = match && match.score;
    if (!score || Array.isArray(score) || finalScore(match) || !validScore(score.ht)) return null;
    return score.ht.slice();
  }
  function predictionPoints(prediction, result) {
    if (!validScore(prediction) || !validScore(result)) return null;
    if (prediction[0] === result[0] && prediction[1] === result[1]) return 3;
    const predictedOutcome = Math.sign(prediction[0] - prediction[1]);
    const actualOutcome = Math.sign(result[0] - result[1]);
    return predictedOutcome === actualOutcome ? 1 : 0;
  }
  function swedishTimestamp(year, month, day, hour, minute) {
    const utcGuess = Date.UTC(year, month, day, hour, minute);
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Stockholm", year:"numeric", month:"2-digit", day:"2-digit",
      hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23"
    }).formatToParts(new Date(utcGuess));
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    const representedAsUtc = Date.UTC(+values.year, +values.month-1, +values.day,
      +values.hour, +values.minute, +values.second);
    return utcGuess - (representedAsUtc - utcGuess);
  }
  function kickoffTimestamp(match) {
    if (!match || typeof match.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(match.date) ||
        typeof match.time !== "string" || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(match.time)) return null;
    const [year, month, day] = match.date.split("-").map(Number);
    const [hour, minute] = match.time.split(":").map(Number);
    return swedishTimestamp(year, month-1, day, hour, minute);
  }
  function stockholmDateKey(now=Date.now()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone:"Europe/Stockholm", year:"numeric", month:"2-digit", day:"2-digit"
    }).formatToParts(new Date(now));
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return values.year + "-" + values.month + "-" + values.day;
  }
  function isUpcomingMatch(match, now=Date.now()) {
    if (!match || typeof match.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(match.date) || match.date < stockholmDateKey(now)) return false;
    const kickoff = kickoffTimestamp(match);
    return kickoff === null ? true : kickoff > now;
  }
  function mergeMatchData(primary, supplement) {
    const merged = (Array.isArray(primary) ? primary : []).map(match => ({...match}));
    const normalizeTeam = name => String(name || "").toLowerCase()
      .replace(/\s+(fc|afc)$/i, "").replace(/[^a-z0-9]/g, "");
    for (const extra of (Array.isArray(supplement) ? supplement : [])) {
      if (!extra || !extra.date || !extra.team1 || !extra.team2) continue;
      const home = normalizeTeam(extra.team1), away = normalizeTeam(extra.team2);
      const existing = merged.find(match =>
        normalizeTeam(match.team1) === home && normalizeTeam(match.team2) === away);
      if (existing) {
        if (extra.date) existing.date = extra.date;
        if (extra.time && /^([01]?\d|2[0-3]):[0-5]\d$/.test(extra.time)) existing.time = extra.time;
        if (!finalScore(existing) && finalScore(extra)) existing.score = extra.score;
      } else {
        merged.push({...extra});
      }
    }
    return merged.sort((a,b) => {
      const key = match => String(match.date || "") + "T" +
        (typeof match.time === "string" && /^([01]?\d|2[0-3]):[0-5]\d$/.test(match.time) ? match.time.padStart(5,"0") : "99:99");
      return key(a).localeCompare(key(b));
    });
  }
  function matchKey(match) {
    return [match.date, match.team1, match.team2].join("|");
  }
  function canPredict(match, now=Date.now()) {
    const kickoff = kickoffTimestamp(match);
    return kickoff !== null && now < kickoff && !finalScore(match);
  }
  function displayDate(match) {
    const date = new Date(match.date + "T12:00:00Z");
    return new Intl.DateTimeFormat("sv-SE", {timeZone:"Europe/Stockholm",day:"numeric",month:"short",year:"numeric"}).format(date);
  }
  function displayKickoff(match) {
    if (!match.time || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(match.time)) return "Avsparkstid ej bekräftad";
    const timestamp = kickoffTimestamp(match);
    return new Intl.DateTimeFormat("sv-SE", {timeZone:"Europe/Stockholm",hour:"2-digit",minute:"2-digit"}).format(new Date(timestamp)) + " svensk tid";
  }
  function safeStorage() {
    try { return window.localStorage; }
    catch (_) { return null; }
  }
  function loadPredictions(storage) {
    try {
      const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || "{}");
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (_) { return {}; }
  }
  function savePrediction(storage, match, home, away, now=Date.now()) {
    if (!canPredict(match, now)) return {ok:false, reason:"Tipset är låst eftersom matchen har startat eller saknar giltig avsparkstid."};
    if (!Number.isInteger(home) || !Number.isInteger(away) || home < 0 || away < 0 || home > 20 || away > 20) {
      return {ok:false, reason:"Ange mål mellan 0 och 20 för båda lagen."};
    }
    const predictions = loadPredictions(storage);
    predictions[matchKey(match)] = {home, away, savedAt:new Date(now).toISOString()};
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(predictions));
      return {ok:true, prediction:predictions[matchKey(match)]};
    } catch (_) {
      return {ok:false, reason:"Webbläsaren kunde inte spara tipset. Kontrollera att lokal lagring är tillåten."};
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function renderMatch(match, predictions, now) {
    const card = el("article", "mc-match");
    const header = el("div", "mc-match-head");
    header.append(el("span", "mc-date", displayDate(match)), el("span", "mc-venue", isStokeTeam(match.team1) ? "Hemma" : "Borta"));
    card.append(header);
    const teams = el("div", "mc-teams");
    const home = el("strong", "mc-team", match.team1.replace(/ FC$/, "").replace(/ AFC$/, ""));
    const away = el("strong", "mc-team", match.team2.replace(/ FC$/, "").replace(/ AFC$/, ""));
    const score = finalScore(match);
    const half = halfTimeScore(match);
    const scoreNode = el("span", "mc-score", score ? score[0] + "–" + score[1] : half ? half[0] + "–" + half[1] : "VS");
    teams.append(home, scoreNode, away);
    card.append(teams);
    const kickoff = kickoffTimestamp(match);
    let status;
    if (score) status = "Slutresultat · verifierat i matchkällan";
    else if (half) status = "Delresultat rapporterat · matchstatus ej bekräftad";
    else if (kickoff !== null && now >= kickoff && now - kickoff < 6*60*60*1000) status = "Avspark passerad · väntar på verifierad uppdatering";
    else if (kickoff !== null && now >= kickoff) status = "Resultat saknas i den anslutna källan";
    else status = displayKickoff(match);
    card.append(el("p", "mc-status", status));

    const key = matchKey(match);
    const saved = predictions[key];
    const prediction = el("div", "mc-prediction");
    prediction.append(el("div", "mc-prediction-title", "Tippa resultatet"));
    if (saved) {
      prediction.append(el("p", "mc-saved", "Ditt tips: " + saved.home + "–" + saved.away));
      if (score) {
        const points = predictionPoints([saved.home,saved.away], score);
        prediction.append(el("p", "mc-points", points + " poäng · " + (points===3 ? "Exakt resultat!" : points===1 ? "Rätt tecken!" : "Inte den här gången.")));
      } else {
        prediction.append(el("p", "mc-hint", "Tipset är sparat på den här enheten."));
      }
    } else if (canPredict(match, now)) {
      const form = el("form", "mc-tip-form");
      const homeLabel = el("label", "", match.team1.replace(/ FC$/, "").replace(/ AFC$/, ""));
      const homeInput = el("input", "mc-goals");
      homeInput.type = "number"; homeInput.min = "0"; homeInput.max = "20"; homeInput.step = "1";
      homeInput.inputMode = "numeric"; homeInput.required = true; homeInput.setAttribute("aria-label","Mål för hemmalaget");
      const awayLabel = el("label", "", match.team2.replace(/ FC$/, "").replace(/ AFC$/, ""));
      const awayInput = el("input", "mc-goals");
      awayInput.type = "number"; awayInput.min = "0"; awayInput.max = "20"; awayInput.step = "1";
      awayInput.inputMode = "numeric"; awayInput.required = true; awayInput.setAttribute("aria-label","Mål för bortalaget");
      const button = el("button", "mc-save", "Spara tips");
      button.type = "submit";
      homeLabel.append(homeInput); awayLabel.append(awayInput);
      form.append(homeLabel, awayLabel, button);
      const feedback = el("p", "mc-feedback");
      form.addEventListener("submit", event => {
        event.preventDefault();
        const result = savePrediction(safeStorage(), match, Number(homeInput.value), Number(awayInput.value));
        if (!result.ok) { feedback.textContent = result.reason; return; }
        renderAll(window.__STOKE_MATCHES__ || [], window.__STOKE_LAST_UPDATE__ || null);
      });
      prediction.append(form, feedback);
    } else {
      prediction.append(el("p", "mc-hint", kickoffTimestamp(match) === null ? "Tipset öppnar när en bekräftad avsparkstid finns." : "Tippningen är stängd efter avspark."));
    }
    card.append(prediction);
    return card;
  }
  function renderAll(matches, updatedAt) {
    const root = document.getElementById("matchcenter-list");
    const live = document.getElementById("matchcenter-live");
    const meta = document.getElementById("matchcenter-meta");
    if (!root || !live || !meta) return;
    const now = Date.now();
    const stoke = matches.filter(match => isStokeTeam(match.team1) || isStokeTeam(match.team2));
    const ordered = stoke.slice().sort((a,b) => {
      const key = match => match.date + "T" + (typeof match.time === "string" && /^([01]?\d|2[0-3]):[0-5]\d$/.test(match.time) ? match.time.padStart(5,"0") : "99:99");
      return key(a).localeCompare(key(b));
    });
    const current = ordered.find(match => {
      const kick = kickoffTimestamp(match);
      return kick !== null && kick <= now && now-kick <= 6*60*60*1000 && !finalScore(match);
    });
    const upcoming = ordered.filter(match => isUpcomingMatch(match, now) && !finalScore(match)).slice(0,6);
    const recent = ordered.filter(match => finalScore(match) && match.date <= stockholmDateKey(now)).slice(-8).reverse();
    const focus = current || upcoming[0] || recent[0];
    live.replaceChildren();
    if (focus) {
      const box = el("div", "mc-live-card");
      box.append(el("div", "mc-live-kicker", current ? "MATCHBEVAKNING" : finalScore(focus) ? "SENASTE VERIFIERADE RESULTAT" : "NÄSTA MATCH"));
      const line = el("div", "mc-live-score");
      const result = finalScore(focus);
      const partial = halfTimeScore(focus);
      line.append(el("strong", "", focus.team1.replace(/ FC$/, "").replace(/ AFC$/, "")),
        el("b", "", result ? result[0] + "–" + result[1] : partial ? partial[0] + "–" + partial[1] + " (HT)" : "– : –"),
        el("strong", "", focus.team2.replace(/ FC$/, "").replace(/ AFC$/, "")));
      box.append(line);
      const state = current && partial ? "Halvtidsresultat rapporterat. Matchstatus och övriga händelser är inte tillgängliga i den här datakällan." : current ? "Avspark har passerat. Matchkällan kontrolleras automatiskt var femte minut; resultat och händelser visas först när de publiceras." :
        result ? "Slutresultat från OpenFootball. Händelsedata som inte finns i källan visas inte." :
        displayDate(focus) + " · " + displayKickoff(focus);
      box.append(el("p", "mc-live-note", state));
      live.append(box);
    } else {
      live.append(el("p", "mc-empty", "Inga Stoke-matcher hittades i den anslutna matchkällan."));
    }
    const predictions = loadPredictions(safeStorage());
    const shown = [...recent, ...upcoming];
    root.replaceChildren();
    if (!shown.length) root.append(el("p", "mc-empty", "Matchlistan är tom just nu."));
    shown.forEach(match => root.append(renderMatch(match, predictions, now)));
    const time = updatedAt ? new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Stockholm",hour:"2-digit",minute:"2-digit",day:"numeric",month:"short"}) .format(updatedAt) : "inte hämtad ännu";
    meta.textContent = "Matchdata senast kontrollerad: " + time + " · Källor: OpenFootball och kompletterade verifierade resultat. Uppdateras automatiskt var femte minut när sidan är öppen.";
  }
  async function fetchMatches() {
    const status = document.getElementById("matchcenter-connection");
    const button = document.getElementById("matchcenter-refresh");
    if (document.hidden || fetchInFlight) return;
    fetchInFlight = true;
    if (button) button.disabled = true;
    if (status) status.textContent = "Hämtar senaste publicerade matchdata …";
    try {
      const response = await fetch(SOURCE_URL + "?refresh=" + Date.now(), {cache:"no-store", headers:{"Accept":"application/json"}});
      if (!response.ok) throw new Error("HTTP " + response.status);
      const payload = await response.json();
      if (!payload || !Array.isArray(payload.matches) || !payload.matches.length) throw new Error("Matchkällan saknar matcher.");
      const stoke = mergeMatchData(payload.matches, window.STOKE_MATCH_SUPPLEMENT || []).filter(match => (isStokeTeam(match.team1) || isStokeTeam(match.team2)) &&
        typeof match.date === "string" && typeof match.team1 === "string" && typeof match.team2 === "string");
      if (!stoke.length) throw new Error("Kunde inte hitta Stoke City i matchkällan.");
      window.__STOKE_MATCHES__ = stoke;
      window.__STOKE_LAST_UPDATE__ = new Date();
      renderAll(stoke, window.__STOKE_LAST_UPDATE__);
      document.dispatchEvent(new CustomEvent("stoke:matches-updated", {detail:{matches:stoke, updatedAt:window.__STOKE_LAST_UPDATE__}}));
      if (status) status.textContent = "Ansluten · inga livehändelser hittas påhittade; endast publicerad matchdata visas.";
    } catch (error) {
      if (status) status.textContent = "Kunde inte hämta ny matchdata just nu. Visar senast tillgängliga matchlista om sådan finns. " + (error && error.message ? error.message : "");
      const fallback = window.__STOKE_MATCHES__ || window.STOKE_MATCH_SUPPLEMENT || [];\n      if (fallback.length) { window.__STOKE_MATCHES__ = fallback; renderAll(fallback, window.__STOKE_LAST_UPDATE__ || null); document.dispatchEvent(new CustomEvent("stoke:matches-updated", {detail:{matches:fallback, updatedAt:window.__STOKE_LAST_UPDATE__ || null}})); }
    } finally {
      fetchInFlight = false;
      if (button) button.disabled = false;
    }
  }
  function init() {
    const root = document.getElementById("matchcenter-list");
    const view = document.getElementById("matchcenter-view");
    const openButton = document.getElementById("matchcenter-open");
    const closeButton = document.getElementById("matchcenter-close");
    if (!root || !view || !openButton || !closeButton) return;
    let pollTimer = null;
    let hasLoaded = false;
    let previousScrollY = 0;
    const isOpen = () => !view.hidden;
    const startWatching = () => {
      if (pollTimer !== null) return;
      if (!hasLoaded || !window.__STOKE_MATCHES__) fetchMatches();
      hasLoaded = true;
      pollTimer = window.setInterval(() => { if (isOpen()) fetchMatches(); }, POLL_MS);
    };
    const stopWatching = () => {
      if (pollTimer !== null) window.clearInterval(pollTimer);
      pollTimer = null;
    };
    const openView = () => {
      if (isOpen()) return;
      previousScrollY = window.scrollY || window.pageYOffset || 0;
      view.hidden = false;
      view.classList.add("is-open");
      document.body.classList.add("matchcenter-active");
      openButton.setAttribute("aria-expanded", "true");
      document.getElementById("nav")?.classList.remove("open");
      closeButton.focus();
      startWatching();
    };
    const closeView = () => {
      if (!isOpen()) return;
      view.classList.remove("is-open");
      view.hidden = true;
      document.body.classList.remove("matchcenter-active");
      openButton.setAttribute("aria-expanded", "false");
      stopWatching();
      window.scrollTo(0, previousScrollY);
      openButton.focus();
    };
    document.addEventListener("click", event => {
      if (event.target.closest && event.target.closest("#matchcenter-open")) {
        event.preventDefault();
        openView();
      } else if (event.target.closest && event.target.closest("#matchcenter-close")) {
        event.preventDefault();
        closeView();
      }
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && isOpen()) {
        event.preventDefault();
        closeView();
      }
      if (event.key === "Tab" && isOpen()) {
        const focusable = Array.from(view.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter(element => !element.hidden);
        if (!focusable.length) { event.preventDefault(); view.focus(); return; }
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
    document.getElementById("matchcenter-refresh")?.addEventListener("click", fetchMatches);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && isOpen()) fetchMatches();
    });
    openButton.setAttribute("aria-expanded", "false");
  }

  const api = {isStokeTeam, validScore, finalScore, halfTimeScore, predictionPoints, kickoffTimestamp, isUpcomingMatch, matchKey, canPredict, savePrediction, loadPredictions, mergeMatchData};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }
})();