"""Backtest exploratorio del modelo nuevo (balance energético) con el protocolo congelado v2 de DIETFITS.

* Mismo CSV verificado, misma partición por participante (semilla 407), mismos Ridge/boosting entrenados con `fit_candidates`.
* El modelo nuevo NO se entrena ni se ajusta aquí: es zero-shot (ver predict-newmodel-dietfits.mjs).
* El test ya fue observado: la evidencia es exploratoria y nunca independiente. Requiere --acknowledge-reused-test.
* Solo produce evidencia para la compuerta (gate-v1.json); no despliega nada.
"""
from __future__ import annotations
import argparse, json, shutil, subprocess, tempfile
from pathlib import Path
import numpy as np
from threadpoolctl import threadpool_limits
import dietfits_eval as core
import dietfits_eval_v2 as v2

VERSION = 'dietfits-newmodel-backtest-v1'
HERE = Path(__file__).parent


def new_model_delta(rows):
    """Cambio previsto a 3 meses del modelo nuevo para cada fila [peso, ingesta|None, gasto|None]."""
    node = shutil.which('node')
    if not node:
        raise RuntimeError('Node no disponible: no se puede ejecutar el modelo nuevo.')
    clean = [[None if (v is None or (isinstance(v, float) and np.isnan(v))) else float(v) for v in r] for r in rows]
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / 'rows.json'
        path.write_text(json.dumps(clean), encoding='utf-8')
        out = subprocess.check_output([node, str(HERE / 'predict-newmodel-dietfits.mjs'), str(path)], text=True)
    values = np.asarray(json.loads(out), dtype=float)
    if len(values) != len(rows) or not np.isfinite(values).all():
        raise ValueError('Salida no válida del modelo nuevo.')
    return values


def backtest(frame, review, source_hash, tolerance_kg=0.2, boot=2000):
    core.verify_review(review, source_hash)
    frame, audit = core.audit_frame(frame)
    if not audit['usable_structure']:
        raise ValueError('Auditoría no válida.')
    primary = core.build_pairs(frame, 0)
    partitions = core.participant_partitions(frame.loc[frame.month == 0, 'study_id'])
    splits = core.split_pairs(primary, partitions)
    with threadpool_limits(limits=1):
        selected, _, families = v2.fit_candidates(splits['train'], splits['validation'])
        test, calibration, train = splits['test'], splits['calibration'], splits['train']
        actual, current = test.weight_end_kg.to_numpy(), test.weight_start_kg.to_numpy()
        ridge = families['ridge'][2]
        rows = lambda part: part[core.FEATURES].to_numpy(dtype=float).tolist()
        new_cal = new_model_delta(rows(calibration)); new_test = new_model_delta(rows(test))
        radius = core.conformal_radius(calibration.delta_kg, new_cal)
        preds = dict(
            constant_weight=current,
            train_mean_change=current + float(train.delta_kg.mean()),
            ridge=current + ridge.predict(test[core.FEATURES]),
            selected_v2=current + selected[2].predict(test[core.FEATURES]),
            new_model=current + new_test)
        metrics = {k: core.metrics(actual, p, radius if k == 'new_model' else None) for k, p in preds.items()}
        best_name = min(('train_mean_change', 'ridge', 'selected_v2'), key=lambda k: metrics[k]['mae_kg'])
        paired = {k: core.paired_improvement(actual, preds['new_model'], preds[k], boot)
                  for k in ('constant_weight', 'train_mean_change', 'ridge', 'selected_v2')}
        low = paired[best_name]['bootstrap_95_percentile_kg'][0]
    return dict(version=VERSION, source_sha256=source_hash, horizon_months=3, origin_month=0,
        evidence_type='exploratory_reused_test', independent_test=False, prior_test_already_observed=True,
        new_model_trained_on_dietfits=False, new_model_knows_assigned_diet=False,
        split_hashes={k: v2.hashlib_ids(v) for k, v in partitions.items()},
        split_counts={k: len(v) for k, v in splits.items()}, test_participants=len(test),
        conformal_radius_kg=radius, metrics=metrics, best_reference=best_name, paired_new_vs=paired,
        non_worsening=dict(tolerance_kg=tolerance_kg, reference=best_name, lower_95_of_reference_minus_new_kg=low,
                           passes=bool(low >= -tolerance_kg)),
        integrate_in_app=False)


def main():
    p = argparse.ArgumentParser(description='Backtest exploratorio del modelo nuevo en DIETFITS.')
    p.add_argument('--csv', type=Path, required=True); p.add_argument('--review', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True); p.add_argument('--acknowledge-reused-test', action='store_true')
    p.add_argument('--benchmark', type=Path, default=HERE / 'evidence' / 'benchmark-v2.json')
    a = p.parse_args()
    if not a.acknowledge_reused_test:
        p.error('Se requiere reconocer que el test ya fue observado: --acknowledge-reused-test')
    source_hash = core.file_hash(a.csv)
    review = json.loads(a.review.read_text(encoding='utf-8-sig'))
    report = backtest(core.read_csv(a.csv), review, source_hash)
    
    if a.benchmark.is_file():
        old = json.loads(a.benchmark.read_text(encoding='utf-8'))
        if old.get('source_sha256') == source_hash:
            diffs = {k: abs(report['metrics'][k]['mae_kg'] - old['test'][k]['mae_kg'])
                     for k in ('constant_weight', 'train_mean_change')}
            report['reproduces_published_benchmark'] = dict(max_abs_mae_diff_kg=max(diffs.values()), ok=max(diffs.values()) < 1e-9)
        else:
            report['reproduces_published_benchmark'] = dict(ok=None, note='El hash del CSV no coincide con el benchmark publicado.')
    a.out.mkdir(parents=True, exist_ok=False)
    core.write_json(a.out / 'backtest-newmodel.json', report)
    print(json.dumps({k: report['metrics'][k]['mae_kg'] for k in report['metrics']}, indent=2))
    print('no empeora:', report['non_worsening']['passes'], '| exploratorio, test reutilizado')


if __name__ == '__main__':
    main()
