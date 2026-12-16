#!/usr/bin/env python3
"""Gera docs/data/factors_latest.json: leitura de fatores da Praevia.

Consome o que o pipeline já coleta (docs/data/basin_signals.json, ANA/SGB),
a normal sazonal versionada (docs/data/factors_normals.json) e a medição
de Manaus (docs/data/latest.json). Não busca rede, não toca no índice
0-12 nem nas previsões: fatores explicam o movimento, sem score novo e
sem quantificar contribuição em cm/% (método da frente 2, 16/12/2026).

Três fatores: água vindo de cima (4 estações do Negro, concordância
contável), remanso do Solimões (Manacapuru, posição x tendência) e ritmo
local em Manaus (resultado, não causa). Classes: favorecendo_subida,
dificultando_subida, neutro, misto, sem_dado. Lacuna é null, nunca
interpolação; entrada inválida não sobrescreve o último arquivo válido.
"""
import argparse
import json
import os
import sys
import tempfile
from datetime import date, timedelta
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "docs" / "data"

# Ordem de apresentação: remanso primeiro, depois o Negro de jusante a montante.
EXPECTED = [
    ("14100000", "Manacapuru"),
    ("14840000", "Moura"),
    ("14480002", "Barcelos"),
    ("14420000", "Serrinha"),
    ("14330000", "Curicuriari"),
]
NEGRO_CODES = [code for code, _ in EXPECTED[1:]]
TREND_BAND_CM_DAY = 2.0   # banda morta da tendência de 7 dias (provisória)
MAX_AGE_DAYS = 3          # leitura mais velha que isso vira sem_dado


def trend_label(tend7):
    if tend7 is None:
        return None
    if tend7 >= TREND_BAND_CM_DAY:
        return "subindo"
    if tend7 <= -TREND_BAND_CM_DAY:
        return "descendo"
    return "estavel"


def position_label(level, normal):
    if level is None or not normal:
        return None
    if level < normal["q1_m"]:
        return "baixa"
    if level > normal["q3_m"]:
        return "alta"
    return "normal"


def classify(position, trend):
    """Posição x tendência -> classe do fator (tabela da frente 2)."""
    if position is None and trend is None:
        return "sem_dado"
    if position is None:  # só tendência, sem referência histórica
        return {"subindo": "favorecendo_subida",
                "descendo": "dificultando_subida",
                "estavel": "neutro"}[trend]
    if trend is None:  # só posição
        return {"baixa": "dificultando_subida",
                "alta": "favorecendo_subida",
                "normal": "neutro"}[position]
    if position == "baixa" and trend == "subindo":
        return "misto"          # ainda baixo, mas o freio está soltando
    if position == "alta" and trend == "descendo":
        return "misto"          # ainda alto, mas já descendo
    if position == "baixa":
        return "dificultando_subida"
    if position == "alta":
        return "favorecendo_subida"
    return {"subindo": "favorecendo_subida",
            "descendo": "dificultando_subida",
            "estavel": "neutro"}[trend]


def station_entry(code, name, raw, normals, reference):
    if not raw or not raw.get("daily"):
        return None
    daily = {row["date"]: row for row in raw["daily"]
             if isinstance(row.get("level_m"), (int, float))}
    if not daily:
        return None
    last_date = max(daily)
    last = daily[last_date]
    level = round(float(last["level_m"]), 3)
    when = date.fromisoformat(last_date)

    def change(days):
        prev = daily.get((when - timedelta(days=days)).isoformat())
        if not prev:
            return None
        return round((level - float(prev["level_m"])) * 100)

    change7 = change(7)
    tend7 = round(change7 / 7, 1) if change7 is not None else None
    normal = None
    station_normals = (normals.get("stations") or {}).get(code) or {}
    quartiles = (station_normals.get("days") or {}).get(last_date[5:])
    if quartiles:
        normal = {"q1_m": quartiles[0], "median_m": quartiles[1],
                  "q3_m": quartiles[2], "years": quartiles[3],
                  "base_period": station_normals.get("base_period")}
    position = position_label(level, normal)
    trend = trend_label(tend7)
    age = (reference - when).days if reference else None
    usable = age is not None and 0 <= age <= MAX_AGE_DAYS
    return {
        "code": code,
        "name": raw.get("name") or name,
        "river": raw.get("river"),
        "role": raw.get("role"),
        "date": last_date,
        "level_m": level,
        "samples": last.get("samples"),
        "change_3d_cm": change(3),
        "change_7d_cm": change7,
        "change_15d_cm": change(15),
        "change_30d_cm": change(30),
        "tend7_cm_dia": tend7,
        "trend": trend,
        "normal": normal,
        "position": position,
        "anomaly_cm": round((level - normal["median_m"]) * 100) if normal else None,
        "age_days": age,
        "usable": usable,
        "classe": classify(position, trend) if usable else "sem_dado",
    }


def upstream_factor(stations):
    """Água vindo de cima: concordância contável das estações do Negro."""
    usable = [s for s in stations if s["code"] in NEGRO_CODES and s["usable"]]
    if not usable:
        return {"classe": "sem_dado", "estacoes_usaveis": 0}
    rising = sum(1 for s in usable if s["trend"] == "subindo")
    falling = sum(1 for s in usable if s["trend"] == "descendo")
    with_normal = [s for s in usable if s["position"]]
    low = sum(1 for s in with_normal if s["position"] == "baixa")
    high = sum(1 for s in with_normal if s["position"] == "alta")
    tends = [s["tend7_cm_dia"] for s in usable if s["tend7_cm_dia"] is not None]
    if len(usable) == 1:
        classe = usable[0]["classe"]
    elif rising > falling and rising >= 2:
        # Subindo em concordância, mas maioria ainda baixa p/ época = misto.
        classe = "misto" if with_normal and low * 2 > len(with_normal) \
            else "favorecendo_subida"
    elif falling > rising and falling >= 2:
        classe = "misto" if with_normal and high * 2 > len(with_normal) \
            else "dificultando_subida"
    elif rising and rising == falling:
        classe = "misto"
    elif high > low:
        classe = "favorecendo_subida"
    elif low > high:
        classe = "dificultando_subida"
    else:
        classe = "neutro"
    if not with_normal:
        position_summary = None
    elif low * 2 > len(with_normal):
        position_summary = f"baixa em {low}/{len(with_normal)}"
    elif high * 2 > len(with_normal):
        position_summary = f"alta em {high}/{len(with_normal)}"
    else:
        position_summary = f"normal na maioria ({low} baixa, {high} alta de {len(with_normal)})"
    return {
        "classe": classe,
        "estacoes_usaveis": len(usable),
        "estacoes_subindo": f"{rising}/{len(usable)}",
        "estacoes_descendo": f"{falling}/{len(usable)}",
        "tend7_mediana_cm_dia": round(median(tends), 1) if tends else None,
        "posicao_epoca": position_summary,
        "data_mais_antiga": min(s["date"] for s in usable),
    }


def backwater_factor(stations):
    manacapuru = next((s for s in stations if s["code"] == "14100000"), None)
    if not manacapuru or not manacapuru["usable"]:
        return {"classe": "sem_dado",
                "data": manacapuru["date"] if manacapuru else None}
    return {
        "classe": manacapuru["classe"],
        "data": manacapuru["date"],
        "nivel_m": manacapuru["level_m"],
        "tend7_cm_dia": manacapuru["tend7_cm_dia"],
        "change_7d_cm": manacapuru["change_7d_cm"],
        "posicao_epoca": manacapuru["position"],
        "normal_mediana_m": manacapuru["normal"]["median_m"] if manacapuru["normal"] else None,
        "anomalia_cm": manacapuru["anomaly_cm"],
    }


def local_factor(latest):
    current = (latest or {}).get("current") or {}
    avg7 = current.get("avg7")
    if not isinstance(avg7, (int, float)):
        return {"classe": "sem_dado"}
    accel = current.get("accel_7_15")
    if avg7 >= TREND_BAND_CM_DAY:
        classe = "subindo_e_acelerando" if isinstance(accel, (int, float)) and accel > 0.5 else "subindo"
    elif avg7 <= -TREND_BAND_CM_DAY:
        classe = "descendo_e_acelerando" if isinstance(accel, (int, float)) and accel < -0.5 else "descendo"
    else:
        classe = "estavel"
    return {"classe": classe, "tend7_cm_dia": round(float(avg7), 1),
            "data": current.get("date")}


def reading_pattern(upstream, backwater):
    classes = [upstream["classe"], backwater["classe"]]
    if "sem_dado" in classes:
        return "incompleta_sem_dado"
    if "misto" in classes:
        return "mista"
    if classes == ["favorecendo_subida"] * 2:
        return "concordante_subida"
    if classes == ["dificultando_subida"] * 2:
        return "concordante_descida"
    if set(classes) == {"favorecendo_subida", "dificultando_subida"}:
        return "conflito"
    return "neutra"


def build(basin, normals, latest):
    if not isinstance(basin, dict) or basin.get("schema") != "mphi-basin-signals-v1":
        raise ValueError("basin_signals.json fora do schema esperado")
    raw_stations = basin.get("stations") or {}
    reference = None
    current_date = ((latest or {}).get("current") or {}).get("date")
    if current_date:
        reference = date.fromisoformat(current_date)
    elif basin.get("issue_date"):
        reference = date.fromisoformat(basin["issue_date"])

    stations, missing = [], []
    for code, name in EXPECTED:
        entry = station_entry(code, name, raw_stations.get(code), normals, reference)
        if entry is None:
            missing.append({"code": code, "name": name})
        else:
            stations.append(entry)
    if not stations:
        raise ValueError("nenhuma estação utilizável em basin_signals.json")

    issue = basin.get("issue_date")
    if reference and issue and (reference - date.fromisoformat(issue)).days > 1:
        state = "stale"
    elif missing or any(not s["usable"] for s in stations):
        state = "partial"
    else:
        state = "ok"

    upstream = upstream_factor(stations)
    backwater = backwater_factor(stations)
    return {
        "schema": "praevia-fatores-v1",
        # generated_at = carimbo da fonte: diff do git só avança com dado novo.
        "generated_at": basin.get("updated_at"),
        "source": "ANA/SGB - telemetria (basin_signals) + normal sazonal ANA consistida",
        "source_updated_at": basin.get("updated_at"),
        "reference_date": reference.isoformat() if reference else None,
        "state": state,
        "stations": stations,
        "missing_stations": missing,
        "fatores": {
            "leitura": reading_pattern(upstream, backwater),
            "agua_de_cima": upstream,
            "remanso_solimoes": backwater,
            "ritmo_local": local_factor(latest),
        },
    }


def load_json(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DATA)
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args()
    out = args.out or (args.data_dir / "factors_latest.json")
    try:
        basin = load_json(args.data_dir / "basin_signals.json")
        try:
            normals = load_json(args.data_dir / "factors_normals.json")
        except (OSError, ValueError):
            normals = {}  # sem normal: só tendência, posição declarada ausente
        try:
            latest = load_json(args.data_dir / "latest.json")
        except (OSError, ValueError):
            latest = None
        payload = build(basin, normals, latest)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        print(f"Fatores não gerados ({exc}); último arquivo válido preservado.",
              file=sys.stderr)
        return 1
    text = json.dumps(payload, ensure_ascii=False, allow_nan=False, indent=1) + "\n"
    fd, tmp = tempfile.mkstemp(dir=out.parent, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
        os.replace(tmp, out)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise
    fatores = payload["fatores"]
    print(f"Fatores {payload['reference_date']} ({payload['state']}): "
          f"leitura={fatores['leitura']} "
          f"agua_de_cima={fatores['agua_de_cima']['classe']} "
          f"remanso={fatores['remanso_solimoes']['classe']} "
          f"ritmo_local={fatores['ritmo_local']['classe']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
