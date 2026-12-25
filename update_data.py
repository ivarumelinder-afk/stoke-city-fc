#!/usr/bin/env python3
"""Uppdaterar Stoke-fansidans HTML från API-Football. API-nyckel läses från miljön."""
import os, json, re, sys, urllib.parse, urllib.request, html
from datetime import datetime
from zoneinfo import ZoneInfo

KEY = os.environ.get("API_FOOTBALL_KEY", "").strip()
SEASON = os.environ.get("SEASON", "2026")
BASE = "https://v3.football.api-sports.io"
INDEX = os.path.join(os.path.dirname(__file__), "index.html")
if not KEY:
    raise SystemExit("Saknar API_FOOTBALL_KEY. Lägg nyckeln som GitHub Actions Secret.")

def api(path, params=None):
    query = urllib.parse.urlencode(params or {})
    req = urllib.request.Request(
        BASE + path + ("?" + query if query else ""),
        headers={"x-apisports-key": KEY, "User-Agent": "StokeCityFanSite/1.0"}
    )
    with urllib.request.urlopen(req, timeout=30) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if payload.get("errors"):
        raise RuntimeError(f"API-fel för {path}: {payload['errors']}")
    return payload.get("response", [])

def one(items, label):
    if not items:
        raise RuntimeError(f"API:t hittade inte {label}. Kontrollera täckning/säsong.")
    return items[0]

def replace_block(doc, name, content):
    start = f"<!-- AUTO:{name}:START -->"
    end = f"<!-- AUTO:{name}:END -->"
    if start not in doc or end not in doc:
        raise RuntimeError(f"Saknar HTML-markörer för {name}")
    a = doc.index(start) + len(start)
    b = doc.index(end, a)
    return doc[:a] + "\n" + content + "\n" + doc[b:]

def esc(value):
    return html.escape(str(value if value is not None else ""))

# Hitta rätt liga och Stoke via API:t, så ID:n inte behöver hårdkodas.
league = one(api("/leagues", {"name": "Championship", "country": "England", "season": SEASON}), "EFL Championship")
league_info = league.get("league", {})
league_id = league_info.get("id")
if not league_id:
    raise RuntimeError("Championship-ID saknas i API-svaret.")
team_result = one(api("/teams", {"search": "Stoke City"}), "Stoke City")
team = team_result.get("team", {})
team_id = team.get("id")
if not team_id:
    raise RuntimeError("Stoke City-ID saknas i API-svaret.")

# Tabell
standings_data = one(api("/standings", {"league": league_id, "season": SEASON}), "ligatabellen")
groups = standings_data.get("league", {}).get("standings", [])
rows = groups[0] if groups else []
if not rows:
    raise RuntimeError("API:t returnerade ingen tabell.")
table_html = []
for item in rows:
    t = item.get("team", {})
    stats = item.get("all", {})
    goals = item.get("goals", {})
    name = t.get("name", "Okänt lag")
    short = "".join(word[0] for word in name.split()[:3]).upper()[:3]
    cls = "stoke" if t.get("id") == team_id or name.lower() == "stoke city" else ""
    table_html.append(
        f'<tr class="{cls}"><td class="pos">{item.get("rank","")}</td>'
        f'<td class="club"><span class="badge {"stk" if cls else ""}">{esc(short)}</span>{esc(name)}</td>'
        f'<td>{stats.get("played",0)}</td><td>{stats.get("win",0)}</td><td>{stats.get("draw",0)}</td>'
        f'<td>{stats.get("lose",0)}</td><td>{goals.get("for",0)}</td><td>{goals.get("against",0)}</td>'
        f'<td>{item.get("goalsDiff",0)}</td><td><b>{item.get("points",0)}</b></td></tr>'
    )

# Uppdatera även de fyra sammanfattningsrutorna högst upp.
stoke_row = next((r for r in rows if r.get("team", {}).get("id") == team_id or r.get("team", {}).get("name", "").lower() == "stoke city"), None)
if stoke_row:
    st = stoke_row.get("all", {})
    gd = stoke_row.get("goalsDiff", 0)
    stats_html = (
        '<div class="stat"><strong>' + esc(stoke_row.get("rank", "–")) + ':a</strong><span>Placering</span></div>'
        '<div class="stat"><strong>' + esc(stoke_row.get("points", "–")) + '</strong><span>Poäng</span></div>'
        '<div class="stat"><strong>' + esc(st.get("played", "–")) + '</strong><span>Spelade matcher</span></div>'
        '<div class="stat"><strong>' + ( "+" if isinstance(gd, int) and gd > 0 else "" ) + esc(gd) + '</strong><span>Målskillnad</span></div>'
    )
else:
    stats_html = None

# Kommande matcher
fixtures = api("/fixtures", {"team": team_id, "season": SEASON, "next": "20"})
# Visa alltid matcherna i samma ordning som i det gamla spelschemat:
# närmast kommande match först, därefter stigande datum/tid.
upcoming = [
    f for f in fixtures
    if f.get("fixture", {}).get("status", {}).get("short") not in ("FT", "AET", "PEN")
]
upcoming.sort(
    key=lambda f: (
        f.get("fixture", {}).get("timestamp") is None,
        f.get("fixture", {}).get("timestamp") or 0
    )
)
fixture_html = []
left_fixture_html = []
right_fixture_html = []
for match in upcoming[:20]:
    f = match.get("fixture", {})
    try:
        dt = datetime.fromtimestamp(f.get("timestamp", 0), ZoneInfo("Europe/London"))
        date_text, time_text = dt.strftime("%d %b %Y"), dt.strftime("%H:%M")
    except Exception:
        date_text, time_text = "Datum ej angivet", ""
    home = match.get("teams", {}).get("home", {}).get("name", "")
    away = match.get("teams", {}).get("away", {}).get("name", "")
    venue = "Hemma" if match.get("teams", {}).get("home", {}).get("id") == team_id else "Borta"
    article = (
        f'<article class="fixture"><div class="date">{esc(date_text)}<small>{esc(time_text)} UK</small></div>'
        f'<div class="teams"><div>{esc(home)}</div><div>{esc(away)}</div></div><div class="venue">{venue}</div></article>'
    )
    fixture_html.append(article)
    # Säsongen 2026/27: till och med 6 februari i vänsterkolumnen.
    if dt.date() <= datetime(2027, 2, 6).date():
        left_fixture_html.append(article)
    else:
        right_fixture_html.append(article)
if not fixture_html:
    left_fixture_html = ['<p class="sub">Inga kommande matcher hittades i datakällan just nu.</p>']
    right_fixture_html = []

# Trupp
squad_result = one(api("/players/squads", {"team": team_id}), "Stokes spelartrupp")
players = squad_result.get("players", [])
if not players:
    raise RuntimeError("API:t returnerade ingen spelartrupp.")
position_map = {
    "Goalkeeper": "Målvakt", "Defender": "Försvarare",
    "Midfielder": "Mittfältare", "Attacker": "Anfallare"
}
squad_html = []
for player in sorted(players, key=lambda p: (p.get("number") is None, p.get("number") or 0, p.get("name",""))):
    pos = position_map.get(player.get("position"), player.get("position") or "Spelare")
    number = player.get("number")
    squad_html.append(
        f'<article class="player" data-position="{esc(pos)}"><span class="number">{esc(number if number is not None else "–")}</span>'
        f'<div><strong>{esc(player.get("name","Okänt namn"))}</strong><small>{esc(pos)}</small></div></article>'
    )

# Övergångar. API:t uppdaterar normalt denna endpoint flera gånger i veckan.
transfers = api("/transfers", {"team": team_id})
transfer_html = []
for item in transfers[:12]:
    player = item.get("player", {}).get("name", "Spelare")
    for move in item.get("transfers", []):
        date = move.get("date", "")
        typ = move.get("type", "Övergång")
        teams = move.get("teams", {})
        incoming = teams.get("in", {}).get("name", "")
        outgoing = teams.get("out", {}).get("name", "")
        if team.get("name") not in (incoming, outgoing) and "Stoke" not in (incoming + outgoing):
            continue
        if incoming and ("Stoke" in incoming):
            label = "In till Stoke"
        elif outgoing and ("Stoke" in outgoing):
            label = "Lämnar Stoke"
        else:
            label = typ
        transfer_html.append(
            f'<p><strong>{esc(player)}</strong> – {esc(label)}'
            f' <span class="sub">{esc(date)} · {esc(typ)}</span></p>'
        )
if not transfer_html:
    transfer_html = ['<p class="sub">Inga nya Stoke-övergångar rapporteras av datakällan just nu. Uppgifter kan komma med fördröjning.</p>']

with open(INDEX, encoding="utf-8") as f:
    document = f.read()
document = replace_block(document, "TABLE", "".join(table_html))
document = replace_block(document, "FIXTURES-LEFT", "".join(left_fixture_html))
document = replace_block(document, "FIXTURES-RIGHT", "".join(right_fixture_html))
document = replace_block(document, "SQUAD", "".join(squad_html))
if stats_html:
    document = re.sub(r'<div class="stats">.*?</div></div></section>', '<div class="stats">' + stats_html + '</div></div></section>', document, count=1, flags=re.S)
document = re.sub(
    r'<div class="panel" id="transfers">.*?</div>',
    '<div class="panel" id="transfers">' + "".join(transfer_html) + '</div>',
    document, count=1, flags=re.S
)
stamp = datetime.now(ZoneInfo("Europe/Stockholm")).strftime("%d %B %Y kl. %H:%M")
document = re.sub(r'Senast kontrollerad [^<]+', 'Senast uppdaterad ' + stamp, document, count=1)
with open(INDEX, "w", encoding="utf-8") as f:
    f.write(document)
print(f"Uppdaterat: {len(rows)} tabellag, {len(upcoming)} matcher, {len(players)} spelare, {len(transfer_html)} övergångsrader.")
