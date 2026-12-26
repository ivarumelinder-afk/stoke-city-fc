import unittest
from datetime import date

import update_data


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

    def test_season_statistics_parse_stoke_players_and_form(self):
        scorers = """<table>
        <tr><th>#</th><th>Player</th><th>Club</th><th>Goals</th><th>Assists</th></tr>
        <tr><td>27</td><td>J. McGlynn</td><td>Stoke City</td><td>5</td><td>4</td></tr>
        <tr><td>37</td><td>George Hirst</td><td>Stoke City</td><td>5</td><td>1</td></tr>
        </table><table>
        <tr><th>#</th><th>Player</th><th>Club</th><th>Assists</th><th>Goals</th></tr>
        <tr><td>9</td><td>E. Galbraith</td><td>Stoke City</td><td>5</td><td>4</td></tr>
        <tr><td>17</td><td>J. McGlynn</td><td>Stoke City</td><td>4</td><td>5</td></tr>
        </table><table><tr><th>#</th><th>Player</th><th>Club</th><th>G+A</th><th>Goals</th></tr></table>
        <table><tr><th>#</th><th>Player</th><th>Club</th><th>Clean sheets</th><th>Matches</th></tr>
        <tr><td>1</td><td>V. Johansson</td><td>Stoke City</td><td>8</td><td>22</td></tr></table>"""
        clean_sheets = scorers
        results = """<table>
        <tr><td>28 Nov</td><td>West Ham v Stoke</td><td>L</td><td>1-0</td><td>League Championship</td></tr>
        <tr><td>5 Dec</td><td>Stoke v QPR</td><td>W</td><td>1-0</td><td>League Championship</td></tr>
        <tr><td>9 Dec</td><td>Lincoln v Stoke</td><td>L</td><td>2-0</td><td>League Championship</td></tr>
        <tr><td>12 Dec</td><td>Stoke v West Brom</td><td>W</td><td>1-0</td><td>League Championship</td></tr>
        <tr><td>19 Dec</td><td>Burnley v Stoke</td><td>D</td><td>3-3</td><td>League Championship</td></tr>
        </table>"""
        stats = update_data.parse_season_statistics(scorers, clean_sheets, results)
        self.assertEqual(stats["goals_players"], ["George Hirst", "J. McGlynn"])
        self.assertEqual(stats["goals"], 5)
        self.assertEqual(stats["assists_players"], ["E. Galbraith"])
        self.assertEqual(stats["assists"], 5)
        self.assertEqual(stats["clean_sheets"], 8)
        self.assertEqual(stats["player_stats"]["George Hirst"]["goals"], 5)
        self.assertEqual(stats["player_stats"]["J. McGlynn"]["assists"], 4)
        self.assertEqual(stats["player_stats"]["V. Johansson"]["clean_sheets"], 8)
        self.assertEqual(stats["form"], "LWLWD")
        self.assertIn("window.STOKE_PLAYER_STATS", update_data.build_player_stats_script(stats))
        rendered = update_data.build_season_stats(stats)
        self.assertIn("Viktor Johansson", rendered)
        self.assertNotIn("Ej tillgängligt", rendered)

    def test_season_statistics_reject_incomplete_sources(self):
        with self.assertRaises(RuntimeError):
            update_data.parse_season_statistics("<table></table>", "<table></table>", "<table></table>")

    def test_future_stoke_fixture_is_included(self):
        left, right, count = update_data.build_fixtures(self.matches, self.today)
        self.assertEqual(count, 1)
        self.assertIn("Wrexham", left + right)
        self.assertIn("Hemma", left + right)
        self.assertIn("16:00 svensk tid", left + right)


if __name__ == "__main__":
    unittest.main()
