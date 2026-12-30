(() => {
  "use strict";
  const MONTHS = {jan:0,feb:1,mar:2,apr:3,maj:4,may:4,jun:5,jul:6,aug:7,sep:8,okt:9,oct:9,nov:10,dec:11};
  const normalize = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9 ]/g," ").trim().replace(/\s+/g," ");
  function parseFixture(dateText,timeText,teams,venue="") {
    const dateMatch=String(dateText||"").match(/(\d{1,2})\s+([a-zåäö]+)\s+(\d{4})/i);
    if(!dateMatch || !Array.isArray(teams) || teams.length<2) return null;
    const month=MONTHS[dateMatch[2].toLowerCase()];
    if(month===undefined) return null;
    const day=Number(dateMatch[1]),year=Number(dateMatch[3]);
    const date=new Date(Date.UTC(year,month,day));
    if(date.getUTCFullYear()!==year || date.getUTCMonth()!==month || date.getUTCDate()!==day) return null;
    const timeMatch=String(timeText||"").match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    return {dateKey:date.toISOString().slice(0,10),year,month,day,time:timeMatch?timeMatch[1].padStart(2,"0")+":"+timeMatch[2]:null,home:String(teams[0]),away:String(teams[1]),venue:String(venue||"")};
  }
  function collectFixtures(documentRef) {
    return Array.from(documentRef.querySelectorAll(".fixture")).map(card=>{
      const dateNode=card.querySelector(".date");
      const dateText=dateNode?.childNodes?.[0]?.textContent?.trim()||dateNode?.textContent?.trim()||"";
      const timeText=dateNode?.querySelector("small")?.textContent||"";
      const teams=Array.from(card.querySelectorAll(".teams div")).map(node=>node.textContent.trim());
      return parseFixture(dateText,timeText,teams,card.querySelector(".venue")?.textContent?.trim()||"");
    }).filter(Boolean).sort((a,b)=>a.dateKey.localeCompare(b.dateKey)||(a.time||"99:99").localeCompare(b.time||"99:99"));
  }
  function buildPlayerCards(squadPlayers,statsData) {
    const source=(statsData&&statsData.players)||{};
    const byName=new Map();
    Object.entries(source).forEach(([name,stats])=>{
      const key=normalize(name),current=byName.get(key)||{};
      ["goals","assists","clean_sheets"].forEach(metric=>{
        if(Number.isFinite(stats&&stats[metric])) current[metric]=Math.max(current[metric]??-Infinity,stats[metric]);
      });
      byName.set(key,current);
    });
    const completeGoals=!!statsData?.meta?.complete_goals;
    const cards=(squadPlayers||[]).map(player=>{
      const stats=byName.get(normalize(player.name))||{};
      return {...player,goals:Number.isFinite(stats.goals)?stats.goals:(completeGoals?0:null),
        assists:Number.isFinite(stats.assists)?stats.assists:null,
        cleanSheets:Number.isFinite(stats.clean_sheets)?stats.clean_sheets:null};
    });
    const ranked=cards.filter(p=>p.goals!==null||p.assists!==null||p.cleanSheets!==null)
      .sort((a,b)=>(b.goals??-1)-(a.goals??-1)||(b.assists??-1)-(a.assists??-1)||(b.cleanSheets??-1)-(a.cleanSheets??-1));
    const selected=ranked.slice(0,5);
    const keeper=ranked.filter(p=>p.cleanSheets!==null).sort((a,b)=>b.cleanSheets-a.cleanSheets)[0];
    if(keeper&&!selected.some(p=>p.name===keeper.name)) selected.push(keeper);
    return selected;
  }
  function buildSeasonRecords(matches) {
    const completed=(matches||[]).filter(match=>{
      const score=match?.score;
      return (String(match?.team1||"").toLowerCase().startsWith("stoke city")||String(match?.team2||"").toLowerCase().startsWith("stoke city"))&&
        Array.isArray(score?.ft)&&score.ft.length===2&&score.ft.every(n=>Number.isInteger(n)&&n>=0);
    }).map(match=>{
      const home=String(match.team1).toLowerCase().startsWith("stoke city"),goals=match.score.ft;
      return {date:String(match.date||""),opponent:home?match.team2:match.team1,stokeGoals:goals[home?0:1],opponentGoals:goals[home?1:0]};
    }).sort((a,b)=>a.date.localeCompare(b.date));
    if(!completed.length) return {played:0,biggestWin:null,highestScoring:null,longestWinStreak:0};
    const wins=completed.filter(m=>m.stokeGoals>m.opponentGoals);
    const biggestWin=wins.sort((a,b)=>(b.stokeGoals-b.opponentGoals)-(a.stokeGoals-a.opponentGoals)||b.stokeGoals-a.stokeGoals)[0]||null;
    const highestScoring=completed.slice().sort((a,b)=>(b.stokeGoals+b.opponentGoals)-(a.stokeGoals+a.opponentGoals)||b.stokeGoals-a.stokeGoals)[0];
    let streak=0,longestWinStreak=0;
    completed.forEach(match=>{streak=match.stokeGoals>match.opponentGoals?streak+1:0;longestWinStreak=Math.max(longestWinStreak,streak);});
    return {played:completed.length,biggestWin,highestScoring,longestWinStreak};
  }
  const icsEscape=value=>String(value||"").replace(/\\/g,"\\\\").replace(/;/g,"\\;").replace(/,/g,"\\,").replace(/\r?\n/g,"\\n");
  function calendarExportSummary(entries) {
    const all=Array.isArray(entries)?entries:[];
    const timed=all.filter(entry=>/^([01]\d|2[0-3]):[0-5]\d$/.test(String(entry.time||"")));
    const allDay=all.filter(entry=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(entry.time||"")));
    return {timed,allDay,unscheduled:allDay.length};
  }
  function buildIcs(entries,now=new Date()) {
    const stamp=now.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}/,"");
    const {timed,allDay}=calendarExportSummary(entries);
    const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Stoke City Sverige//Matchkalender//SV","CALSCALE:GREGORIAN","METHOD:PUBLISH","BEGIN:VTIMEZONE","TZID:Europe/Stockholm","X-LIC-LOCATION:Europe/Stockholm","BEGIN:DAYLIGHT","TZOFFSETFROM:+0100","TZOFFSETTO:+0200","TZNAME:CEST","DTSTART:19700329T020000","RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU","END:DAYLIGHT","BEGIN:STANDARD","TZOFFSETFROM:+0200","TZOFFSETTO:+0100","TZNAME:CET","DTSTART:19701025T030000","RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU","END:STANDARD","END:VTIMEZONE"];
    timed.forEach((entry,index)=>{
      const [year,month,day]=entry.dateKey.split("-").map(Number);
      const localDate=String(year).padStart(4,"0")+String(month).padStart(2,"0")+String(day).padStart(2,"0");
      const localTime=entry.time.replace(":","")+"00";
      lines.push("BEGIN:VEVENT","UID:stoke-"+entry.dateKey+"-"+icsEscape(entry.home+"-"+entry.away).replace(/[^a-zA-Z0-9-]/g,"")+"@ivar.nu","DTSTAMP:"+stamp,
        "DTSTART;TZID=Europe/Stockholm:"+localDate+"T"+localTime,
        "SUMMARY:"+icsEscape(entry.home+" – "+entry.away),
        "DESCRIPTION:"+icsEscape("Stoke City · "+(entry.venue||"Match")+" · Avsparkstid i svensk tid"),
        "BEGIN:VALARM","TRIGGER:-PT5M","ACTION:DISPLAY","DESCRIPTION:"+icsEscape("Stoke City börjar om 5 minuter: "+entry.home+" – "+entry.away),"END:VALARM",
        "END:VEVENT");
    });
    allDay.forEach(entry=>{
      const [year,month,day]=entry.dateKey.split("-").map(Number);
      const start=String(year).padStart(4,"0")+String(month).padStart(2,"0")+String(day).padStart(2,"0");
      const next=new Date(Date.UTC(year,month-1,day+1));
      const end=String(next.getUTCFullYear())+String(next.getUTCMonth()+1).padStart(2,"0")+String(next.getUTCDate()).padStart(2,"0");
      lines.push("BEGIN:VEVENT","UID:stoke-"+entry.dateKey+"-"+icsEscape(entry.home+"-"+entry.away).replace(/[^a-zA-Z0-9-]/g,"")+"@ivar.nu","DTSTAMP:"+stamp,
        "DTSTART;VALUE=DATE:"+start,"DTEND;VALUE=DATE:"+end,
        "SUMMARY:"+icsEscape(entry.home+" – "+entry.away),
        "DESCRIPTION:"+icsEscape("Stoke City · "+(entry.venue||"Match")+" · Avsparkstid ej bekräftad; heldagshändelse tills vidare"),
        "END:VEVENT");
    });
    lines.push("END:VCALENDAR");
    return lines.join("\r\n")+"\r\n";
  }
    function initPlayerCards() {
    const root=document.getElementById("player-cards"),squad=document.getElementById("squad");
    if(!root||!squad)return;
    const players=Array.from(squad.querySelectorAll(".player")).map(card=>({name:card.querySelector("strong")?.textContent.trim()||"",number:card.querySelector(".number")?.textContent.trim()||"—",position:card.dataset.position||"Position saknas"})).filter(p=>p.name);
    const cards=buildPlayerCards(players,window.STOKE_PLAYER_STATS||{});
    root.replaceChildren();
    if(!cards.length){root.textContent="Spelarstatistik finns inte tillgänglig just nu.";return;}
    cards.forEach((player,index)=>{
      const button=document.createElement("button");button.type="button";button.className="player-stat-card";
      button.setAttribute("aria-label","Öppna spelarprofil: "+player.name);
      const number=document.createElement("span");number.className="player-stat-number";number.textContent=player.number;
      const title=document.createElement("strong");title.textContent=player.name;
      const role=document.createElement("span");role.className="player-stat-role";role.textContent=player.position;
      const metrics=document.createElement("span");metrics.className="player-stat-metrics";
      [["Mål",player.goals],["Assist",player.assists],["Nollor",player.cleanSheets]].forEach(([label,value])=>{
        const item=document.createElement("span"),strong=document.createElement("strong"),small=document.createElement("small");
        strong.textContent=value===null?"—":String(value);small.textContent=label;item.append(strong,small);metrics.append(item);
      });
      const rank=document.createElement("span");rank.className="player-stat-rank";rank.textContent=String(index+1).padStart(2,"0");
      button.append(rank,number,title,role,metrics);
      button.addEventListener("click",()=>{
        const original=Array.from(squad.querySelectorAll(".player")).find(card=>normalize(card.querySelector("strong")?.textContent)===normalize(player.name));
        original?.click();
      });
      root.append(button);
    });
    const meta=window.STOKE_PLAYER_STATS?.meta||{};
    const note=document.getElementById("player-cards-note");
    if(note) note.textContent="Mål uppdaterade t.o.m. "+(meta.goals_updated_through||"ej angivet")+". Assist och hållna nollor t.o.m. "+(meta.assists_updated_through||"ej angivet")+". Saknade värden visas som streck.";
  }
  function initCalendar() {
    const grid=document.getElementById("calendar-grid"),list=document.getElementById("calendar-events-list");
    if(!grid||!list)return;
    const entries=collectFixtures(document);
    const today=new Date();
    let cursor=new Date(Date.UTC(today.getFullYear(),today.getMonth(),1)),selectedDate=null;
    const monthLabel=document.getElementById("calendar-month");
    const renderList=()=>{
      const visible=entries.filter(entry=>selectedDate?entry.dateKey===selectedDate:entry.year===cursor.getUTCFullYear()&&entry.month===cursor.getUTCMonth());
      const title=document.getElementById("calendar-events-title"),count=document.getElementById("calendar-event-count");
      if(title)title.textContent=selectedDate?new Intl.DateTimeFormat("sv-SE",{day:"numeric",month:"long",timeZone:"UTC"}).format(new Date(selectedDate+"T00:00:00Z")):"Matcher i "+new Intl.DateTimeFormat("sv-SE",{month:"long",year:"numeric",timeZone:"UTC"}).format(cursor);
      if(count)count.textContent=visible.length+" matcher";
      list.replaceChildren();
      if(!visible.length){const empty=document.createElement("p");empty.className="extras-muted";empty.textContent="Inga matcher hittades för den här dagen eller månaden.";list.append(empty);return;}
      visible.forEach(entry=>{
        const item=document.createElement("article");item.className="calendar-event";
        const date=document.createElement("span");date.className="calendar-event-date";date.textContent=entry.day+" "+new Intl.DateTimeFormat("sv-SE",{month:"short",timeZone:"UTC"}).format(new Date(entry.dateKey+"T00:00:00Z"));
        const teams=document.createElement("strong");teams.textContent=entry.home+" – "+entry.away;
        const meta=document.createElement("small");meta.textContent=(entry.time?entry.time+" svensk tid":"Heldag · tid ej bekräftad")+" · "+(entry.venue||"Match");
        item.append(date,teams,meta);list.append(item);
      });
    };
    const render=()=>{
      if(monthLabel)monthLabel.textContent=new Intl.DateTimeFormat("sv-SE",{month:"long",year:"numeric",timeZone:"UTC"}).format(cursor);
      grid.replaceChildren();
      ["Mån","Tis","Ons","Tor","Fre","Lör","Sön"].forEach(day=>{const label=document.createElement("span");label.className="calendar-weekday";label.textContent=day;grid.append(label);});
      const first=new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth(),1));
      const offset=(first.getUTCDay()+6)%7,days=new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth()+1,0)).getUTCDate();
      for(let i=0;i<offset;i++){const blank=document.createElement("span");blank.className="calendar-day is-empty";grid.append(blank);}
      for(let day=1;day<=days;day++){
        const key=cursor.getUTCFullYear()+"-"+String(cursor.getUTCMonth()+1).padStart(2,"0")+"-"+String(day).padStart(2,"0");
        const dayEntries=entries.filter(entry=>entry.dateKey===key);
        const button=document.createElement("button");button.type="button";button.className="calendar-day"+(dayEntries.length?" has-match":"")+(selectedDate===key?" is-selected":"");
        button.textContent=String(day);button.setAttribute("aria-label",day+" "+monthLabel.textContent+(dayEntries.length?", "+dayEntries.length+" matcher":""));
        button.disabled=!dayEntries.length;
        button.addEventListener("click",()=>{selectedDate=selectedDate===key?null:key;render();renderList();});
        if(dayEntries.length){const dot=document.createElement("span");dot.className="calendar-day-dot";dot.setAttribute("aria-hidden","true");button.append(dot);}
        grid.append(button);
      }
      renderList();
    };
    document.getElementById("calendar-prev")?.addEventListener("click",()=>{cursor=new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth()-1,1));selectedDate=null;render();});
    document.getElementById("calendar-next")?.addEventListener("click",()=>{cursor=new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth()+1,1));selectedDate=null;render();});
    document.getElementById("calendar-export")?.addEventListener("click",()=>{
      if(!entries.length){const note=document.getElementById("calendar-note");if(note)note.textContent="Det finns inga matcher att exportera just nu.";return;}
      const summary=calendarExportSummary(entries);
      const blob=new Blob([buildIcs(entries)],{type:"text/calendar;charset=utf-8"});
      const url=URL.createObjectURL(blob),anchor=document.createElement("a");
      anchor.href=url;anchor.download="stoke-city-matcher.ics";anchor.click();
      const note=document.getElementById("calendar-note");
      if(note)note.textContent=summary.timed.length+" matcher exporterades med svensk avsparkstid och påminnelse 5 minuter före. "+summary.unscheduled+" matcher utan bekräftad tid exporterades som heldagshändelser tills tiderna publiceras.";
      window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    render();
  }
  function renderSeasonRecords(matches,updatedAt) {
    const root=document.getElementById("season-records");if(!root)return;
    const records=buildSeasonRecords(matches);
    root.replaceChildren();
    if(!records.played){const empty=document.createElement("p");empty.className="extras-muted";empty.textContent="Matchresultat kunde inte hämtas ännu. Försök igen senare.";root.append(empty);return;}
    const cards=[
      {label:"Största seger",value:records.biggestWin?records.biggestWin.stokeGoals+"–"+records.biggestWin.opponentGoals+" mot "+records.biggestWin.opponent:"Ingen seger i hämtade resultat"},
      {label:"Målrikaste Stoke-match",value:records.highestScoring.stokeGoals+"–"+records.highestScoring.opponentGoals+" mot "+records.highestScoring.opponent+" · "+(records.highestScoring.stokeGoals+records.highestScoring.opponentGoals)+" mål"},
      {label:"Längsta segersvit",value:records.longestWinStreak?records.longestWinStreak+" raka segrar":"Ingen segersvit ännu"}
    ];
    cards.forEach(card=>{
      const article=document.createElement("article");article.className="season-record-card";
      const label=document.createElement("span");label.className="season-record-label";label.textContent=card.label;
      const value=document.createElement("strong");value.textContent=card.value;
      article.append(label,value);root.append(article);
    });
    const note=document.getElementById("season-records-note");
    if(note){const when=updatedAt instanceof Date?new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Stockholm",dateStyle:"medium",timeStyle:"short"}).format(updatedAt):"senaste hämtningen";note.textContent="Beräknat från "+records.played+" färdigspelade Stoke-matcher i OpenFootball. Matchdata hämtad: "+when+". Rekorden gäller säsongen hittills.";}
  }
  async function loadSeasonRecords(){
    const root=document.getElementById("season-records");if(!root)return;
    if(window.__STOKE_MATCHES__?.length)renderSeasonRecords(window.__STOKE_MATCHES__,window.__STOKE_LAST_UPDATE__||null);
    try{
      const response=await fetch("https://raw.githubusercontent.com/openfootball/football.json/master/2026-27/en.2.json",{cache:"no-store",headers:{Accept:"application/json"}});
      if(!response.ok)throw new Error("HTTP "+response.status);
      const payload=await response.json();
      if(!Array.isArray(payload.matches))throw new Error("Matchkällan saknar matchlista");
      const matches=payload.matches.filter(match=>/^stoke city/i.test(String(match.team1||""))||/^stoke city/i.test(String(match.team2||"")));
      const supplements=(window.STOKE_MATCH_SUPPLEMENT||[]).filter(match=>/^stoke city/i.test(String(match.team1||""))||/^stoke city/i.test(String(match.team2||"")));
      supplements.forEach(supplement=>{
        const existing=matches.find(match=>match.date===supplement.date&&String(match.team1||"").toLowerCase().replace(/ fc$/,"")===String(supplement.team1||"").toLowerCase().replace(/ fc$/,"")&&String(match.team2||"").toLowerCase().replace(/ fc$/,"")===String(supplement.team2||"").toLowerCase().replace(/ fc$/,""));
        if(existing){if(supplement.score)existing.score=supplement.score;}
        else matches.push(supplement);
      });
      if(!matches.length)throw new Error("Inga Stoke-matcher hittades");
      renderSeasonRecords(matches,new Date());
    }catch(error){
      if(window.__STOKE_MATCHES__?.length)renderSeasonRecords(window.__STOKE_MATCHES__,window.__STOKE_LAST_UPDATE__||null);
      else{root.replaceChildren();const message=document.createElement("p");message.className="extras-muted";message.textContent="Kunde inte hämta matchresultat just nu. Kontrollera anslutningen eller försök igen senare.";root.append(message);}
    }
  }
  function init(){
    initPlayerCards();initCalendar();
    document.addEventListener("stoke:matches-updated",event=>renderSeasonRecords(event.detail?.matches||window.__STOKE_MATCHES__||[],event.detail?.updatedAt||window.__STOKE_LAST_UPDATE__||null));
    loadSeasonRecords();
  }
  const api={parseFixture,collectFixtures,buildPlayerCards,buildSeasonRecords,buildIcs,calendarExportSummary,icsEscape};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(typeof document!=="undefined"){if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();}
})();