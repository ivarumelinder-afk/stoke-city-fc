"use strict";
const assert=require("node:assert/strict");
const extras=require("../extras.js");
const parsed=extras.parseFixture("29 dec 2026","20:45 svensk tid",["Bristol City","Stoke City"],"Borta");
assert.deepEqual({dateKey:parsed.dateKey,time:parsed.time,home:parsed.home,away:parsed.away,venue:parsed.venue},{dateKey:"2026-12-29",time:"20:45",home:"Bristol City",away:"Stoke City",venue:"Borta"});
assert.equal(extras.parseFixture("31 feb 2027","15:00",["Stoke City","X"]),null);
assert.equal(extras.parseFixture("1 jan 2027","Tid ej bekräftad",["Stoke City","X"]).time,null);
const cards=extras.buildPlayerCards([{name:"Róbert Boženík",number:"9",position:"Anfallare"},{name:"Viktor Johansson",number:"1",position:"Målvakt"},{name:"Jack McGlynn",number:"7",position:"Mittfältare"}],{players:{"Róbert Bozeník":{goals:2},"Róbert Boženík":{assists:1},"Viktor Johansson":{clean_sheets:8},"Jack McGlynn":{goals:5,assists:4}},meta:{complete_goals:true}});
assert.equal(cards.find(p=>p.name==="Róbert Boženík").goals,2,"namnvarianter ska slås ihop utan att summera dubbla mål");
assert.equal(cards.find(p=>p.name==="Róbert Boženík").assists,1);
assert.ok(cards.some(p=>p.name==="Viktor Johansson"),"målvakten med flest nollor ska visas");
const matches=[
 {date:"2026-08-01",team1:"Stoke City",team2:"A",score:{ft:[3,0]}},
 {date:"2026-08-08",team1:"B",team2:"Stoke City",score:{ft:[1,2]}},
 {date:"2026-08-15",team1:"Stoke City FC",team2:"C",score:{ft:[1,1]}},
 {date:"2026-08-22",team1:"D",team2:"Stoke City",score:{ft:[0,4]}},
 {date:"2026-08-29",team1:"Stoke City",team2:"E"}
];
const records=extras.buildSeasonRecords(matches);
assert.equal(records.played,4);
assert.equal(records.biggestWin.stokeGoals,4);
assert.equal(records.highestScoring.opponent,"D");
assert.equal(records.longestWinStreak,2);
assert.equal(extras.buildSeasonRecords([]).played,0);
const entries=[
 {dateKey:"2027-01-02",time:"15:00",home:"Stoke City",away:"Port Vale",venue:"Hemma"},
 {dateKey:"2027-02-01",time:null,home:"X",away:"Stoke City",venue:"Borta"}
];
const ics=extras.buildIcs(entries,new Date("2026-12-29T10:00:00Z"));
assert.match(ics,/DTSTART;TZID=Europe\/Stockholm:20270102T150000/);
assert.match(ics,/DTSTART;VALUE=DATE:20270201/,"matcher utan bekräftad tid ska exporteras som heldag");
assert.match(ics,/DTEND;VALUE=DATE:20270202/,"heldagshändelser ska ha slutdatum följande dag");
assert.match(ics,/TRIGGER:-PT5M/);
assert.match(ics,/ACTION:DISPLAY/);
assert.match(ics,/SUMMARY:Stoke City – Port Vale/);
assert.match(ics,/\r\nBEGIN:VEVENT\r\n/,"ICS ska använda riktiga CRLF-radbrytningar");
assert.deepEqual(extras.calendarExportSummary([{time:"15:00"},{time:null},{time:"Tid ej bekräftad"},{time:"20:45"}]),{timed:[{time:"15:00"},{time:"20:45"}],allDay:[{time:null},{time:"Tid ej bekräftad"}],unscheduled:2});
assert.match(extras.buildIcs([{dateKey:"2027-01-03",time:null,home:"Stoke City",away:"X"}]),/DTSTART;VALUE=DATE:20270103/,"match utan tid ska få heldagshändelse");
assert.equal(extras.icsEscape("A,B;C\\D"),"A\\,B\\;C\\\\D");
console.log("Extras: kalender, ICS-export, femminuterspåminnelse, spelarstatistik och säsongsrekord OK");
