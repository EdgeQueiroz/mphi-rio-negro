"""Contratos da leitura de fatores (scripts/build_factors.py)."""
import importlib.util
import json
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "build_factors", ROOT / "scripts" / "build_factors.py")
factors = importlib.util.module_from_spec(spec)
spec.loader.exec_module(factors)


def series(end_level, change7_cm, end=date(2026, 12, 16), gap_days=()):
    rows = []
    for offset in range(40, -1, -1):
        when = end - timedelta(days=offset)
        if offset in gap_days:
            continue
        # Rampa linear até end_level com a variação de 7 dias pedida.
        level = end_level - (change7_cm / 100) * (offset / 7)
        rows.append({"date": when.isoformat(),
                     "level_m": round(level, 3), "samples": 96})
    return rows


def basin(stations, issue="2026-12-16"):
    return {
        "schema": "mphi-basin-signals-v1",
        "updated_at": "2026-12-16T09:14:23-04:00",
        "issue_date": issue,
        "stations": {
            code: {"name": name, "river": "Rio Negro", "role": "teste",
                   "code": code, "daily": rows}
            for code, (name, rows) in stations.items()
        },
    }


def normals_for(levels):
    return {"stations": {
        code: {"base_period": [1994, 2023],
               "days": {"12-16": [q1, med, q3, 30]}}
        for code, (q1, med, q3) in levels.items()
    }}


LATEST = {"current": {"date": "2026-12-16", "level": 16.64,
                      "avg7": 10.0, "accel_7_15": 5.0}}


def december_basin():
    """Retrato de 16/12/2026: Negro subindo, Solimões baixo mas subindo."""
    return basin({
        "14100000": ("Manacapuru", series(8.0, 109)),
        "14840000": ("Moura", series(3.68, 42)),
        "14480002": ("Barcelos", series(3.29, 52)),
        "14420000": ("Serrinha", series(6.32, 75)),
        "14330000": ("Curicuriari", series(9.44, 53)),
    })


DECEMBER_NORMALS = normals_for({
    "14100000": (9.07, 10.64, 11.91),
    "14840000": (4.56, 5.74, 6.43),
    "14480002": (2.87, 3.65, 4.24),
    "14420000": (5.49, 6.22, 6.84),
    "14330000": (8.07, 8.94, 9.72),
})


class ClassifyTest(unittest.TestCase):
    def test_position_times_trend_table(self):
        cases = [
            (("baixa", "subindo"), "misto"),
            (("alta", "descendo"), "misto"),
            (("baixa", "descendo"), "dificultando_subida"),
            (("baixa", "estavel"), "dificultando_subida"),
            (("alta", "subindo"), "favorecendo_subida"),
            (("normal", "estavel"), "neutro"),
            (("normal", "subindo"), "favorecendo_subida"),
            ((None, "subindo"), "favorecendo_subida"),
            (("baixa", None), "dificultando_subida"),
            ((None, None), "sem_dado"),
        ]
        for (position, trend), expected in cases:
            self.assertEqual(factors.classify(position, trend), expected)


class BuildTest(unittest.TestCase):
    def test_december_2026_mixed_backwater(self):
        payload = factors.build(december_basin(), DECEMBER_NORMALS, LATEST)
        self.assertEqual(payload["state"], "ok")
        self.assertEqual(payload["fatores"]["leitura"], "mista")
        self.assertEqual(payload["fatores"]["agua_de_cima"]["classe"],
                         "favorecendo_subida")
        self.assertEqual(payload["fatores"]["agua_de_cima"]["estacoes_subindo"], "4/4")
        remanso = payload["fatores"]["remanso_solimoes"]
        self.assertEqual(remanso["classe"], "misto")
        self.assertEqual(remanso["posicao_epoca"], "baixa")
        self.assertLess(remanso["anomalia_cm"], -200)
        self.assertEqual(payload["fatores"]["ritmo_local"]["classe"],
                         "subindo_e_acelerando")

    def test_gap_is_null_never_interpolated(self):
        data = december_basin()
        data["stations"]["14480002"]["daily"] = series(3.29, 52, gap_days=(30,))
        payload = factors.build(data, DECEMBER_NORMALS, LATEST)
        barcelos = next(s for s in payload["stations"] if s["code"] == "14480002")
        self.assertIsNone(barcelos["change_30d_cm"])
        self.assertIsNotNone(barcelos["change_7d_cm"])

    def test_missing_station_is_partial_and_named(self):
        data = december_basin()
        del data["stations"]["14100000"]
        payload = factors.build(data, DECEMBER_NORMALS, LATEST)
        self.assertEqual(payload["state"], "partial")
        self.assertEqual(payload["missing_stations"],
                         [{"code": "14100000", "name": "Manacapuru"}])
        self.assertEqual(payload["fatores"]["remanso_solimoes"]["classe"], "sem_dado")
        self.assertEqual(payload["fatores"]["leitura"], "incompleta_sem_dado")

    def test_old_station_becomes_sem_dado_not_neutral(self):
        data = december_basin()
        data["stations"]["14100000"]["daily"] = series(
            8.0, 109, end=date(2026, 12, 10))
        payload = factors.build(data, DECEMBER_NORMALS, LATEST)
        manacapuru = payload["stations"][0]
        self.assertFalse(manacapuru["usable"])
        self.assertEqual(manacapuru["classe"], "sem_dado")
        self.assertEqual(payload["state"], "partial")

    def test_stale_source_state(self):
        data = december_basin()
        data["issue_date"] = "2026-12-13"
        payload = factors.build(data, DECEMBER_NORMALS, LATEST)
        self.assertEqual(payload["state"], "stale")

    def test_without_normals_position_is_declared_absent(self):
        payload = factors.build(december_basin(), {}, LATEST)
        for station in payload["stations"]:
            self.assertIsNone(station["position"])
            self.assertIsNone(station["normal"])
        # Sem referência, a classe vem só da tendência — nunca "baixo p/ época".
        self.assertEqual(payload["fatores"]["remanso_solimoes"]["classe"],
                         "favorecendo_subida")
        self.assertIsNone(payload["fatores"]["remanso_solimoes"]["posicao_epoca"])

    def test_invalid_basin_rejected(self):
        with self.assertRaises(ValueError):
            factors.build({"schema": "outro"}, {}, LATEST)
        with self.assertRaises(ValueError):
            factors.build(basin({}), {}, LATEST)


class MainTest(unittest.TestCase):
    def test_invalid_input_preserves_previous_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp)
            (data_dir / "basin_signals.json").write_text("{quebrado")
            out = data_dir / "factors_latest.json"
            out.write_text('{"schema":"praevia-fatores-v1","state":"ok"}')
            import sys
            argv = sys.argv
            try:
                sys.argv = ["build_factors.py", "--data-dir", str(data_dir)]
                self.assertEqual(factors.main(), 1)
            finally:
                sys.argv = argv
            self.assertEqual(json.loads(out.read_text())["state"], "ok")

    def test_main_writes_atomically_and_idempotently(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp)
            (data_dir / "basin_signals.json").write_text(
                json.dumps(december_basin()))
            (data_dir / "factors_normals.json").write_text(
                json.dumps(DECEMBER_NORMALS))
            (data_dir / "latest.json").write_text(json.dumps(LATEST))
            import sys
            argv = sys.argv
            try:
                sys.argv = ["build_factors.py", "--data-dir", str(data_dir)]
                self.assertEqual(factors.main(), 0)
                first = (data_dir / "factors_latest.json").read_text()
                self.assertEqual(factors.main(), 0)
                second = (data_dir / "factors_latest.json").read_text()
            finally:
                sys.argv = argv
            self.assertEqual(first, second)
            self.assertEqual(json.loads(first)["schema"], "praevia-fatores-v1")
            self.assertFalse(list(data_dir.glob("*.tmp")))


if __name__ == "__main__":
    unittest.main()
