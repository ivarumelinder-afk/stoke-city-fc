#!/usr/bin/env python3
"""Uppdaterar Stoke-fansidans tabell och matcher från OpenFootball (gratis, utan API-nyckel)."""
import json
import re
import urllib.request
from datetime import date, datetime
from zoneinfo import ZoneInfo

DATA_URL = "https://raw.githubusercontent.com/openfootball/football.json/master/2026-27/en.2.json"
INDEX = "index.html"
STOKE = "Stoke City FC"
MONTHS = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"]

def fetch_data():
    req = urllib.request.Request(DATA_URL, headers={"User-Agent": "StokeCityFanSite/1.0"})
    with urllib.request.urlopen(req, timeout=30) as response:
        return json.loads(response.read().decode("utf-8"))

def replace_block(document, name, content):
    start = f"<!-- AUTO:{name}:START -->"
    end = f"<!-- AUTO:{name}:END -->"
    if start not in document or end not in document:
        raise RuntimeError(f"Saknar HTML-markörer för {name}")
    a = document.index(start) + len(start)
    b = document.index(end, a)
    return document[:a] + "\n" + content + "\n" + document[b:]

def clean_name(name):
    for suffix in (" FC", " AFC"):
        if name.endswith(suffix):
            name = name[:-len(suffix)]
    return name

def short_name(name):
    words = clean_name(name).split()
    return "".join(word[0] for word in words[:3]).upper()[:3]

def finished_score(match, today):
    score = match.get("score")
    if not isinstance(score, dict) or not isinstance(score.get("ft"), list):
        return None
    values = score["ft"]
    if len(values) != 2 or not all(isinstance(v, int) for v in values):
        return None
    if date.fromisoformat(match["date"]) > today:
        return None
    return values

def build_table(matches, today):
    stats = {}
    for match in matches:
        score = finished_score(match, today)
        if score is None:
            continue
        home, away = match["team1"], match["team2"]
        hg, ag = score
        for name in (home, away):
            stats.setdefault(name, {"played": 0, "win": 0, "draw": 0, "lose": 0,
                                    "gf": 0, "ga": 0, "points": 0})
        h, a = stats[home], stats[away]
        h["played"] += 1
        a["played"] += 1
        h["gf"] += hg
        h["ga"] += ag
        a["gf"] += ag
        a["ga"] += hg
        if hg > ag:
            h["win"] += 1
            a["lose"] += 1
            h["points"] += 3
        elif hg < ag:
            a["win"] += 1
            h["lose"] += 1
            a["points"] += 3
        else:
            h["draw"] += 1
            a["draw"] += 1
            h["points"] += 1
            a["points"] += 1

    ordered = sorted(stats.items(), key=lambda item: (
        -item[1]["points"], -(item[1]["gf"] - item[1]["ga"]), -item[1]["gf"], clean_name(item[0])
    ))
    if not ordered or not any(name == STOKE for name, _ in ordered):
        raise RuntimeError("Hittade ingen färdig Championship-tabell eller saknar Stoke City i datan.")

    rows = []
    stoke_row = None
    for rank, (name, s) in enumerate(ordered, 1):
        is_stoke = name == STOKE
        gd = s["gf"] - s["ga"]
        row = (
            f'<tr class="{"stoke" if is_stoke else ""}"><td class="pos">{rank}</td>'
            f'<td class="club"><span class="badge {"stk" if is_stoke else ""}">{short_name(name)}</span>{clean_name(name)}</td>'
            f'<td>{s["played"]}</td><td>{s["win"]}</td><td>{s["draw"]}</td><td>{s["lose"]}</td>'
            f'<td>{s["gf"]}</td><td>{s["ga"]}</td><td>{gd}</td><td><b>{s["points"]}</b></td></tr>'
        )
        rows.append(row)
        if is_stoke:
            stoke_row = (rank, s, gd)
    return "".join(rows), stoke_row, len(ordered)

def build_fixtures(matches, today):
    upcoming = []
    for match in matches:
        match_date = date.fromisoformat(match["date"])
        if match_date < today or finished_score(match, today) is not None:
            continue
        if STOKE not in (match.get("team1"), match.get("team2")):
            continue
        upcoming.append(match)
    upcoming.sort(key=lambda m: (m["date"], m.get("time", "23:59")))
    left, right = [], []
    for match in upcoming[:20]:
        d = date.fromisoformat(match["date"])
        date_text = f"{d.day} {MONTHS[d.month - 1]} {d.year}"
        time_text = match.get("time", "")
        home, away = clean_name(match["team1"]), clean_name(match["team2"])
        venue = "Hemma" if match["team1"] == STOKE else "Borta"
        article = (
            f'<article class="fixture"><div class="date">{date_text}<small>{time_text} UK</small></div>'
            f'<div class="teams"><div>{home}</div><div>{away}</div></div><div class="venue">{venue}</div></article>'
        )
        (left if d <= date(2027, 2, 6) else right).append(article)
    if not left and not right:
        left = ['<p class="sub">Inga kommande matcher hittades i datakällan just nu.</p>']
    return "".join(left), "".join(right), len(upcoming)

def main():
    today = datetime.now(ZoneInfo("Europe/London")).date()
    payload = fetch_data()
    matches = payload.get("matches", [])
    if not matches:
        raise RuntimeError("Datakällan returnerade inga matcher.")

    table_html, stoke, team_count = build_table(matches, today)
    left_html, right_html, fixture_count = build_fixtures(matches, today)
    rank, stoke_stats, gd = stoke
    stats_html = (
        '<div class="stat"><strong>' + str(rank) + ':a</strong><span>Placering</span></div>'
        '<div class="stat"><strong>' + str(stoke_stats["points"]) + '</strong><span>Poäng</span></div>'
        '<div class="stat"><strong>' + str(stoke_stats["played"]) + '</strong><span>Spelade matcher</span></div>'
        '<div class="stat"><strong>' + ("+" if gd > 0 else "") + str(gd) + '</strong><span>Målskillnad</span></div>'
    )

    with open(INDEX, encoding="utf-8") as file:
        document = file.read()
    document = replace_block(document, "TABLE", table_html)
    document = replace_block(document, "FIXTURES-LEFT", left_html)
    document = replace_block(document, "FIXTURES-RIGHT", right_html)
    document = re.sub(
        r'(<div class="stats">).*?(</div></div></section>)',
        lambda m: m.group(1) + stats_html + m.group(2),
        document, count=1, flags=re.S
    )
    document = re.sub(
        r'<div class="sub">24 klubbar · [^<]*</div>',
        f'<div class="sub">{team_count} klubbar · {stoke_stats["played"]} matcher spelade</div>',
        document, count=1
    )
    stamp = datetime.now(ZoneInfo("Europe/Stockholm")).strftime("%d %B %Y kl. %H:%M")
    document = re.sub(r'Senast (?:kontrollerad|uppdaterad) [^<]+',
                      'Senast uppdaterad ' + stamp, document, count=1)
    with open(INDEX, "w", encoding="utf-8") as file:
        file.write(document)
    print(f"Uppdaterat från OpenFootball: {team_count} lag, Stoke {stoke_stats['played']} spelade matcher, {fixture_count} kommande matcher.")

if __name__ == "__main__":
    main()
