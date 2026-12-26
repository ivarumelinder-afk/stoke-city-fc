import importlib.util
import unittest
from pathlib import Path


SPEC = importlib.util.spec_from_file_location(
    "update_data", Path(__file__).resolve().parents[1] / "update_data.py"
)
update_data = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(update_data)


class PlayerAssistsTests(unittest.TestCase):
    def test_published_stoke_assists_cover_the_playing_outfield_squad(self):
        self.assertEqual(len(update_data.STOKE_ASSISTS), 24)
        self.assertEqual(update_data.STOKE_ASSISTS["Ethan Galbraith"], 5)
        self.assertEqual(update_data.STOKE_ASSISTS["Jack McGlynn"], 4)
        self.assertEqual(update_data.STOKE_ASSISTS["Eric Bocat"], 2)
        self.assertEqual(update_data.STOKE_ASSISTS["Luca Bombino"], 2)
        self.assertEqual(update_data.STOKE_ASSISTS["Djibril Soumaré"], 1)
        self.assertEqual(update_data.STOKE_ASSISTS["Ben Wilmot"], 0)

    def test_assists_are_added_to_profiles_and_unknowns_stay_unknown(self):
        goals_csv = (
            "competition,season,club,scorer,goal_kind,date_uk\n"
            "Championship,2026,Stoke City,George Hirst,goal,2026-12-19\n"
        )
        table_csv = (
            "competition,club,goals_for,clean_sheets\n"
            "Championship,Stoke City,1,8\n"
        )
        stats = update_data.parse_season_statistics(goals_csv, table_csv)
        players = stats["player_stats"]

        self.assertEqual(players["Ethan Galbraith"]["assists"], 5)
        self.assertEqual(players["Jack McGlynn"]["assists"], 4)
        self.assertEqual(players["Eric Bocat"]["assists"], 2)
        self.assertEqual(players["Ben Wilmot"]["assists"], 0)
        self.assertNotIn("assists", players.get("Ato Ampah", {}))
        self.assertEqual(stats["assists"], 5)
        self.assertEqual(stats["assists_players"], ["Ethan Galbraith"])

    def test_profile_payload_contains_all_verified_assists(self):
        payload = update_data.build_player_stats_script({
            "player_stats": {name: {"assists": value}
                             for name, value in update_data.STOKE_ASSISTS.items()},
            "complete_goals": True,
            "goals_updated_through": "19 dec 2026",
        })
        self.assertIn('"Ethan Galbraith":{"assists":5}', payload)
        self.assertIn('"Jack McGlynn":{"assists":4}', payload)
        self.assertIn('"Ben Wilmot":{"assists":0}', payload)
        self.assertIn('"assists_updated_through":"21 dec 2026"', payload)


if __name__ == "__main__":
    unittest.main()
