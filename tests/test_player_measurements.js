"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const script = fs.readFileSync("supporter.js", "utf8");
const html = fs.readFileSync("index.html", "utf8");
const match = script.match(/const PLAYER_MEASUREMENTS = (\{[\s\S]*?\n  \});/);

assert.ok(match, "Spelarregistret med längd och vikt måste finnas.");
const measurements = vm.runInNewContext("(" + match[1] + ")");
const squadBlock = html.split("<!-- AUTO:SQUAD:START -->")[1]?.split("<!-- AUTO:SQUAD:END -->")[0];
assert.ok(squadBlock, "Spelartruppens HTML-markörer måste finnas.");

const squadNames = Array.from(squadBlock.matchAll(/<strong>([^<]+)<\/strong>/g), item => item[1]);
assert.equal(squadNames.length, 31, "Alla 31 spelare ska finnas i truppen.");
assert.equal(Object.keys(measurements).length, 27, "27 spelare har publicerade längd- och viktuppgifter.");

for (const [name, values] of Object.entries(measurements)) {
  assert.ok(squadNames.includes(name), name + " finns inte i spelartruppen.");
  assert.equal(values.length, 2, name + " ska ha både längd och vikt.");
  assert.ok(Number.isInteger(values[0]) && values[0] >= 150 && values[0] <= 210, name + " har ogiltig längd.");
  assert.ok(Number.isInteger(values[1]) && values[1] >= 45 && values[1] <= 120, name + " har ogiltig vikt.");
}

assert.match(script, /const measurements = PLAYER_MEASUREMENTS\[name\] \|\| \[\];/,
  "Spelarprofilen måste läsa spelarens mått från registret.");
assert.match(script, /appendMetric\("Längd", measurements\[0\], " cm"\)/,
  "Längden ska visas i centimeter.");
assert.match(script, /appendMetric\("Vikt", measurements\[1\], " kg"\)/,
  "Vikten ska visas i kilogram.");
assert.doesNotMatch(script, /card\.dataset\.(?:height|weight)/,
  "Profilen får inte längre läsa tomma data-attribut.");

console.log("Spelarmått OK: 27 verifierade profiler, 4 saknar publicerade mått.");
