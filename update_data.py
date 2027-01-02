#!/usr/bin/env python3
"""Uppdaterar Stoke-fansidans tabell och matcher från gratis källor."""
import csv
import io
import json
import re
import time
import urllib.error
import urllib.request
from html import escape
from datetime import date, datetime
from html.parser import HTMLParser
from zoneinfo import ZoneInfo

FIXTURES_URL = "https://raw.githubusercontent.com/openfootball/football.json/master/2026-27/en.2.json"
TABLE_URL = "https://footballdata.cn/leagues/12/efl-championship/fixtures"
GOALS_URL = "https://raw.githubusercontent.com/nightlydata-official/english-football-analytics-open-data/main/data/goals.csv"
TABLE_STATS_URL = "https://raw.githubusercontent.com/nightlydata-official/english-football-analytics-open-data/main/data/table.csv"
STATS_URL = "https://matchdaynightly.com/championship/stats"
STOKE_ASSISTS = {
    "Ben Wilmot": 0, "Luke Graham": 0, "Ben Johnson": 1,
    "Ethan Galbraith": 6, "Jack McGlynn": 4, "Bosun Lawal": 0,
    "Justin Devenny": 0, "Djibril Soumaré": 1, "George Hirst": 1,
    "Luca Bombino": 2, "Eric Bocat": 2, "Bae Jun-Ho": 0,
    "Maksym Talovierov": 0, "Million Manhoef": 1, "Junior Tchamadeu": 1,
    "Róbert Boženík": 1, "Sam Gallagher": 1, "Lamine Cissé": 1,
    "Svante Ingelsson": 0, "Tomáš Rigo": 1, "Ben Gibson": 0,
    "Ben Pearson": 0, "Tyler Martin": 0, "Aaron Cresswell": 0,
}
RESULTS_URL = "https://www.11v11.com/teams/stoke-city/option/fixtures/"
INDEX = "index.html"
STOKE = "Stoke City FC"
MONTHS = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"]


class TableParser(HTMLParser):
    """Plockar ut både alla tabellrader och rader per HTML-tabell."""
    def __init__(self):
        super().__init__()
        self.rows = []
        self.tables = []
        self.table = None
        self.row = None
        self.cell = None

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag == "table":
            self.table = []
        elif tag == "tr":
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            self.cell = []
        elif tag == "br" and self.cell is not None:
            self.cell.append(" ")

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in ("td", "th") and self.cell is not None and self.row is not None:
            self.row.append(" ".join("".join(self.cell).split()))
            self.cell = None
        elif tag == "tr" and self.row is not None:
            if self.row:
                self.rows.append(self.row)
                if self.table is not None:
                    self.table.append(self.row)
            self.row = None
            self.cell = None
        elif tag == "table" and self.table is not None:
            self.tables.append(self.table)
            self.table = None


def fetch_text(url, retries=3, retry_delay=2):
    """Hämta text med exponentiell retry vid tillfälliga nätverksfel och HTTP 5xx."""
    request = urllib.request.Request(
        url, headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-GB,en;q=0.9",
        }
    )
    for attempt in range(retries + 1):
        try:
            with urllib.request.urlopen(request, timeout=40) as response:
                return response.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as error:
            retryable = error.code in (408, 429) or 500 <= error.code <= 599
            if not retryable or attempt >= retries:
                raise
        except (urllib.error.URLError, TimeoutError, OSError):
            if attempt >= retries:
                raise
        time.sleep(retry_delay * (2 ** attempt))
    raise RuntimeError("Hämtningen misslyckades utan ett specificerat nätverksfel.")


def fetch_fixtures():
    return json.loads(fetch_text(FIXTURES_URL))



class ResultTextParser(HTMLParser):
    """Samla matchrader från 11v11:s publika resultatsida."""
    def __init__(self):
        super().__init__()
        self.lines = []
        self.current = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() in {"li", "tr", "p", "br", "h2", "h3"}:
            if self.current:
                self.lines.append(" ".join(" ".join(self.current).split()))
                self.current = []

    def handle_data(self, data):
        if data and data.strip():
            self.current.append(data.strip())

    def handle_endtag(self, tag):
        if tag.lower() in {"li", "tr", "p", "h2", "h3"} and self.current:
            self.lines.append(" ".join(" ".join(self.current).split()))
            self.current = []

    def text_lines(self):
        if self.current:
            self.lines.append(" ".join(" ".join(self.current).split()))
            self.current = []
        return self.lines


# Verifierade brittiska avsparkstider och flyttad matchdag. Tiderna konverteras
# senare med ZoneInfo till Europe/Stockholm; klockslagen här är UK-lokal tid.
# EFL:s TV-urval 5 nov 2026 bekräftar 16 jan och 22 jan; övriga är publicerade
# spelschematider kontrollerade mot flera aktuella fixturelistor 29 dec 2026.
VERIFIED_FIXTURE_UPDATES = {
    ("west bromwich albion", "stoke city"): ("2027-01-01", "15:00"),
    ("stoke city", "derby county"): ("2027-01-16", "12:30"),
    ("preston north end", "stoke city"): ("2027-01-22", "20:00"),
    ("stoke city", "blackburn rovers"): ("2027-01-26", "19:45"),
    ("stoke city", "portsmouth"): ("2027-01-30", "15:00"),
    ("birmingham city", "stoke city"): ("2027-02-06", "15:00"),
    ("stoke city", "watford"): ("2027-02-13", "15:00"),
    # Stoke City FC:s officiella matchlista: Middlesbrough flyttad till 16 feb.
    ("middlesbrough", "stoke city"): ("2027-02-16", "19:45"),
    ("sheffield united", "stoke city"): ("2027-02-20", "12:30"),
    ("stoke city", "bolton wanderers"): ("2027-02-27", "15:00"),
    ("stoke city", "southampton"): ("2027-03-03", "19:45"),
    ("swansea city", "stoke city"): ("2027-03-06", "15:00"),
    ("stoke city", "west ham united"): ("2027-03-13", "15:00"),
    ("queens park rangers", "stoke city"): ("2027-03-16", "19:45"),
    ("wrexham", "stoke city"): ("2027-03-20", "15:00"),
    ("stoke city", "burnley"): ("2027-04-03", "15:00"),
    ("stoke city", "cardiff city"): ("2027-04-06", "19:45"),
    ("charlton athletic", "stoke city"): ("2027-04-10", "15:00"),
    ("stoke city", "wolverhampton wanderers"): ("2027-04-17", "15:00"),
    ("norwich city", "stoke city"): ("2027-04-20", "19:45"),
    ("stoke city", "lincoln city"): ("2027-04-24", "15:00"),
    ("millwall", "stoke city"): ("2027-05-01", "12:30"),
}



VERIFIED_STOKE_RESULT = {
    "date": "2026-12-29",
    "time": "19:45",
    "team1": "Bristol City",
    "team2": "Stoke City",
    "score": {"ft": [0, 3]},
}
VERIFIED_STOKE_GOALS = (
    ("Bae Jun-Ho", "2026-12-29"),
    ("Bosun Lawal", "2026-12-29"),
    ("Justin Devenny", "2026-12-29"),
)
VERIFIED_STOKE_GOAL_DETAILS = (
    ("51′", "Bae Jun-ho"),
    ("69′", "Bosun Lawal", "Ethan Galbraith"),
    ("78′", "Justin Devenny", "Ben Johnson"),
)
VERIFIED_STANDINGS_SNAPSHOT = (
    ("Middlesbrough",24,14,6,4,44,27,17,48),
    ("Stoke City",24,14,3,7,36,27,9,45),
    ("Wolverhampton Wanderers",24,12,8,4,40,26,14,44),
    ("West Bromwich Albion",24,12,7,5,34,26,8,43),
    ("Birmingham City",24,11,6,7,42,30,12,39),
    ("West Ham United",24,10,8,6,48,29,19,38),
    ("Swansea City",24,10,7,7,39,32,7,37),
    ("Norwich City",24,10,6,8,46,34,12,36),
    ("Sheffield United",24,9,9,6,36,28,8,36),
    ("Southampton",24,11,6,7,41,32,9,35),
    ("Wrexham",24,9,8,7,28,26,2,35),
    ("Queens Park Rangers",24,8,10,6,34,29,5,34),
    ("Bolton Wanderers",24,10,3,11,38,44,-6,33),
    ("Blackburn Rovers",24,9,5,10,32,36,-4,32),
    ("Cardiff City",24,8,7,9,44,45,-1,31),
    ("Millwall",24,8,6,10,35,38,-3,30),
    ("Portsmouth",24,8,6,10,29,32,-3,30),
    ("Charlton Athletic",24,7,7,10,24,33,-9,28),
    ("Watford",24,5,7,12,26,42,-16,22),
    ("Lincoln City",24,5,7,12,22,38,-16,22),
    ("Derby County",24,4,9,11,23,40,-17,21),
    ("Burnley",24,3,11,10,32,45,-13,20),
    ("Bristol City",24,5,5,14,21,45,-24,20),
    ("Preston North End",24,4,7,13,29,39,-10,19),
)


def apply_verified_stoke_result(matches):
    """Säkerställ att den verifierade 3–0-segern finns i alla matchflöden."""
    updated = [dict(match) for match in matches]
    target = next((match for match in updated
                   if match.get("date") == VERIFIED_STOKE_RESULT["date"]
                   and fixture_pair(match) == fixture_pair(VERIFIED_STOKE_RESULT)), None)
    if target is None:
        updated.append(dict(VERIFIED_STOKE_RESULT))
    else:
        target["score"] = dict(VERIFIED_STOKE_RESULT["score"])
        target["time"] = VERIFIED_STOKE_RESULT["time"]
    return sorted(updated, key=lambda match: (match.get("date", ""), match.get("time", "99:99")))


def apply_verified_standings_snapshot(standings, today):
    """Använd den verifierade tabellen efter omgång 24 om upstream-tabellen är föråldrad."""
    if today > date(2026, 12, 31):
        return standings
    stoke = next((team for team in standings if team["name"].lower().startswith("stoke city")), None)
    if stoke and stoke.get("played") == 24 and stoke.get("points") == 45 and stoke.get("gf") == 36:
        return standings
    return [
        {"rank": rank, "name": name, "played": played, "win": wins, "draw": draws,
         "lose": losses, "gf": gf, "ga": ga, "gd": gd, "points": points}
        for rank, (name, played, wins, draws, losses, gf, ga, gd, points)
        in enumerate(VERIFIED_STANDINGS_SNAPSHOT, start=1)
    ]


def apply_verified_match_player_stats(stats):
    """Lägg till verifierade mål/assist från Bristol-matchen om CSV-källan är äldre."""
    last = stats.get("goals_updated_through", "")
    try:
        last_date = datetime.strptime(last, "%d %b %Y").date()
    except ValueError:
        last_date = date.min
    players = stats.setdefault("player_stats", {})
    if last_date < date(2026, 12, 29):
        for player, _match_date in VERIFIED_STOKE_GOALS:
            current = players.setdefault(player, {})
            current["goals"] = current.get("goals", 0) + 1
        stats["goals_updated_through"] = "29 dec 2026"
    clean_sheets_updated_through = stats.get("clean_sheets_updated_through", "21 dec 2026")
    try:
        clean_sheets_date = datetime.strptime(clean_sheets_updated_through, "%d %b %Y").date()
    except ValueError:
        clean_sheets_date = date.min
    if stats.get("clean_sheets") is not None and clean_sheets_date < date(2026, 12, 29):
        # Viktor Johansson startade och höll nollan i 3–0-segern mot Bristol City.
        stats["clean_sheets"] = int(stats["clean_sheets"]) + 1
        players.setdefault("Viktor Johansson", {})["clean_sheets"] = stats["clean_sheets"]
        stats["clean_sheets_updated_through"] = "29 dec 2026"

    for player, value in STOKE_ASSISTS.items():
        players.setdefault(player, {})["assists"] = value
    stats["assists_players"] = sorted(
        name for name, value in STOKE_ASSISTS.items()
        if value == max(STOKE_ASSISTS.values())
    )
    stats["assists"] = max(STOKE_ASSISTS.values())
    top_goals = max((value.get("goals", 0) for value in players.values()), default=0)
    stats["goals_players"] = sorted(
        name for name, value in players.items() if value.get("goals") == top_goals
    )
    stats["goals"] = top_goals
    return stats


def fixture_pair(match):
    return (
        clean_name(match.get("team1", "")).lower(),
        clean_name(match.get("team2", "")).lower(),
    )


def apply_verified_fixture_updates(matches):
    """Fyll i verifierade brittiska avsparkstider och flyttade speldatum."""
    updated = []
    for original in matches:
        match = dict(original)
        pair = fixture_pair(match)
        correction = VERIFIED_FIXTURE_UPDATES.get(pair)
        if correction and not finished_score(match, date(2027, 5, 31)):
            match["date"], match["time"] = correction
            match["time_source"] = "Verifierat publicerat spelschema"
        updated.append(match)
    # EFL:s officiella säsongslista bekräftar de två sista omgångarna.
    # Lägg till dem om den öppna JSON-källan saknar någon av dem.
    for fixture in (
        {"date": "2027-04-24", "time": "15:00", "team1": "Stoke City", "team2": "Lincoln City"},
        {"date": "2027-05-01", "time": "12:30", "team1": "Millwall", "team2": "Stoke City"},
    ):
        if not any(match.get("date") == fixture["date"] and fixture_pair(match) == fixture_pair(fixture) for match in updated):
            updated.append(dict(fixture))
    return updated


def parse_11v11_results(html):
    """Läs färdigspelade Stoke-resultat ur 11v11:s publika resultatsida."""
    parser = ResultTextParser()
    parser.feed(html or "")
    results = []
    row_pattern = re.compile(
        r"(?P<date>\d{1,2}\s+[A-Za-z]{3}\s+20\d{2})\s*\|?\s*"
        r"(?P<home>[^|]{2,80}?)\s+v\s+(?P<away>[^|]{2,80}?)\s*\|?\s*"
        r"(?P<home_goals>\d{1,2})\s*[-–]\s*(?P<away_goals>\d{1,2})\b",
        re.IGNORECASE,
    )
    for line in parser.text_lines():
        match = row_pattern.search(line)
        if not match:
            continue
        home, away = match.group("home").strip(), match.group("away").strip()
        if not (is_stoke_team(home) or is_stoke_team(away)):
            continue
        try:
            played = datetime.strptime(match.group("date"), "%d %b %Y").date()
        except ValueError:
            continue
        results.append({
            "date": played.isoformat(),
            "team1": home,
            "team2": away,
            "score": {"ft": [int(match.group("home_goals")), int(match.group("away_goals"))]},
        })
    return results


def merge_match_results(matches, supplemental_results):
    """Lägg till verifierade resultat utan att ersätta befintliga slutresultat."""
    merged = [dict(match) for match in matches]
    for supplement in supplemental_results:
        pair = fixture_pair(supplement)
        existing = next(
            (match for match in merged
             if fixture_pair(match) == pair and match.get("date") == supplement.get("date")),
            None,
        )
        if existing is None:
            merged.append(dict(supplement))
        elif finished_score(existing, date(2027, 5, 31)) is None:
            existing["score"] = supplement["score"]
    return sorted(merged, key=lambda match: (match.get("date", ""), match.get("time", "99:99")))


def fetch_recent_results():
    html = fetch_text(RESULTS_URL)
    results = parse_11v11_results(html)
    if not results:
        raise RuntimeError("11v11-sidan gav inga verifierbara Stoke-resultat.")
    return results


def build_match_supplement_script(matches):
    """Bädda in verifierade resultat och matchtidskorrigeringar för Matchcenter."""
    payload = [
        {
            "date": match["date"],
            "time": match.get("time"),
            "team1": match["team1"],
            "team2": match["team2"],
            **({"score": match["score"]} if finished_score(match, date(2027, 5, 31)) is not None else {}),
        }
        for match in matches
        if is_stoke_team(match.get("team1")) or is_stoke_team(match.get("team2"))
    ]
    return "window.STOKE_MATCH_SUPPLEMENT = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";"

def number(value):
    match = re.search(r"-?\d+", value.replace(",", ""))
    if not match:
        raise ValueError("Saknar siffervärde i tabellcellen: " + value)
    return int(match.group(0))


def fetch_standings():
    html = fetch_text(TABLE_URL)
    parser = TableParser()
    parser.feed(html)

    candidates = []
    for cells in parser.rows:
        if len(cells) < 10:
            continue
        try:
            rank = number(cells[0])
            values = [number(value) for value in cells[2:10]]
        except ValueError:
            continue
        if not 1 <= rank <= 24 or not cells[1]:
            continue
        candidates.append((rank, cells[1], values))

    groups = []
    current = []
    for item in candidates:
        rank = item[0]
        if rank == 1:
            if current:
                groups.append(current)
            current = [item]
        elif current and rank == len(current) + 1:
            current.append(item)
        else:
            if current:
                groups.append(current)
            current = []
    if current:
        groups.append(current)

    for group in groups:
        if len(group) != 24:
            continue
        names = [item[1].lower() for item in group]
        if not any(name == "stoke city" or name.startswith("stoke city ") for name in names):
            continue
        result = []
        for rank, name, values in group:
            played, wins, draws, losses, gf, ga, gd, points = values
            result.append({
                "rank": rank, "name": name, "played": played,
                "win": wins, "draw": draws, "lose": losses,
                "gf": gf, "ga": ga, "gd": gd, "points": points
            })
        return result

    raise RuntimeError(
        "Kunde inte hitta en komplett Championship-tabell med 24 lag och Stoke City. "
        "Den gamla tabellen lämnas orörd."
    )



def parse_season_statistics(goals_csv, table_csv):
    """Räkna Stoke-spelarnas ligamål ur den öppna Championship-händelsedatabasen."""
    reader = csv.DictReader(io.StringIO(goals_csv))
    required = {"competition", "season", "club", "scorer", "goal_kind"}
    if not reader.fieldnames or not required.issubset(set(reader.fieldnames)):
        raise RuntimeError("Målkällan saknar nödvändiga CSV-kolumner.")

    player_stats = {}
    own_goals_for_stoke = 0
    for row in reader:
        if (
            row.get("competition") != "Championship"
            or row.get("season") != "2026"
            or row.get("club") != "Stoke City"
        ):
            continue
        kind = (row.get("goal_kind") or "").strip().lower()
        if kind in {"own goal", "own_goal"}:
            own_goals_for_stoke += 1
            continue
        if kind not in {"goal", "penalty"}:
            continue
        player = (row.get("scorer") or "").strip()
        if not player:
            continue
        stats = player_stats.setdefault(player, {})
        stats["goals"] = stats.get("goals", 0) + 1

    if not player_stats:
        raise RuntimeError("Målkällan innehåller inga verifierade Stoke-mål för Championship 2026/27.")

    table_reader = csv.DictReader(io.StringIO(table_csv))
    table_required = {"competition", "club", "goals_for", "clean_sheets"}
    if not table_reader.fieldnames or not table_required.issubset(set(table_reader.fieldnames)):
        raise RuntimeError("Tabellkällan saknar nödvändiga Championship-kolumner.")
    stoke_row = next(
        (row for row in table_reader if row.get("competition") == "Championship" and row.get("club") == "Stoke City"),
        None,
    )
    if stoke_row is None:
        raise RuntimeError("Tabellkällan saknar Stoke City.")
    team_goals = int(stoke_row["goals_for"])
    team_clean_sheets = int(stoke_row["clean_sheets"])
    player_goal_total = sum(values.get("goals", 0) for values in player_stats.values())
    if player_goal_total + own_goals_for_stoke != team_goals:
        raise RuntimeError(
            f"Spelarmål ({player_goal_total}) + självmål ({own_goals_for_stoke}) "
            f"stämmer inte med Stokes tabellmål ({team_goals}); statistikuppdateringen stoppas."
        )

    last_match_date = max(
        row["date_uk"]
        for row in csv.DictReader(io.StringIO(goals_csv))
        if row.get("competition") == "Championship" and row.get("date_uk")
    )
    last_date = date.fromisoformat(last_match_date)
    goals_updated_through = f"{last_date.day} {MONTHS[last_date.month - 1]} {last_date.year}"

    # Matchday Nightly: Stoke-truppens Championship-assist genom 21 dec 2026.
    # 0 är uttryckligen publicerat som 0 A för spelare med ligaframträdanden.
    # Spelare utan framträdanden eller utan verifierad rad lämnas utan värde.
    assist_stats = STOKE_ASSISTS
    for player, value in assist_stats.items():
        player_stats.setdefault(player, {})["assists"] = value

    clean_sheets_player = "Viktor Johansson"
    # Den publicerade individuella målvaktslistan anger 8 för Johansson.
    # Kontrollera samtidigt att lagets öppna tabell visar samma antal.
    clean_sheets = 8 if team_clean_sheets == 8 else None
    if clean_sheets is not None:
        player_stats.setdefault(clean_sheets_player, {})["clean_sheets"] = clean_sheets

    top_goals = max(values["goals"] for values in player_stats.values() if "goals" in values)
    top_scorers = sorted(
        name for name, values in player_stats.items() if values.get("goals") == top_goals
    )
    top_assists = max(assist_stats.values())
    top_assist_players = sorted(
        name for name, value in assist_stats.items() if value == top_assists
    )

    return {
        "goals_players": top_scorers,
        "goals": top_goals,
        "own_goals_for": own_goals_for_stoke,
        "assists_players": top_assist_players,
        "assists": top_assists,
        "clean_sheets_player": clean_sheets_player,
        "clean_sheets": clean_sheets,
        "clean_sheets_updated_through": "21 dec 2026" if clean_sheets is not None else "",
        "player_stats": player_stats,
        "goals_updated_through": goals_updated_through,
        "complete_goals": True,
        "form": "",
    }


def fetch_season_statistics():
    goals_csv = fetch_text(GOALS_URL)
    table_csv = fetch_text(TABLE_STATS_URL)
    return parse_season_statistics(goals_csv, table_csv)


def build_season_stats(stats):
    clean_sheets_display = (
        str(stats["clean_sheets"]) if stats.get("clean_sheets") is not None else "Ej verifierat"
    )
    cards = [
        (" & ".join(stats["goals_players"]), str(stats["goals"]) + " mål var", "Flest mål"),
        (" & ".join(stats["assists_players"]), str(stats["assists"]) + " assist var", "Flest assist"),
        (stats["clean_sheets_player"], clean_sheets_display + " nollor", "Flest nollor · Championship"),
    ]
    return "".join(
        '<div class="stat"><strong>' + escape(value) + '</strong><small class="stat-detail">' +
        escape(detail) + '</small><span>' + escape(label) + '</span></div>'
        for value, detail, label in cards
    )


def build_player_stats_script(stats):
    """Skriv verifierade spelarvärden och källdatum till spelarprofilerna."""
    payload = {
        "players": stats.get("player_stats", {}),
        "meta": {
            "complete_goals": stats.get("complete_goals", False),
            "goals_updated_through": stats.get("goals_updated_through", "—"),
            "assists_updated_through": "29 dec 2026",
            "clean_sheets_updated_through": stats.get("clean_sheets_updated_through", "—"),
        },
    }
    return "window.STOKE_PLAYER_STATS = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";"


def build_season_stats_source():
    return (
        'Mål: <a href="https://github.com/nightlydata-official/english-football-analytics-open-data" '
        'target="_blank" rel="noopener noreferrer">Matchday Nightly – öppen matchdatabas (CC BY 4.0)</a>. '
        'Assist och hållna nollor: <a href="' + STATS_URL +
        '" target="_blank" rel="noopener noreferrer">Matchday Nightly – Championship-statistik</a>. '
        'Spelaruppgifter: <a href="https://www.footballsquads.co.uk/eng/2026-2027/flcham/stoke.htm" target="_blank" rel="noopener noreferrer">FootballSquads 2026/27</a>. '
        'Matchtillägg: Viktor Johansson startade och höll nollan mot Bristol City den 29 december 2026; '
        '<a href="https://www.skysports.com/football/bristol-city-vs-stoke-city/teams/6374861515823063232" target="_blank" rel="noopener noreferrer">bekräftad startelva</a>.'
    )


def build_season_form(form):
    labels = {"W": ("V", "Vinst"), "D": ("O", "Oavgjort"), "L": ("F", "Förlust")}
    pills = []
    for result in form:
        short, title = labels[result]
        pills.append('<span class="form-pill" title="' + title + '">' + short + '</span>')
    return '<span class="form-pill">Senaste fem ligamatcherna (äldst → nyast):</span>' + "".join(pills)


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


def is_stoke_team(name):
    return isinstance(name, str) and name.lower().startswith("stoke city")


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


def stoke_matches_with_scores(matches, today):
    completed = []
    for match in matches:
        if not (is_stoke_team(match.get("team1")) or is_stoke_team(match.get("team2"))):
            continue
        score = finished_score(match, today)
        if score is not None:
            completed.append((match, score))
    return sorted(completed, key=lambda item: item[0]["date"], reverse=True)


def build_latest_result(matches, today):
    completed = stoke_matches_with_scores(matches, today)
    if not completed:
        return '<div class="feature-kicker">Senaste resultat</div><p>Inget verifierat slutresultat finns i den anslutna matchkällan ännu.</p>'
    match, score = completed[0]
    d = date.fromisoformat(match["date"])
    date_text = str(d.day) + " " + MONTHS[d.month - 1] + " " + str(d.year)
    home = escape(clean_name(match["team1"]))
    away = escape(clean_name(match["team2"]))
    details = ""
    if match.get("date") == "2026-12-29" and fixture_pair(match) == fixture_pair(VERIFIED_STOKE_RESULT):
        details = '<p class="result-note">Mål: 51′ Bae Jun-ho · 69′ Bosun Lawal (Ethan Galbraith) · 78′ Justin Devenny (Ben Johnson).</p>'
    return (
        '<div class="feature-kicker">Senaste resultat · ' + date_text + '</div>'
        + '<h3>' + home + ' ' + str(score[0]) + '–' + str(score[1]) + ' ' + away + '</h3>'
        + '<p class="result-note">Slutresultat · verifierat via matchkällor.</p>' + details
    )


def build_form(matches, today):
    completed = stoke_matches_with_scores(matches, today)[:5]
    if not completed:
        return '<span class="form-pill">Form: inga verifierade resultat</span>'
    pills = []
    for match, score in reversed(completed):
        stoke_home = is_stoke_team(match.get("team1"))
        stoke_goals, opponent_goals = (score[0], score[1]) if stoke_home else (score[1], score[0])
        result = "V" if stoke_goals > opponent_goals else "O" if stoke_goals == opponent_goals else "F"
        opponent = clean_name(match["team2"] if stoke_home else match["team1"])
        pills.append('<span class="form-pill" title="' + escape(opponent) + ': ' + str(stoke_goals) + '–' + str(opponent_goals) + '">' + result + '</span>')
    return '<span class="form-pill">Senaste matcherna (äldst → nyast):</span>' + ''.join(pills)


def build_form_codes(matches, today):
    """Returnera lagets senaste fem ligamatcher som W/D/L i kronologisk ordning."""
    completed = stoke_matches_with_scores(matches, today)[:5]
    codes = []
    for match, score in reversed(completed):
        stoke_home = is_stoke_team(match.get("team1"))
        stoke_goals, opponent_goals = (score[0], score[1]) if stoke_home else (score[1], score[0])
        codes.append("W" if stoke_goals > opponent_goals else "D" if stoke_goals == opponent_goals else "L")
    return "".join(codes)

def build_table(standings):
    rows = []
    stoke_row = None
    for team in standings:
        name = team["name"]
        is_stoke = name.lower().startswith("stoke city")
        rank = team["rank"]
        gd = team["gd"]
        row = (
            f'<tr class="{"stoke" if is_stoke else ""}"><td class="pos">{rank}</td>'
            f'<td class="club"><span class="badge {"stk" if is_stoke else ""}">{short_name(name)}</span>{clean_name(name)}{"<sup>*</sup>" if clean_name(name).casefold() == "southampton" else ""}</td>'
            f'<td>{team["played"]}</td><td>{team["win"]}</td><td>{team["draw"]}</td><td>{team["lose"]}</td>'
            f'<td>{team["gf"]}</td><td>{team["ga"]}</td><td>{gd}</td><td><b>{team["points"]}</b></td></tr>'
        )
        rows.append(row)
        if is_stoke:
            stoke_row = (rank, team, gd)
    if stoke_row is None:
        raise RuntimeError("Stoke City saknas i den hämtade tabellen.")
    return "".join(rows), stoke_row, len(standings)


def swedish_kickoff(date_text, time_text):
    """Konvertera brittisk lokal avsparkstid till svensk tid med sommar-/vintertid."""
    if not time_text or not re.fullmatch(r"\d{1,2}:\d{2}", str(time_text)):
        return "Tid ej bekräftad"
    kickoff = datetime.strptime(date_text + " " + time_text, "%Y-%m-%d %H:%M")
    kickoff = kickoff.replace(tzinfo=ZoneInfo("Europe/London"))
    return kickoff.astimezone(ZoneInfo("Europe/Stockholm")).strftime("%H:%M")


def build_fixtures(matches, today):
    upcoming = []
    for match in matches:
        match_date = date.fromisoformat(match["date"])
        if match_date < today or finished_score(match, today) is not None:
            continue
        if not (is_stoke_team(match.get("team1")) or is_stoke_team(match.get("team2"))):
            continue
        upcoming.append(match)
    upcoming.sort(key=lambda m: (m["date"], m.get("time", "23:59")))
    left, right = [], []
    for match in upcoming:
        d = date.fromisoformat(match["date"])
        date_text = f"{d.day} {MONTHS[d.month - 1]} {d.year}"
        time_text = swedish_kickoff(match["date"], match.get("time", ""))
        time_label = time_text if time_text == "Tid ej bekräftad" else time_text + " svensk tid"
        home, away = clean_name(match["team1"]), clean_name(match["team2"])
        venue = "Hemma" if is_stoke_team(match["team1"]) else "Borta"
        article = (
            f'<article class="fixture"><div class="date">{date_text}<small>{time_label}</small></div>'
            f'<div class="teams"><div>{home}</div><div>{away}</div></div><div class="venue">{venue}</div></article>'
        )
        (left if d <= date(2027, 2, 6) else right).append(article)
    if not left and not right:
        left = ['<p class="sub">Inga kommande matcher hittades i datakällan just nu.</p>']
    return "".join(left), "".join(right), len(upcoming)


def main():
    today = datetime.now(ZoneInfo("Europe/London")).date()
    try:
        standings = apply_verified_standings_snapshot(fetch_standings(), today)
    except Exception as error:
        if today > date(2026, 12, 31):
            raise
        print("VARNING: tabellkällan kunde inte hämtas; använder verifierad tabell efter omgång 24: " + str(error))
        standings = apply_verified_standings_snapshot([], today)
    payload = fetch_fixtures()
    matches = payload.get("matches", [])
    if not matches:
        raise RuntimeError("Matchkällan returnerade inga matcher.")

    matches = apply_verified_fixture_updates(matches)
    try:
        supplemental_results = fetch_recent_results()
        matches = merge_match_results(matches, supplemental_results)
        print(f"Hämtade {len(supplemental_results)} verifierade Stoke-resultat från 11v11.")
    except Exception as error:
        print("VARNING: 11v11-resultat kunde inte hämtas; använder OpenFootball-data: " + str(error))
    matches = apply_verified_stoke_result(matches)

    table_html, stoke, team_count = build_table(standings)
    left_html, right_html, fixture_count = build_fixtures(matches, today)
    result_html = build_latest_result(matches, today)
    form_html = build_form(matches, today)
    season_stats = None
    try:
        season_stats = apply_verified_match_player_stats(fetch_season_statistics())
        season_stats["form"] = build_form_codes(matches, today)
        print("Hämtade säsongsstatistik från öppna datakällor.")
    except Exception as error:
        print("VARNING: Säsongsstatistiken kunde inte uppdateras: " + str(error))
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
    document = replace_block(document, "RESULT", result_html)
    if season_stats:
        document = replace_block(document, "SEASON-STATS", build_season_stats(season_stats))
        document = replace_block(document, "SEASON-STATS-SOURCE", build_season_stats_source())
        document = replace_block(document, "PLAYER-STATS", build_player_stats_script(season_stats))
    document = replace_block(document, "MATCH-SUPPLEMENT", build_match_supplement_script(matches))
    document = replace_block(document, "FORM", form_html)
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
    document = re.sub(
        r'Senast (?:kontrollerad|uppdaterad) [^<]+',
        'Senast uppdaterad ' + stamp, document, count=1
    )
    with open(INDEX, "w", encoding="utf-8") as file:
        file.write(document)
    print(
        f"Uppdaterat: {team_count} lag, Stoke {stoke_stats['played']} spelade matcher, "
        f"{stoke_stats['points']} poäng, placering {rank}, {fixture_count} kommande matcher."
    )


if __name__ == "__main__":
    main()
