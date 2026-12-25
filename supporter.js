(() => {
  "use strict";
  const $ = (selector, root=document) => root.querySelector(selector);
  const $$ = (selector, root=document) => Array.from(root.querySelectorAll(selector));

  function londonTimestamp(year, month, day, hour, minute) {
    const utcGuess = Date.UTC(year, month, day, hour, minute);
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London", year:"numeric", month:"2-digit", day:"2-digit",
      hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23"
    }).formatToParts(new Date(utcGuess));
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    const representedAsUtc = Date.UTC(+values.year, +values.month-1, +values.day,
      +values.hour, +values.minute, +values.second);
    return utcGuess - (representedAsUtc - utcGuess);
  }

  function findNextFixture() {
    const monthMap = {jan:0,feb:1,mar:2,apr:3,maj:4,may:4,jun:5,jul:6,aug:7,sep:8,okt:9,oct:9,nov:10,dec:11};
    const now = Date.now();
    return $$(".fixture").map(card => {
      const dateText = $(".date", card)?.childNodes[0]?.textContent?.trim() || "";
      const match = dateText.match(/(\d{1,2})\s+([a-zåäö]+)\s+(\d{4})/i);
      const timeText = $("small", card)?.textContent?.trim() || "";
      const time = timeText.match(/(\d{1,2}):(\d{2})/);
      const teams = $$(".teams div", card).map(node => node.textContent.trim());
      if (!match || !time || teams.length < 2) return null;
      const month = monthMap[match[2].toLowerCase()];
      if (month === undefined) return null;
      const timestamp = londonTimestamp(+match[3], month, +match[1], +time[1], +time[2]);
      return {card, timestamp, home:teams[0], away:teams[1], date:dateText, time:timeText};
    }).filter(Boolean).filter(match => match.timestamp > now).sort((a,b) => a.timestamp-b.timestamp)[0] || null;
  }

  function renderNextMatch() {
    const target = $("#next-match-card");
    if (!target) return;
    const match = findNextFixture();
    if (!match) {
      target.innerHTML = '<div><div class="match-label">Nästa match</div><h3>Inget kommande matchdatum hittades</h3><p class="match-meta">Matchlistan saknar en framtida match med giltig avsparkstid.</p></div>';
      return;
    }
    const home = document.createElement("strong"); home.textContent = match.home;
    const away = document.createElement("strong"); away.textContent = match.away;
    const left = document.createElement("div"); left.className = "next-match-teams";
    const vs = document.createElement("span"); vs.className = "match-vs"; vs.textContent = "MOT";
    left.append(home, vs, away);
    const details = document.createElement("div");
    details.innerHTML = '<div class="match-label">Nästa match · Championship</div>';
    details.append(left);
    const meta = document.createElement("div"); meta.className = "match-meta";
    meta.textContent = match.date + " · " + match.time + " · " + (match.card.querySelector(".venue")?.textContent || "");
    details.append(meta);
    const clock = document.createElement("div"); clock.className = "countdown"; clock.id = "match-countdown";
    [["days","Dagar"],["hours","Timmar"],["minutes","Min"],["seconds","Sek"]].forEach(([id,label]) => {
      const cell=document.createElement("div"), value=document.createElement("strong"), caption=document.createElement("span");
      value.id="count-"+id; value.textContent="—"; caption.textContent=label; cell.append(value,caption); clock.append(cell);
    });
    target.replaceChildren(details,clock);
    const update = () => {
      const diff = match.timestamp - Date.now();
      if (diff <= 0) { $("#match-countdown").innerHTML = '<div style="grid-column:1/-1"><strong>AVSPARK!</strong><span>Matchen har startat – kontrollera livescore för aktuell ställning.</span></div>'; return; }
      const values = {days:Math.floor(diff/86400000),hours:Math.floor(diff%86400000/3600000),minutes:Math.floor(diff%3600000/60000),seconds:Math.floor(diff%60000/1000)};
      Object.entries(values).forEach(([key,value]) => { const node=$("#count-"+key); if(node) node.textContent=String(value).padStart(2,"0"); });
    };
    update(); window.setInterval(update,1000);
  }

  function setupTable() {
    const body = $("#table");
    if (!body) return;
    const rows = () => $$("tr", body);
    rows().forEach(row => {
      const position = Number($("td",row)?.textContent.trim());
      row.classList.remove("zone-promotion","zone-playoff","zone-relegation");
      if (position <= 2) row.classList.add("zone-promotion");
      else if (position <= 6) row.classList.add("zone-playoff");
      else if (position >= 22) row.classList.add("zone-relegation");
    });
    let zone = "all", query = "";
    const apply = () => rows().forEach(row => {
      const pos=Number($("td",row)?.textContent.trim());
      const inZone=zone==="all" || (zone==="promotion" && pos<=2) ||
        (zone==="playoff" && pos>=3 && pos<=6) || (zone==="relegation" && pos>=22) ||
        (zone==="stoke" && row.classList.contains("stoke"));
      row.hidden = !inZone || !row.textContent.toLocaleLowerCase("sv").includes(query);
    });
    $$(".zone-filter").forEach(button => button.addEventListener("click",() => {
      zone=button.dataset.zone || "all";
      $$(".zone-filter").forEach(item => item.classList.toggle("active",item===button));
      apply();
    }));
    const search=$("#table-search");
    if(search) search.addEventListener("input",() => {query=search.value.trim().toLocaleLowerCase("sv");apply();});
    $$("thead th").forEach((header,index) => {
      if(index===1) header.setAttribute("aria-label","Sortera efter klubb");
      header.setAttribute("role","button"); header.setAttribute("tabindex","0");
      const sort=() => {
        const ascending=header.dataset.sort!=="asc";
        $$("thead th").forEach(th=>delete th.dataset.sort);
        header.dataset.sort=ascending?"asc":"desc";
        const sorted=rows().sort((a,b)=>{
          const av=$$("td",a)[index]?.textContent.trim()||"";
          const bv=$$("td",b)[index]?.textContent.trim()||"";
          const an=Number(av),bn=Number(bv);
          const cmp=Number.isFinite(an)&&Number.isFinite(bn)?an-bn:av.localeCompare(bv,"sv");
          return ascending?cmp:-cmp;
        });
        sorted.forEach(row=>body.append(row)); apply();
      };
      header.addEventListener("click",sort);
      header.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();sort();}});
    });
    const legend=document.createElement("div"); legend.className="zone-legend";
    legend.innerHTML='<span><i class="zone-dot promotion"></i>Direktuppflyttning (1–2)</span><span><i class="zone-dot playoff"></i>Playoff (3–6)</span><span><i class="zone-dot relegation"></i>Nedflyttning (22–24)</span>';
    $(".table-tools")?.after(legend);
    apply();
  }

  document.addEventListener("DOMContentLoaded",() => {renderNextMatch();setupTable();});
})();
// Alla interaktiva tillägg startas efter att dokumentet har laddats.
