import unittest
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
        self.assertIn("OpenFootball", result)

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
        self.assertEqual(stats["assists"], 5)
        self.assertEqual(stats["clean_sheets"], 8)
        self.assertEqual(stats["player_stats"]["George Hirst"]["goals"], 5)
        self.assertEqual(stats["player_stats"]["Jack McGlynn"]["assists"], 4)
        self.assertEqual(stats["player_stats"]["Viktor Johansson"]["clean_sheets"], 8)
        self.assertEqual(stats["goals_updated_through"], "19 dec 2026")
        script = update_data.build_player_stats_script(stats)
        self.assertIn('"complete_goals":true', script)
        self.assertIn('"George Hirst":{"goals":5,"assists":1}', script)
        rendered = update_data.build_season_stats(stats)
        self.assertIn("Viktor Johansson", rendered)
        self.assertIn('<strong>George Hirst &amp; Jack McGlynn</strong><small class="stat-detail">5 mål var</small>', rendered)
        self.assertNotIn("<strong>George Hirst &amp; Jack McGlynn<small>", rendered)
        self.assertIn("—", rendered)
        stats["form"] = "WDL"
        self.assertIn("V O F", update_data.build_season_stats(stats))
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


if __name__ == "__main__":
    unittest.main()
