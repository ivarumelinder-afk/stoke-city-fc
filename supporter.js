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

  let nextMatchTimer = null;
  function renderNextMatch() {
    if (nextMatchTimer !== null) {
      window.clearInterval(nextMatchTimer);
      nextMatchTimer = null;
    }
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
      if (diff <= 0) {
        const countdown = $("#match-countdown");
        if (countdown) countdown.innerHTML = '<div style="grid-column:1/-1"><strong>AVSPARK!</strong><span>Matchen har startat – kontrollera livescore för aktuell ställning.</span></div>';
        if (nextMatchTimer !== null) window.clearInterval(nextMatchTimer);
        nextMatchTimer = null;
        return;
      }
      const values = {days:Math.floor(diff/86400000),hours:Math.floor(diff%86400000/3600000),minutes:Math.floor(diff%3600000/60000),seconds:Math.floor(diff%60000/1000)};
      Object.entries(values).forEach(([key,value]) => { const node=$("#count-"+key); if(node) node.textContent=String(value).padStart(2,"0"); });
    };
    update();
    if (match.timestamp > Date.now()) nextMatchTimer = window.setInterval(update,1000);
  }

  function setupUpcomingFixtures() {
    const root=$("#fixtures");
    if(!root)return;
    const cards=$$(".fixture",root);
    const monthMap={jan:0,feb:1,mar:2,apr:3,maj:4,may:4,jun:5,jul:6,aug:7,sep:8,okt:9,oct:9,nov:10,dec:11};
    const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Stockholm",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
    const today=Object.fromEntries(parts.map(part=>[part.type,part.value]));
    const todayKey=today.year+"-"+today.month+"-"+today.day;
    const upcoming=cards.map(card=>{
      const raw=$(".date",card)?.childNodes?.[0]?.textContent?.trim()||"";
      const m=raw.match(/(\d{1,2})\s+([a-zåäö]+)\s+(\d{4})/i);
      if(!m)return null;
      const month=monthMap[m[2].toLowerCase()];
      if(month===undefined)return null;
      const key=m[3]+"-"+String(month+1).padStart(2,"0")+"-"+String(Number(m[1])).padStart(2,"0");
      if(key<todayKey)return null;
      const time=$(".date small",card)?.textContent?.match(/(\d{1,2}):(\d{2})/);
      if(key===todayKey&&time){
        const timestamp=swedishTimestamp(Number(m[3]),month,Number(m[1]),Number(time[1]),Number(time[2]));
        if(timestamp<=Date.now())return null;
      }
      return {card,key};
    }).filter(Boolean).sort((a,b)=>a.key.localeCompare(b.key));
    cards.forEach(card=>{card.hidden=!upcoming.some(item=>item.card===card);});
    if(!upcoming.length){
      const note=document.createElement("p");note.className="fixtures-empty";note.textContent="Inga kommande matcher finns i det publicerade spelschemat.";
      root.after(note);return;
    }
    const button=document.createElement("button");
    button.type="button";button.className="fixtures-toggle";
    const update=expanded=>{
      upcoming.forEach((item,index)=>{item.card.hidden=!expanded&&index>=5;});
      button.textContent=expanded?"Visa färre matcher":"Visa alla matcher ("+upcoming.length+")";
      button.setAttribute("aria-expanded",String(expanded));
    };
    if(upcoming.length>5){
      update(false);
      button.addEventListener("click",()=>update(button.getAttribute("aria-expanded")!=="true"));
      root.after(button);
    }else upcoming.forEach(item=>{item.card.hidden=false;});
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
    const headers = $$("thead th", body.closest("table") || document);
    headers.forEach((header,index) => {
      header.setAttribute("aria-label", "Sortera efter " + (header.textContent.trim() || "kolumn " + (index + 1)));
      header.setAttribute("aria-sort", "none");
      header.setAttribute("role","button"); header.setAttribute("tabindex","0");
      const sort=() => {
        const ascending=header.dataset.sort!=="asc";
        headers.forEach(th=>{delete th.dataset.sort; th.setAttribute("aria-sort","none");});
        header.dataset.sort=ascending?"asc":"desc";
        header.setAttribute("aria-sort", ascending ? "ascending" : "descending");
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
  const PLAYER_MEASUREMENTS = {
    "Viktor Johansson":[186,72],"Ben Johnson":[175,67],"Aaron Cresswell":[170,66],
    "Ben Pearson":[166,71],"Luke Graham":[182,77],"Svante Ingelsson":[189,83],
    "Jack McGlynn":[183,73],"Ethan Galbraith":[175,70],"Róbert Boženík":[188,81],
    "Bae Jun-Ho":[180,70],"Lamine Cissé":[182,63],"Justin Devenny":[184,79],
    "Ato Ampah":[178,67],"George Hirst":[191,70],"Ben Wilmot":[188,80],
    "Eric Bocat":[182,71],"Bosun Lawal":[188,79],"Tomáš Rigo":[184,76],
    "Sam Gallagher":[193,75],"Luca Bombino":[183,73],"Junior Tchamadeu":[180,72],
    "Ben Gibson":[185,78],"Josh Griffiths":[185,71],"Djibril Soumaré":[185,70],
    "Frank Fielding":[185,75],"Maksym Talovierov":[187,73],"Million Manhoef":[179,71]
  };

  const PLAYER_NATIONALITIES = {
    "Viktor Johansson":"Sverige","Ben Johnson":"England","Aaron Cresswell":"England","Ben Pearson":"England",
    "Luke Graham":"Skottland","Svante Ingelsson":"Sverige","Jack McGlynn":"USA","Ethan Galbraith":"Nordirland",
    "Róbert Boženík":"Slovakien","Bae Jun-Ho":"Sydkorea","Lamine Cissé":"Frankrike","Justin Devenny":"Nordirland",
    "Ato Ampah":"Ghana","George Hirst":"England","Ben Wilmot":"England","Eric Bocat":"Frankrike",
    "Bosun Lawal":"Irland","Tomáš Rigo":"Slovakien","Sam Gallagher":"England","Luca Bombino":"USA",
    "Junior Tchamadeu":"Kamerun","Ben Gibson":"England","Josh Griffiths":"England","Djibril Soumaré":"Senegal",
    "Frank Fielding":"England","Maksym Talovierov":"Ukraina","Million Manhoef":"Nederländerna",
    "Freddie Anderson":"England","Caleb Clothier":"England","Laurence Giani":"England","Tyler Martin":"England"
  };

  function playerAge(dob) {
    if (!dob) return "";
    const [year, month, day] = dob.split("-").map(Number);
    const now = new Date();
    let age = now.getFullYear() - year;
    if (now.getMonth()+1 < month || (now.getMonth()+1 === month && now.getDate() < day)) age--;
    return String(age);
  }
  function setupPlayerProfiles() {
    const squad = $("#squad");
    const dialog = $("#player-dialog");
    const title = $("#player-dialog-title");
    const body = $("#player-dialog-body");
    if (!squad || !dialog || !title || !body) {
      console.error("Stoke: spelarprofiler saknar nödvändiga HTML-element.");
      return;
    }

    const cards = $$(".player", squad);
    if (!cards.length) {
      console.error("Stoke: inga spelarkort hittades i #squad.");
      return;
    }

    const normalize = value => String(value || "").normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ")
      .trim().replace(/\s+/g, " ");
    const findStats = name => {
      const dataset = window.STOKE_PLAYER_STATS || {};
      const all = dataset.players || {};
      const target = normalize(name).split(" ");
      const exact = Object.entries(all).find(([source]) => normalize(source) === normalize(name));
      if (exact) return dataset.meta?.complete_goals ? {goals:0, ...exact[1]} : exact[1];
      const surname = target[target.length - 1];
      const initial = target[0]?.[0];
      const match = Object.entries(all).find(([source]) => {
        const words = normalize(source).split(" ");
        return words.length > 1 && words[words.length - 1] === surname &&
          words[0].replace(/\./g, "")[0] === initial;
      });
      return match ? (dataset.meta?.complete_goals ? {goals:0, ...match[1]} : match[1]) :
        (dataset.meta?.complete_goals ? {goals:0} : {});
    };

    const openProfile = card => {
      const name = $("strong", card)?.textContent.trim() || "";
      const number = $(".number", card)?.textContent.trim() || "—";
      const position = card.dataset.position || "Position saknas";
      const facts = PLAYER_FACTS[name] || [];
      const measurements = PLAYER_MEASUREMENTS[name] || [];
      const stats = findStats(name);
      title.textContent = name;
      body.replaceChildren();

      const details = document.createElement("div");
      details.className = "profile-grid";
      body.append(details);
      const appendMetric = (label, value, unit="") => {
        const row = document.createElement("div");
        row.className = "profile-metric";
        const caption = document.createElement("span");
        caption.textContent = label;
        const strong = document.createElement("strong");
        strong.textContent = value === null || value === undefined || value === "" ? "Ej verifierat" : String(value) + unit;
        row.append(caption, strong);
        details.append(row);
      };
      appendMetric("Tröjnummer", number);
      appendMetric("Position", position);
      appendMetric("Födelsedatum", facts[0] || "");
      appendMetric("Ålder", playerAge(facts[0]) ? playerAge(facts[0]) + " år" : "");
      appendMetric("Nationalitet", PLAYER_NATIONALITIES[name] || "Ej verifierad");
      appendMetric("Födelseort", facts[1] || "");
      appendMetric("Längd", measurements[0], " cm");
      appendMetric("Vikt", measurements[1], " kg");
      appendMetric("Mål i ligan", stats.goals);
      appendMetric("Assist i ligan", stats.assists);
      appendMetric("Hållna nollor", stats.clean_sheets);

      const note = document.createElement("p");
      note.className = "profile-note";
      const statsMeta = window.STOKE_PLAYER_STATS?.meta || {};
      note.textContent = "Längd och vikt enligt FootballSquads 2026/27. Mål: öppna matchdata t.o.m. " + (statsMeta.goals_updated_through || "—") +
        ". Assist och hållna nollor: t.o.m. " + (statsMeta.assists_updated_through || "—") +
        ". Ej verifierade värden räknas inte som noll.";
      body.append(note);

      const addSource = (href, label) => {
        const link = document.createElement("a");
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = label;
        body.append(link);
      };
      addSource("https://www.stokecityfc.com/teams/", "Officiell spelartrupp hos Stoke City");
      addSource("https://matchdaynightly.com/championship/stats", "Mål, assist och nollor · Matchday Nightly");
      addSource("https://www.footballsquads.co.uk/eng/2026-2027/flcham/stoke.htm", "Längd, vikt och truppuppgifter · FootballSquads");

      if (dialog.open) {
        if (typeof dialog.close === "function") dialog.close();
        else dialog.removeAttribute("open");
      }
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    };

    // Koppla varje kort direkt. Det gör funktionen oberoende av andra sektioners
    // eventdelegation och säkerställer att hela kortet går att klicka på.
    cards.forEach(card => {
      card.setAttribute("role", "button");
      if (!card.hasAttribute("tabindex")) card.setAttribute("tabindex", "0");
      card.addEventListener("click", () => openProfile(card));
      card.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openProfile(card);
        }
      });
    });

    // Fakta läggs till efter att klickhanterarna kopplats in, så en visningsdetalj
    // aldrig kan hindra spelarprofilerna från att bli interaktiva.
    cards.forEach(card => {
      const name = $("strong", card)?.textContent.trim() || "";
      const facts = PLAYER_FACTS[name] || [];
      const stats = findStats(name);
      const info = document.createElement("small");
      info.className = "player-quickfacts";
      info.textContent = (playerAge(facts[0]) ? playerAge(facts[0]) + " år" : "Ålder ej verifierad") +
        " · " + (PLAYER_NATIONALITIES[name] || "Nationalitet ej verifierad") +
        " · " + (stats.goals === undefined ? "—" : stats.goals) + " mål · " +
        (stats.assists === undefined ? "—" : stats.assists) + " assist";
      card.querySelector("div")?.append(info);
    });

    const closeButton = $("#player-dialog-close");
    const closeDialog = () => {
      if (typeof dialog.close === "function" && dialog.open) dialog.close();
      else dialog.removeAttribute("open");
    };
    closeButton?.addEventListener("click", closeDialog);
    dialog.addEventListener("click", event => {
      if (event.target === dialog) closeDialog();
    });
  }

  const initializeSafely = (label, callback) => {
  try {
    callback();
  } catch (error) {
    console.error("Stoke: kunde inte initiera " + label, error);
  }
};
document.addEventListener("DOMContentLoaded", () => {
  // Starta spelarprofilerna först och isolera varje del så ett fel i tabell,
  // spelschema eller nedräkning inte kan slå ut spelarprofilerna.
  initializeSafely("spelarprofiler", setupPlayerProfiles);
  initializeSafely("nästa match", renderNextMatch);
  initializeSafely("spelschema", setupUpcomingFixtures);
  initializeSafely("tabell", setupTable);
});
})();
// Alla interaktiva tillägg startas efter att dokumentet har laddats.
