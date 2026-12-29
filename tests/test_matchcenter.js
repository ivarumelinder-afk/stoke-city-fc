"use strict";
const assert = require("node:assert/strict");
const mc = require("../matchcenter.js");

assert.equal(mc.isStokeTeam("Stoke City FC"), true);
assert.equal(mc.isStokeTeam("Port Vale"), false);
assert.deepEqual(mc.finalScore({score:{ft:[2,1]}}), [2,1]);
assert.equal(mc.finalScore({score:[0,0]}), null, "en ospecificerad 0–0-array får inte tolkas som slutresultat");
assert.equal(mc.finalScore({score:{ht:[1,0]}}), null);
assert.deepEqual(mc.halfTimeScore({score:{ht:[1,0]}}), [1,0]);
assert.equal(mc.predictionPoints([2,1],[2,1]), 3);
assert.equal(mc.predictionPoints([3,1],[2,0]), 1);
assert.equal(mc.predictionPoints([0,2],[2,0]), 0);
assert.equal(mc.predictionPoints([0,0],null), null);

const match = {date:"2027-01-02",time:"15:00",team1:"Stoke City FC",team2:"Wrexham AFC"};
const kickoff = mc.kickoffTimestamp(match);
assert.equal(mc.canPredict(match,kickoff-1), true);
assert.equal(mc.canPredict(match,kickoff), false, "tips ska låsas exakt vid avspark");
assert.equal(mc.canPredict({...match,score:{ft:[0,0]}},kickoff-1000), false);
assert.equal(mc.kickoffTimestamp({date:"2027-01-02"}), null, "saknad avsparkstid får inte bli midnatt");
assert.equal(mc.canPredict({date:"2027-01-02",team1:"Stoke City",team2:"Wrexham"},kickoff-1000), false);
assert.equal(mc.isUpcomingMatch({date:"2027-01-02",team1:"Stoke City",team2:"Wrexham"},Date.UTC(2027,0,1,12)), true);
assert.equal(mc.isUpcomingMatch({date:"2026-12-31",team1:"Stoke City",team2:"Wrexham"},Date.UTC(2027,0,1,12)), false);

const memory = new Map();
const storage = {
  getItem(key){return memory.has(key)?memory.get(key):null;},
  setItem(key,value){memory.set(key,value);}
};
assert.equal(mc.savePrediction(storage,match,2,1,kickoff-1).ok,true);
assert.deepEqual(mc.loadPredictions(storage)[mc.matchKey(match)] && {
  home:mc.loadPredictions(storage)[mc.matchKey(match)].home,
  away:mc.loadPredictions(storage)[mc.matchKey(match)].away
},{home:2,away:1});
assert.equal(mc.savePrediction(storage,match,21,0,kickoff-1).ok,false);
assert.equal(mc.savePrediction(storage,match,1,1,kickoff).ok,false);
assert.deepEqual(mc.loadPredictions(null), {});
assert.equal(mc.savePrediction(null,match,1,0,kickoff-1).ok, false, "tips ska ge begripligt fel om lagring saknas");
console.log("Matchcenter: alla tester godkända.");

const sourceMatches = [
  {date:"2026-09-19",team1:"Stoke City FC",team2:"Sheffield United FC",score:{ft:[2,1]}},
  {date:"2027-01-23",team1:"Preston North End FC",team2:"Stoke City FC"}
];
const supplement = [
  {date:"2026-12-26",team1:"Stoke City",team2:"Wrexham",score:{ft:[1,2]}},
  {date:"2026-12-19",team1:"Burnley",team2:"Stoke City",score:{ft:[3,3]}},
  {date:"2027-01-22",time:"20:00",team1:"Preston North End",team2:"Stoke City"}
];
const merged = mc.mergeMatchData(sourceMatches,supplement);
assert.equal(merged.length,4,"nya resultat ska läggas till och flyttat datum ska inte duplicera matchen");
assert.equal(merged.find(m=>m.team2==="Wrexham").score.ft.join("-"),"1-2");
assert.equal(merged.find(m=>m.team1==="Burnley").score.ft.join("-"),"3-3");
const moved = merged.find(m=>m.team1==="Preston North End FC");
assert.equal(moved.date,"2027-01-22");
assert.equal(moved.time,"20:00");
assert.equal(merged.filter(m=>m.team1.includes("Preston")).length,1,"flyttad match ska inte visas dubbelt");
console.log("Matchcenter: kompletterande resultat, flyttade datum och avsparkstider OK");
