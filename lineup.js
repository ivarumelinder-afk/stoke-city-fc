(() => {
  "use strict";
  const STORAGE_KEY = "stoke-dream-lineup-v1";
  const FORMATIONS = {
    "433": [["MV"], ["HB", "MB", "MB", "VB"], ["CM", "CM", "CM"], ["HY", "ANF", "VY"]],
    "4231": [["MV"], ["HB", "MB", "MB", "VB"], ["CDM", "CDM"], ["HY", "CAM", "VY"], ["ANF"]],
    "352": [["MV"], ["MB", "MB", "MB"], ["HB", "CM", "CM", "CM", "VB"], ["ANF", "ANF"]],
    "442": [["MV"], ["HB", "MB", "MB", "VB"], ["HY", "CM", "CM", "VY"], ["ANF", "ANF"]]
  };
  function assignPlayer(assignments, slotIndex, playerId) {
    const next = {...assignments};
    Object.keys(next).forEach(key => { if (next[key] === playerId) delete next[key]; });
    if (playerId) next[String(slotIndex)] = playerId;
    else delete next[String(slotIndex)];
    return next;
  }
  function validAssignments(assignments, players, slotCount) {
    if (!assignments || typeof assignments !== "object" || Array.isArray(assignments)) return {};
    const validIds = new Set(players.map(player => player.id));
    const used = new Set();
    const clean = {};
    Object.entries(assignments).forEach(([slot, id]) => {
      const index = Number(slot);
      if (!Number.isInteger(index) || index < 0 || index >= slotCount || !validIds.has(id) || used.has(id)) return;
      clean[String(index)] = id;
      used.add(id);
    });
    return clean;
  }
  function availablePlayers(players, assignments) {
    const used = new Set(Object.values(assignments));
    return players.filter(player => !used.has(player.id));
  }
  function init() {
    const squad = document.getElementById("squad");
    const rowsRoot = document.getElementById("lineup-rows");
    const poolRoot = document.getElementById("lineup-player-pool");
    const formationSelect = document.getElementById("lineup-formation");
    if (!squad || !rowsRoot || !poolRoot || !formationSelect) return;
    const players = Array.from(squad.querySelectorAll(".player")).map(card => {
      const name = card.querySelector("strong")?.textContent.trim();
      const number = card.querySelector(".number")?.textContent.trim() || "—";
      return name ? {id:number + ":" + name, name, number, position:card.dataset.position || "Position saknas"} : null;
    }).filter(Boolean);
    if (!players.length) { poolRoot.textContent = "Spelartruppen kunde inte läsas in."; return; }
    let formation = "433", selectedId = null, assignments = {}, draggedId = null;
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && FORMATIONS[saved.formation]) {
        formation = saved.formation;
        assignments = validAssignments(saved.assignments, players, FORMATIONS[formation].flat().length);
      }
    } catch (_) {
      document.getElementById("lineup-save-note").textContent = "Lokal lagring är blockerad. Du kan ändå bygga en elva medan sidan är öppen.";
    }
    formationSelect.value = formation;
    const playerById = new Map(players.map(player => [player.id, player]));
    const count = document.getElementById("lineup-count");
    const availableCount = document.getElementById("lineup-available-count");
    const saveNote = document.getElementById("lineup-save-note");
    function save() {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({formation, assignments}));
        saveNote.textContent = "Elvan sparas automatiskt i den här webbläsaren.";
      } catch (_) {
        saveNote.textContent = "Webbläsaren tillåter inte lokal lagring – elvan finns kvar tills sidan stängs.";
      }
    }
    function render() {
      const rows = FORMATIONS[formation];
      const flat = rows.flat();
      assignments = validAssignments(assignments, players, flat.length);
      rowsRoot.replaceChildren();
      let index = 0;
      rows.forEach(roles => {
        const row = document.createElement("div");
        row.className = "lineup-row";
        row.style.setProperty("--slot-count", String(roles.length));
        roles.forEach(role => {
          const slotIndex = index++;
          const button = document.createElement("button");
          button.type = "button";
          button.className = "lineup-slot";
          button.dataset.slot = String(slotIndex);
          const id = assignments[String(slotIndex)];
          const player = playerById.get(id);
          button.setAttribute("aria-label", "Position " + role + ", " + (player?.name || "tom"));
          if (player) {
            button.classList.add("is-filled");
            button.draggable = true;
            button.dataset.playerId = id;
            const shirt = document.createElement("span");
            shirt.className = "lineup-shirt";
            shirt.textContent = player.number;
            const name = document.createElement("strong");
            name.textContent = player.name;
            const label = document.createElement("small");
            label.textContent = role + " · " + player.position;
            button.append(shirt, name, label);
          } else {
            const empty = document.createElement("span");
            empty.className = "lineup-empty";
            empty.textContent = "+";
            const label = document.createElement("small");
            label.textContent = role;
            button.append(empty, label);
          }
          row.append(button);
        });
        rowsRoot.append(row);
      });
      poolRoot.replaceChildren();
      availablePlayers(players, assignments).forEach(player => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "lineup-player" + (selectedId === player.id ? " is-selected" : "");
        button.dataset.playerId = player.id;
        button.draggable = true;
        button.setAttribute("aria-pressed", selectedId === player.id ? "true" : "false");
        const number = document.createElement("span");
        number.className = "lineup-pool-number";
        number.textContent = player.number;
        const details = document.createElement("span");
        details.className = "lineup-pool-details";
        const name = document.createElement("strong");
        name.textContent = player.name;
        const position = document.createElement("small");
        position.textContent = player.position;
        details.append(name, position);
        button.append(number, details);
        poolRoot.append(button);
      });
      count.textContent = Object.keys(assignments).length + " av 11 spelare valda";
      availableCount.textContent = availablePlayers(players, assignments).length + " tillgängliga";
      if (selectedId && !playerById.has(selectedId)) selectedId = null;
    }
    function place(slotIndex, playerId) {
      const slotCount = FORMATIONS[formation].flat().length;
      if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= slotCount) return;
      if (playerId && !playerById.has(playerId)) return;
      assignments = assignPlayer(assignments, slotIndex, playerId);
      selectedId = null;
      render();
      save();
    }
    poolRoot.addEventListener("click", event => {
      const button = event.target.closest("[data-player-id]");
      if (!button) return;
      selectedId = selectedId === button.dataset.playerId ? null : button.dataset.playerId;
      render();
    });
    rowsRoot.addEventListener("click", event => {
      const slot = event.target.closest("[data-slot]");
      if (!slot) return;
      const slotIndex = Number(slot.dataset.slot);
      if (selectedId) place(slotIndex, selectedId);
      else if (slot.dataset.playerId) place(slotIndex, null);
    });
    const dragStart = event => {
      const source = event.target.closest("[data-player-id]");
      if (!source) return;
      draggedId = source.dataset.playerId;
      event.dataTransfer?.setData("text/plain", draggedId);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    };
    poolRoot.addEventListener("dragstart", dragStart);
    rowsRoot.addEventListener("dragstart", dragStart);
    rowsRoot.addEventListener("dragover", event => { if (event.target.closest("[data-slot]")) event.preventDefault(); });
    rowsRoot.addEventListener("drop", event => {
      const slot = event.target.closest("[data-slot]");
      if (!slot) return;
      event.preventDefault();
      const id = event.dataTransfer?.getData("text/plain") || draggedId;
      if (id) place(Number(slot.dataset.slot), id);
      draggedId = null;
    });
    poolRoot.addEventListener("dragover", event => { if (event.target.closest("[data-player-id]")) event.preventDefault(); });
    poolRoot.addEventListener("drop", event => {
      event.preventDefault();
      const id = event.dataTransfer?.getData("text/plain") || draggedId;
      if (id) {
        Object.keys(assignments).forEach(key => { if (assignments[key] === id) delete assignments[key]; });
        selectedId = null;
        render();
        save();
      }
      draggedId = null;
    });
    formationSelect.addEventListener("change", () => {
      const next = formationSelect.value;
      if (!FORMATIONS[next]) return;
      if (Object.keys(assignments).length && !window.confirm("Byta formation och börja om med en tom plan?")) {
        formationSelect.value = formation;
        return;
      }
      formation = next;
      assignments = {};
      selectedId = null;
      render();
      save();
    });
    document.getElementById("lineup-clear")?.addEventListener("click", () => {
      assignments = {};
      selectedId = null;
      render();
      save();
    });
    document.getElementById("lineup-print")?.addEventListener("click", () => window.print());
    render();
  }
  if (typeof module !== "undefined" && module.exports) module.exports = {FORMATIONS, assignPlayer, validAssignments, availablePlayers};
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }
})();