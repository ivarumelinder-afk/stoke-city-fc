import unittest
import re
import urllib.error
from unittest import mock
from datetime import date

import update_data


class FetchRetryTests(unittest.TestCase):
    def test_fetch_text_retries_temporary_http_503(self):
        response = mock.MagicMock()
        response.__enter__.return_value.read.return_value = b"ok"
        temporary_error = urllib.error.HTTPError("https://example.test/data", 503, "Service Unavailable", None, None)
        with mock.patch.object(update_data.urllib.request, "urlopen", side_effect=[temporary_error, response]) as urlopen, mock.patch.object(update_data.time, "sleep") as sleep:
            self.assertEqual(update_data.fetch_text("https://example.test/data"), "ok")
        self.assertEqual(urlopen.call_count, 2)
        sleep.assert_called_once_with(2)

    def test_fetch_text_does_not_retry_permanent_http_404(self):
        not_found = urllib.error.HTTPError("https://example.test/data", 404, "Not Found", None, None)
        with mock.patch.object(update_data.urllib.request, "urlopen", side_effect=not_found) as urlopen, mock.patch.object(update_data.time, "sleep") as sleep:
            with self.assertRaises(urllib.error.HTTPError):
                update_data.fetch_text("https://example.test/data")
        urlopen.assert_called_once()
        sleep.assert_not_called()
class MatchDataTests(unittest.TestCase):
    def setUp(self):
        self.today = date(2026, 12, 25)
        self.matches = [
            {"date": "2026-12-22", "team1": "Stoke City", "team2": "Port Vale", "time": "15:00", "score": {"ft": [2, 1]}},
            {"date": "2026-12-23", "team1": "Wrexham", "team2": "Stoke City FC", "time": "15:00", "score": {"ft": [1, 1]}},
            {"date": "2026-12-24", "team1": "Stoke City", "team2": "Derby County", "time": "15:00", "score": {"ft": [0, 2]}},
            {"date": "2026-12-26", "team1": "Stoke City FC", "team2": "Wrexham", "time": "15:00"},
        ]

    def test_recognizes_both_stoke_names(self):
        self.assertTrue(update_data.is_stoke_team("Stoke City"))
        self.assertTrue(update_data.is_stoke_team("Stoke City FC"))
        self.assertFalse(update_data.is_stoke_team("Port Vale"))

    def test_latest_result_uses_latest_finished_stoke_match(self):
        result = update_data.build_latest_result(self.matches, self.today)
        self.assertIn("Stoke City 0–2 Derby County", result)
        self.assertIn("Slutresultat", result)

    def test_form_codes_for_stats_card_are_chronological(self):
        self.assertEqual(update_data.build_form_codes(self.matches, self.today), "WDL")

    def test_form_is_chronological_and_uses_v_o_f(self):
        form = update_data.build_form(self.matches, self.today)
        self.assertIn("V</span>", form)
        self.assertIn("O</span>", form)
        self.assertIn("F</span>", form)
        self.assertLess(form.index("V</span>"), form.index("O</span>"))
        self.assertLess(form.index("O</span>"), form.index("F</span>"))

    def test_kickoff_is_converted_to_swedish_time(self):
        self.assertEqual(update_data.swedish_kickoff("2026-12-26", "15:00"), "16:00")
        self.assertEqual(update_data.swedish_kickoff("2027-07-26", "19:45"), "20:45")

    def test_missing_kickoff_is_not_guessed(self):
        self.assertEqual(update_data.swedish_kickoff("2026-12-26", ""), "Tid ej bekräftad")

    def test_season_statistics_parse_open_goals_and_known_stoke_leaders(self):
        rows = ["competition,season,club,scorer,goal_kind,date_uk"]
        rows += ["Championship,2026,Stoke City,George Hirst,goal,2026-12-19"] * 5
        rows += ["Championship,2026,Stoke City,Jack McGlynn,goal,2026-12-19"] * 4
        rows += ["Championship,2026,Stoke City,Jack McGlynn,penalty,2026-12-19"]
        rows += [
            "Championship,2026,Stoke City,Opposition Player One,own goal,2026-12-19",
            "Championship,2026,Stoke City,Opposition Player Two,own goal,2026-12-19",
            "Championship,2026,Portsmouth,Other Player,goal,2026-12-19",
            "Premier League,2026,Stoke City,Other Player,goal,2026-12-19",
        ]
        table = (
            "competition,club,goals_for,clean_sheets\n"
            "Championship,Stoke City,12,8\n"
            "Championship,Portsmouth,20,5"
        )
        stats = update_data.parse_season_statistics("\n".join(rows), table)
        self.assertEqual(stats["goals_players"], ["George Hirst", "Jack McGlynn"])
        self.assertEqual(stats["goals"], 5)
        self.assertEqual(stats["own_goals_for"], 2)
        self.assertNotIn("Opposition Player One", stats["player_stats"])
        self.assertEqual(stats["assists_players"], ["Ethan Galbraith"])
        self.assertEqual(stats["assists"], 6)
        self.assertEqual(stats["clean_sheets"], 8)
        self.assertEqual(stats["player_stats"]["George Hirst"]["goals"], 5)
        self.assertEqual(stats["player_stats"]["Jack McGlynn"]["assists"], 4)
        self.assertEqual(stats["player_stats"]["Ethan Galbraith"]["assists"], 6)
        self.assertEqual(stats["player_stats"]["Ben Johnson"]["assists"], 1)
        self.assertEqual(stats["player_stats"]["Viktor Johansson"]["clean_sheets"], 8)
        self.assertEqual(stats["goals_updated_through"], "19 dec 2026")
        script = update_data.build_player_stats_script(stats)
        self.assertIn('"complete_goals":true', script)
        self.assertIn('"George Hirst":{"goals":5,"assists":1}', script)
        rendered = update_data.build_season_stats(stats)
        self.assertIn("Viktor Johansson", rendered)
        self.assertIn('<strong>George Hirst &amp; Jack McGlynn</strong><small class="stat-detail">5 mål var</small>', rendered)
        self.assertNotIn("<strong>George Hirst &amp; Jack McGlynn<small>", rendered)
        self.assertNotIn("Lagets form", rendered)
        stats["form"] = "WDL"
        self.assertNotIn("V O F", update_data.build_season_stats(stats))
        stats_without_clean_sheets = dict(stats)
        stats_without_clean_sheets["clean_sheets"] = None
        self.assertIn("Ej verifierat", update_data.build_season_stats(stats_without_clean_sheets))

    def test_season_statistics_reject_incomplete_sources(self):
        with self.assertRaises(RuntimeError):
            update_data.parse_season_statistics("competition,season\nChampionship,2026", "competition,club,goals_for,clean_sheets\nChampionship,Stoke City,0,0")

    def test_season_statistics_reject_goal_total_that_does_not_match_table(self):
        goals = (
            "competition,season,club,scorer,goal_kind,date_uk\n"
            "Championship,2026,Stoke City,George Hirst,goal,2026-12-19"
        )
        table = "competition,club,goals_for,clean_sheets\nChampionship,Stoke City,2,1"
        with self.assertRaises(RuntimeError):
            update_data.parse_season_statistics(goals, table)

    def test_future_stoke_fixture_is_included(self):
        left, right, count = update_data.build_fixtures(self.matches, self.today)
        self.assertEqual(count, 1)
        self.assertIn("Wrexham", left + right)
        self.assertIn("Hemma", left + right)
        self.assertIn("16:00 svensk tid", left + right)

    def test_form_uses_latest_five_league_results_in_chronological_order(self):
        results = [
            {"date":"2026-12-09","team1":"Lincoln City","team2":"Stoke City","score":{"ft":[2,0]}},
            {"date":"2026-12-12","team1":"Stoke City","team2":"West Bromwich Albion","score":{"ft":[1,0]}},
            {"date":"2026-12-19","team1":"Burnley","team2":"Stoke City","score":{"ft":[3,3]}},
            {"date":"2026-12-26","team1":"Stoke City","team2":"Wrexham","score":{"ft":[1,2]}},
            {"date":"2026-12-29","team1":"Bristol City","team2":"Stoke City","score":{"ft":[0,3]}},
        ]
        form = update_data.build_form(results, date(2027,1,1))
        self.assertEqual("".join(re.findall(r">([VOF])</span>", form)), "FVOFV")


    def test_all_22_upcoming_fixtures_are_rendered(self):
        dates = [
            "2027-01-01","2027-01-16","2027-01-22","2027-01-26","2027-01-30",
            "2027-02-06","2027-02-13","2027-02-16","2027-02-20","2027-02-27",
            "2027-03-03","2027-03-06","2027-03-13","2027-03-16","2027-03-20",
            "2027-04-03","2027-04-06","2027-04-10","2027-04-17","2027-04-20",
            "2027-04-24","2027-05-01",
        ]
        matches = []
        for i, day in enumerate(dates):
            if day == "2027-01-01":
                home, away = "West Bromwich Albion", "Stoke City"
            elif day == "2027-04-24":
                home, away = "Stoke City", "Lincoln City"
            elif day == "2027-05-01":
                home, away = "Millwall", "Stoke City"
            else:
                home, away = "Stoke City", f"Opponent {i}"
            matches.append({"date":day,"time":"15:00","team1":home,"team2":away})
        left, right, count = update_data.build_fixtures(matches, date(2027,1,1))
        rendered = left + right
        self.assertEqual(count, 22)
        self.assertEqual(rendered.count('class="fixture"'), 22)
        self.assertIn("Lincoln City", rendered)
        self.assertIn("Millwall", rendered)

    def test_southampton_row_has_deduction_footnote_marker(self):
        rows = [
            {"rank":2,"name":"Stoke City","played":24,"win":14,"draw":3,"lose":7,"gf":36,"ga":27,"gd":9,"points":45},
            {"rank":10,"name":"Southampton","played":24,"win":11,"draw":6,"lose":7,"gf":41,"ga":32,"gd":9,"points":35},
        ]
        table, _stoke, _count = update_data.build_table(rows)
        self.assertIn("Southampton<sup>*</sup>", table)


class VerifiedDecemberUpdateTests(unittest.TestCase):
    def test_verified_bristol_result_is_added_and_overrides_missing_score(self):
        matches = [{"date":"2026-12-29","team1":"Bristol City","team2":"Stoke City","time":"19:45"}]
        updated = update_data.apply_verified_stoke_result(matches)
        self.assertEqual(len(updated), 1)
        self.assertEqual(updated[0]["score"]["ft"], [0, 3])
        self.assertIn("Bae Jun-ho", update_data.build_latest_result(updated, date(2026, 12, 30)))
        self.assertIn("Bosun Lawal", update_data.build_latest_result(updated, date(2026, 12, 30)))
        self.assertIn("Justin Devenny", update_data.build_latest_result(updated, date(2026, 12, 30)))

    def test_verified_standings_snapshot_updates_stoke_and_goal_difference(self):
        stale = [{"rank":4,"name":"Stoke City","played":23,"win":13,"draw":3,"lose":7,"gf":33,"ga":27,"gd":6,"points":42}]
        table = update_data.apply_verified_standings_snapshot(stale, date(2026, 12, 30))
        stoke = next(team for team in table if team["name"] == "Stoke City")
        self.assertEqual((stoke["rank"],stoke["played"],stoke["win"],stoke["draw"],stoke["lose"],stoke["gf"],stoke["ga"],stoke["gd"],stoke["points"]), (2,24,14,3,7,36,27,9,45))
        later = update_data.apply_verified_standings_snapshot(stale, date(2027, 1, 1))
        self.assertIs(later, stale)

    def test_verified_match_player_stats_add_goals_and_assists_only_once_by_source_date(self):
        stats = {"player_stats":{"Bae Jun-Ho":{"goals":0},"Bosun Lawal":{"goals":2},"Justin Devenny":{"goals":2}},
                 "goals_updated_through":"19 dec 2026","assists_players":["Ethan Galbraith"],"assists":5}
        updated = update_data.apply_verified_match_player_stats(stats)
        self.assertEqual(updated["player_stats"]["Bae Jun-Ho"]["goals"],1)
        self.assertEqual(updated["player_stats"]["Bosun Lawal"]["goals"],3)
        self.assertEqual(updated["player_stats"]["Justin Devenny"]["goals"],3)
        self.assertEqual(updated["assists"],6)
        self.assertEqual(updated["goals_updated_through"],"29 dec 2026")
        self.assertIs(update_data.apply_verified_match_player_stats(updated), updated)
        self.assertEqual(updated["player_stats"]["Bosun Lawal"]["goals"],3)

    def test_verified_bristol_clean_sheet_is_added_once(self):
        stats = {
            "clean_sheets":8,
            "clean_sheets_updated_through":"21 dec 2026",
            "player_stats":{"Viktor Johansson":{"clean_sheets":8}},
        }
        updated = update_data.apply_verified_match_player_stats(stats)
        self.assertEqual(updated["clean_sheets"],9)
        self.assertEqual(updated["player_stats"]["Viktor Johansson"]["clean_sheets"],9)
        self.assertEqual(updated["clean_sheets_updated_through"],"29 dec 2026")
        self.assertIs(update_data.apply_verified_match_player_stats(updated), updated)
        self.assertEqual(updated["clean_sheets"],9)


class SupplementalMatchDataTests(unittest.TestCase):
    def test_parse_11v11_recent_stoke_results(self):
        html = """
        <ul>
          <li>26 Dec 2026 | Stoke City v Wrexham | 1-2</li>
          <li>19 Dec 2026 | Burnley v Stoke City | 3-3</li>
          <li>29 Dec 2026 | Bristol City v Stoke City</li>
        </ul>
        """
        results = update_data.parse_11v11_results(html)
        self.assertEqual(len(results), 2)
        self.assertEqual(results[0]["date"], "2026-12-26")
        self.assertEqual(results[0]["score"]["ft"], [1, 2])
        self.assertEqual(results[1]["team1"], "Burnley")
        self.assertEqual(results[1]["score"]["ft"], [3, 3])

    def test_merge_recent_results_into_matches_without_overwriting_verified_scores(self):
        matches = [
            {"date": "2026-12-26", "team1": "Stoke City FC", "team2": "Wrexham AFC"},
            {"date": "2026-12-19", "team1": "Burnley FC", "team2": "Stoke City FC",
             "score": {"ft": [3, 3]}},
        ]
        supplemental = [
            {"date": "2026-12-26", "team1": "Stoke City", "team2": "Wrexham",
             "score": {"ft": [1, 2]}},
            {"date": "2026-12-19", "team1": "Burnley", "team2": "Stoke City",
             "score": {"ft": [0, 0]}},
        ]
        merged = update_data.merge_match_results(matches, supplemental)
        self.assertEqual(len(merged), 2)
        by_date = {match["date"]: match["score"]["ft"] for match in merged}
        self.assertEqual(by_date["2026-12-26"], [1, 2])
        self.assertEqual(by_date["2026-12-19"], [3, 3])

    def test_verified_fixture_times_and_moved_date(self):
        matches = [
            {"date": "2027-01-01", "team1": "West Bromwich Albion FC", "team2": "Stoke City FC"},
            {"date": "2027-01-16", "team1": "Stoke City FC", "team2": "Derby County FC"},
            {"date": "2027-01-23", "team1": "Preston North End FC", "team2": "Stoke City FC"},
            {"date": "2027-01-26", "team1": "Stoke City FC", "team2": "Blackburn Rovers FC"},
        ]
        updated = update_data.apply_verified_fixture_updates(matches)
        self.assertEqual([(m["date"], m["time"]) for m in updated[:4]], [
            ("2027-01-01", "15:00"), ("2027-01-16", "12:30"),
            ("2027-01-22", "20:00"), ("2027-01-26", "19:45"),
        ])
        final = {(m["date"], m["team1"], m["team2"], m.get("time")) for m in updated[4:]}
        self.assertIn(("2027-04-24", "Stoke City", "Lincoln City", "15:00"), final)
        self.assertIn(("2027-05-01", "Millwall", "Stoke City", "12:30"), final)
        left, right, count = update_data.build_fixtures(updated, date(2026, 12, 30))
        self.assertEqual(count, 6)
        self.assertIn("16:00 svensk tid", left)
        self.assertIn("13:30 svensk tid", left)
        self.assertIn("21:00 svensk tid", left)

    def test_all_remaining_published_stoke_kickoffs_are_present_and_calendar_timed(self):
        matches = [
            {"date":"2027-02-13","team1":"Stoke City FC","team2":"Watford FC"},
            {"date":"2027-02-17","team1":"Middlesbrough FC","team2":"Stoke City FC"},
            {"date":"2027-02-20","team1":"Sheffield United FC","team2":"Stoke City FC"},
            {"date":"2027-02-27","team1":"Stoke City FC","team2":"Bolton Wanderers FC"},
            {"date":"2027-03-03","team1":"Stoke City FC","team2":"Southampton FC"},
            {"date":"2027-03-06","team1":"Swansea City AFC","team2":"Stoke City FC"},
            {"date":"2027-03-13","team1":"Stoke City FC","team2":"West Ham United FC"},
            {"date":"2027-03-16","team1":"Queens Park Rangers FC","team2":"Stoke City FC"},
            {"date":"2027-03-20","team1":"Wrexham AFC","team2":"Stoke City FC"},
            {"date":"2027-04-03","team1":"Stoke City FC","team2":"Burnley FC"},
            {"date":"2027-04-06","team1":"Stoke City FC","team2":"Cardiff City FC"},
            {"date":"2027-04-10","team1":"Charlton Athletic FC","team2":"Stoke City FC"},
            {"date":"2027-04-17","team1":"Stoke City FC","team2":"Wolverhampton Wanderers FC"},
            {"date":"2027-04-20","team1":"Norwich City FC","team2":"Stoke City FC"},
            {"date":"2027-04-24","team1":"Stoke City FC","team2":"Lincoln City FC"},
            {"date":"2027-05-01","team1":"Millwall FC","team2":"Stoke City FC"},
        ]
        updated = update_data.apply_verified_fixture_updates(matches)
        self.assertEqual(updated[1]["date"], "2027-02-16")
        self.assertTrue(all(match.get("time") for match in updated))
        self.assertEqual([match["time"] for match in updated], [
            "15:00","19:45","12:30","15:00","19:45","15:00","15:00","19:45",
            "15:00","15:00","19:45","15:00","15:00","19:45","15:00","12:30",
        ])
        left, right, count = update_data.build_fixtures(updated, date(2027, 1, 1))
        html = left + right
        self.assertEqual(count, 16)
        self.assertNotIn("Tid ej bekräftad", html)
        self.assertIn("20:45 svensk tid", html)
        self.assertIn("21:45 svensk tid", html)

    def test_match_supplement_script_contains_confirmed_times_and_scores(self):
        matches = [
            {"date": "2026-12-26", "team1": "Stoke City", "team2": "Wrexham",
             "score": {"ft": [1, 2]}},
            {"date": "2027-01-16", "time": "12:30", "team1": "Stoke City", "team2": "Derby County"},
        ]
        script = update_data.build_match_supplement_script(matches)
        self.assertIn('"score":{"ft":[1,2]}', script)
        self.assertIn('"time":"12:30"', script)


if __name__ == "__main__":
    unittest.main()
