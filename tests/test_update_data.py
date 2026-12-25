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

    def test_future_stoke_fixture_is_included(self):
        left, right, count = update_data.build_fixtures(self.matches, self.today)
        self.assertEqual(count, 1)
        self.assertIn("Wrexham", left + right)
        self.assertIn("Hemma", left + right)
        self.assertIn("16:00 svensk tid", left + right)


if __name__ == "__main__":
    unittest.main()
