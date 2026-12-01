import unittest, tempfile, json
from pathlib import Path
import numpy as np
import dietfits_eval as core
import dietfits_backtest_new_model as b
from test_dietfits_eval import fixture


class BacktestTests(unittest.TestCase):
    def test_new_model_rows(self):
        out = b.new_model_delta([[90, 2200, 2600], [100, None, 2700], [85, 2000, float('nan')]])
        self.assertLess(out[0], 0); self.assertEqual(out[1], 0); self.assertEqual(out[2], 0)

    def test_synthetic_backtest_is_exploratory(self):
        review = {'source_sha256': 'S', 'research_use_documented': True, 'dictionary_and_units_verified': True,
                  'scheduled_visits_verified': True, 'permission_evidence': 'fixture sintética; no es DIETFITS'}
        rep = b.backtest(fixture(400), review, 'S', boot=200)
        self.assertFalse(rep['independent_test']); self.assertFalse(rep['integrate_in_app'])
        self.assertFalse(rep['new_model_trained_on_dietfits']); self.assertEqual(rep['test_participants'], 60)
        for k in ('constant_weight', 'train_mean_change', 'ridge', 'selected_v2', 'new_model'):
            self.assertIn(k, rep['metrics'])
        self.assertIn(rep['best_reference'], ('train_mean_change', 'ridge', 'selected_v2'))

    def test_requires_acknowledgement_and_review(self):
        with self.assertRaises(ValueError):
            b.backtest(fixture(400), {}, 'S')


if __name__ == '__main__':
    unittest.main()
