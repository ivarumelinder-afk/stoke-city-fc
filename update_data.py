#!/usr/bin/env python3
"""Uppdaterar Stoke-fansidans tabell och matcher från gratis källor."""
import json
import re
import urllib.request
from html import escape
from datetime import date, datetime
from html.parser import HTMLParser
from zoneinfo import ZoneInfo

FIXTURES_URL = "https://raw.githubusercontent.com/openfootball/football.json/master/2026-27/en.2.json"
TABLE_URL = "https://footballdata.cn/leagues/12/efl-championship/fixtures"
SCORERS_URL = "https://tactix.football/blog/championship-top-scorers"
CLEAN_SHEETS_URL = SCORERS_URL
RESULTS_URL = "https://www.11v11.com/teams/stoke-city/tab/matches/"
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


def fetch_text(url):
    request = urllib.request.Request(
        url, headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-GB,en;q=0.9",
        }
    )
    with urllib.request.urlopen(request, timeout=40) as response:
        return response.read().decode("utf-8", errors="replace")


def fetch_fixtures():
    return json.loads(fetch_text(FIXTURES_URL))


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



def parse_season_statistics(scorers_html, clean_sheets_html, results_html=None):
    """Läs Stoke-ledarna ur TACTIX separata tabeller och kontrollera källans struktur."""
    scorers_parser = TableParser()
    scorers_parser.feed(scorers_html)
    if len(scorers_parser.tables) < 2:
        raise RuntimeError("TACTIX-sidan saknar mål- och assisttabeller.")

    def stoke_rows(table):
        rows = []
        for cells in table:
            if len(cells) >= 5 and cells[2].strip().lower() == "stoke city":
                player = cells[1].strip()
                if player:
                    rows.append((player, number(cells[3])))
        return rows

    goal_rows = stoke_rows(scorers_parser.tables[0])
    assist_rows = stoke_rows(scorers_parser.tables[1])
    if not goal_rows or not assist_rows:
        raise RuntimeError("TACTIX-tabellerna saknar Stoke-spelarnas mål eller assist.")
    top_goals = max(value for _, value in goal_rows)
    top_scorers = sorted({name for name, value in goal_rows if value == top_goals})
    top_assists = max(value for _, value in assist_rows)
    top_assist_players = sorted({name for name, value in assist_rows if value == top_assists})

    # Behåll spelarvärdena individuellt så att spelarprofilerna kan visa verifierade siffror.
    player_stats = {}
    for name, goals in goal_rows:
        player_stats.setdefault(name, {})["goals"] = goals
    for name, assists in assist_rows:
        player_stats.setdefault(name, {})["assists"] = assists

    clean_parser = TableParser()
    clean_parser.feed(clean_sheets_html)
    clean_tables = clean_parser.tables
    if len(clean_tables) < 4:
        raise RuntimeError("TACTIX-sidan saknar tabellen för hållna nollor.")
    clean_rows = stoke_rows(clean_tables[3])
    for name, clean_sheets_value in clean_rows:
        player_stats.setdefault(name, {})["clean_sheets"] = clean_sheets_value
    clean_sheets = next(
        (value for name, value in clean_rows if "johansson" in name.lower()), None
    )
    if clean_sheets is None or not 0 <= clean_sheets <= 22:
        raise RuntimeError("TACTIX-tabellen saknar ett rimligt antal hållna nollor för Viktor Johansson.")

    form = ""
    if results_html:
        results_parser = TableParser()
        results_parser.feed(results_html)
        results = []
        for cells in results_parser.rows:
            if len(cells) < 5:
                continue
            result = cells[2].strip().upper()
            competition = cells[-1].strip().lower()
            if result in {"W", "D", "L"} and "league championship" in competition:
                results.append(result)
        if len(results) < 5:
            raise RuntimeError("Resultatkällan innehåller färre än fem verifierade ligamatcher.")
        form = "".join(results[-5:])

    return {
        "goals_players": top_scorers,
        "goals": top_goals,
        "assists_players": top_assist_players,
        "assists": top_assists,
        "clean_sheets_player": "Viktor Johansson",
        "clean_sheets": clean_sheets,
        "player_stats": player_stats,
        "form": form,
    }

def fetch_season_statistics():
    tactix_html = fetch_text(SCORERS_URL)
    return parse_season_statistics(tactix_html, tactix_html)


def build_season_stats(stats):
    form_labels = {"W": "V", "D": "O", "L": "F"}
    form_display = " ".join(form_labels[result] for result in stats["form"])
    cards = [
        (" & ".join(stats["goals_players"]), str(stats["goals"]) + " mål var", "Flest mål"),
        (" & ".join(stats["assists_players"]), str(stats["assists"]) + " assist var", "Flest assist"),
        (stats["clean_sheets_player"], str(stats["clean_sheets"]) + " nollor", "Flest nollor · Championship"),
        (form_display, "Senaste fem ligamatcherna · äldst → nyast", "Lagets form"),
    ]
    return "".join(
        '<div class="stat"><strong>' + escape(value) + '<small>' + escape(detail) +
        '</small></strong><span>' + escape(label) + '</span></div>'
        for value, detail, label in cards
    )


def build_player_stats_script(stats):
    """Skriv verifierade spelarsiffror till en separat datafil i sidans HTML."""
    payload = json.dumps(stats.get("player_stats", {}), ensure_ascii=False, separators=(",", ":"))
    return "window.STOKE_PLAYER_STATS = " + payload + ";"


def build_season_stats_source():
    return (
        'Mål och assist: <a href="' + SCORERS_URL +
        '" target="_blank" rel="noopener noreferrer">TopScorersFootball</a>. '
        'Hållna nollor: <a href="' + CLEAN_SHEETS_URL +
        '" target="_blank" rel="noopener noreferrer">TACTIX – Championship clean sheets</a> (data t.o.m. 19 dec 2026). '
        'Form: <a href="' + RESULTS_URL +
        '" target="_blank" rel="noopener noreferrer">11v11 – Stoke Citys matchresultat</a>.'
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
    return (
        '<div class="feature-kicker">Senaste resultat · ' + date_text + '</div>'
        + '<h3>' + home + ' ' + str(score[0]) + '–' + str(score[1]) + ' ' + away + '</h3>'
        + '<p class="result-note">Slutresultat · källa: OpenFootball (football.json).</p>'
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
            f'<td class="club"><span class="badge {"stk" if is_stoke else ""}">{short_name(name)}</span>{clean_name(name)}</td>'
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
    for match in upcoming[:20]:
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
    standings = fetch_standings()
    payload = fetch_fixtures()
    matches = payload.get("matches", [])
    if not matches:
        raise RuntimeError("Matchkällan returnerade inga matcher.")

    table_html, stoke, team_count = build_table(standings)
    left_html, right_html, fixture_count = build_fixtures(matches, today)
    result_html = build_latest_result(matches, today)
    form_html = build_form(matches, today)
    season_stats = None
    try:
        season_stats = fetch_season_statistics()
        print("Hämtade säsongsstatistik från TACTIX.")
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
