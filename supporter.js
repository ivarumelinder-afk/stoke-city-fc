(() => {
  "use strict";
  const $ = (selector, root=document) => root.querySelector(selector);
  const $$ = (selector, root=document) => Array.from(root.querySelectorAll(selector));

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
      const timestamp = swedishTimestamp(+match[3], month, +match[1], +time[1], +time[2]);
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

  
  const PLAYER_FACTS = {"Viktor Johansson":["1998-09-14","Stockholm","Rotherham United"],"Ben Johnson":["2000-01-24","Waltham Forest","Ipswich Town"],"Aaron Cresswell":["1989-12-15","Liverpool","West Ham United"],"Ben Pearson":["1995-01-04","Oldham","Bournemouth"],"Luke Graham":["2004-02-11","Perth","Dundee"],"Svante Ingelsson":["1998-06-14","Kalmar","Sheffield Wednesday"],"Jack McGlynn":["2003-07-07","Middle Village","Houston Dynamo"],"Ethan Galbraith":["2001-05-11","Belfast","Swansea City"],"Róbert Boženík":["1999-11-18","Terchová","Boavista"],"Bae Jun-Ho":["2003-08-21","Daegu","Daejeon Hana Citizen"],"Lamine Cissé":["2003-02-15","Créteil","Bastia"],"Justin Devenny":["2003-10-11","Irvine","Crystal Palace"],"Ato Ampah":["2006-04-22","Accra","Chelsea"],"George Hirst":["1999-02-15","Sheffield","Ipswich Town"],"Ben Wilmot":["1999-11-04","Stevenage","Watford"],"Eric Bocat":["1999-07-16","Paris","Sint-Truiden"],"Bosun Lawal":["2003-05-30","Dublin","Celtic"],"Tomáš Rigo":["2002-07-03","Poprad","Baník Ostrava"],"Sam Gallagher":["1995-09-15","Crediton","Blackburn Rovers"],"Luca Bombino":["2006-07-10","Saugus","San Diego FC"],"Junior Tchamadeu":["2003-12-22","Redbridge","Colchester United"],"Ben Gibson":["1993-01-15","Nunthorpe","Norwich City"],"Josh Griffiths":["2001-09-05","Hereford","West Bromwich Albion"],"Djibril Soumaré":["2003-01-07","Dakar","Sporting Braga"],"Frank Fielding":["1988-04-04","Blackburn","Millwall"],"Maksym Talovierov":["2000-06-28","Nalchik","Plymouth Argyle"],"Million Manhoef":["2002-01-03","Beemster","Vitesse"],"Freddie Anderson":["2006-10-13","","Manchester City"],"Caleb Clothier":["2007-07-26","","Zürich"],"Laurence Giani":["2008-03-11","","Uppgift saknas"],"Tyler Martin":["2007-12-25","","Liverpool"]};
  function playerAge(dob) {
    if (!dob) return "";
    const [year, month, day] = dob.split("-").map(Number);
    const now = new Date();
    let age = now.getFullYear() - year;
    if (now.getMonth()+1 < month || (now.getMonth()+1 === month && now.getDate() < day)) age--;
    return String(age);
  }
  function setupPlayerProfiles() {
    const squad = $("#squad"), dialog = $("#player-dialog");
    const title = $("#player-dialog-title"), body = $("#player-dialog-body");
    if (!squad || !dialog || !title || !body) return;
    const openProfile = card => {
      const name = $("strong", card)?.textContent.trim() || "";
      const number = $(".number", card)?.textContent.trim() || "—";
      const position = card.dataset.position || "Position saknas";
      const facts = PLAYER_FACTS[name] || [];
      title.textContent = name;
      body.replaceChildren();
      const fields = [
        ["Tröjnummer", number], ["Position", position], ["Född", facts[0] || ""],
        ["Ålder", playerAge(facts[0])], ["Födelseort", facts[1] || ""],
        ["Tidigare klubb", facts[2] || ""]
      ];
      fields.filter(([, value]) => value).forEach(([label, value]) => {
        const row = document.createElement("p");
        const strong = document.createElement("strong");
        strong.textContent = label + ": ";
        row.append(strong, document.createTextNode(value));
        body.append(row);
      });
      const note = document.createElement("p");
      note.className = "profile-note";
      note.textContent = "Faktauppgifter från offentliga truppregister. Spelaruppgifter kan ändras under säsongen.";
      body.append(note);
      const source = document.createElement("a");
      source.href = "https://www.stokecityfc.com/teams/";
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      source.textContent = "Kontrollera spelartruppen hos Stoke City";
      body.append(source);
      const register = document.createElement("a");
      register.href = "https://www.footballsquads.co.uk/eng/2026-2027/flcham/stoke.htm";
      register.target = "_blank";
      register.rel = "noopener noreferrer";
      register.textContent = "Födelsedata och tidigare klubb · FootballSquads";
      body.append(register);
      dialog.showModal();
    };
    squad.addEventListener("click", event => {
      const card = event.target.closest(".player");
      if (card) openProfile(card);
    });
    squad.addEventListener("keydown", event => {
      const card = event.target.closest(".player");
      if (card && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        openProfile(card);
      }
    });
    $("#player-dialog-close")?.addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", event => {
      if (event.target === dialog) dialog.close();
    });
  }

  document.addEventListener("DOMContentLoaded",() => {renderNextMatch();setupTable();setupPlayerProfiles();});
})();
// Alla interaktiva tillägg startas efter att dokumentet har laddats.
