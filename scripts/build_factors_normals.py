#!/usr/bin/env python3
"""Gera docs/data/factors_normals.json: normal sazonal das estações da bacia.

Fonte: ANA, serviço telemétrico legado, operação HidroSerieHistorica
(cotas diárias consistidas, nivelConsistencia=2, sem credencial).
Método (frente 2 do estudo de fatores, 16/12/2026): para cada estação e
cada dia do ano, Q1/mediana/Q3 das cotas diárias na janela de ±15 dias do
mesmo dia, nos últimos 30 anos consistidos disponíveis da estação.
Percentil por interpolação linear, como a referência sazonal de Manaus.
Dia sem pelo menos 10 anos contribuintes fica fora (posição = sem dado).

Uso manual, 1x/ano:  python scripts/build_factors_normals.py
O JSON gerado é versionado e sobrevive à queda do serviço legado;
o pipeline diário (build_factors.py) só lê o arquivo, nunca a rede.
"""
import argparse
import json
import os
import sys
import tempfile
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "data" / "factors_normals.json"
ENDPOINT = "https://telemetriaws1.ana.gov.br/serviceana.asmx/HidroSerieHistorica"
STATIONS = {
    "14100000": "Manacapuru",
    "14840000": "Moura",
    "14480002": "Barcelos",
    "14420000": "Serrinha",
    "14330000": "Curicuriari",
}
WINDOW_DAYS = 15
BASE_YEARS = 30
MIN_YEARS = 10


def fetch_xml(code):
    url = (f"{ENDPOINT}?codEstacao={code}&dataInicio=01/01/1950"
           f"&dataFim=31/12/2100&tipoDados=1&nivelConsistencia=2")
    req = urllib.request.Request(url, headers={"User-Agent": "Praevia fatores"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        return resp.read()


def parse_daily(xml_bytes):
    """Retorna {date: cota_m} das cotas diárias consistidas (cm -> m)."""
    root = ET.fromstring(xml_bytes)
    daily = {}
    for row in root.iter():
        if not row.tag.endswith("SerieHistorica"):
            continue
        fields = {c.tag.split("}")[-1]: (c.text or "").strip() for c in row}
        if fields.get("MediaDiaria") != "1":
            continue
        stamp = fields.get("DataHora", "")[:10]
        try:
            year, month = int(stamp[:4]), int(stamp[5:7])
        except ValueError:
            continue
        for day in range(1, 32):
            raw = fields.get(f"Cota{day:02d}")
            if not raw:
                continue
            try:
                when = date(year, month, day)
                value = float(raw) / 100.0
            except ValueError:
                continue
            if 0 < value < 60:
                daily[when] = value
    return daily


def percentile(sorted_values, pct):
    if not sorted_values:
        return None
    rank = pct * (len(sorted_values) - 1)
    low = int(rank)
    high = min(low + 1, len(sorted_values) - 1)
    frac = rank - low
    return sorted_values[low] * (1 - frac) + sorted_values[high] * frac


def station_normals(daily):
    """Q1/mediana/Q3 por dia do ano (janela ±15 dias, últimos 30 anos)."""
    if not daily:
        return None
    last_year = max(d.year for d in daily)
    # Último ano completo: se dezembro do último ano está incompleto, recua.
    while last_year > 1950 and sum(1 for d in daily if d.year == last_year) < 300:
        last_year -= 1
    first_year = last_year - BASE_YEARS + 1
    by_md = {}
    for when, value in daily.items():
        if first_year <= when.year <= last_year:
            by_md.setdefault((when.month, when.day), []).append((when.year, value))
    days = {}
    # 2024 é bissexto: cobre 29/02.
    cursor = date(2024, 1, 1)
    while cursor.year == 2024:
        values, years = [], set()
        for offset in range(-WINDOW_DAYS, WINDOW_DAYS + 1):
            probe = cursor + timedelta(days=offset)
            for year, value in by_md.get((probe.month, probe.day), []):
                values.append(value)
                years.add(year)
        if len(years) >= MIN_YEARS:
            values.sort()
            days[cursor.strftime("%m-%d")] = [
                round(percentile(values, 0.25), 2),
                round(percentile(values, 0.50), 2),
                round(percentile(values, 0.75), 2),
                len(years),
            ]
        cursor += timedelta(days=1)
    return {
        "base_period": [first_year, last_year],
        "series_years": [min(d.year for d in daily), max(d.year for d in daily)],
        "days": days,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from-dir", type=Path,
                        help="lê <codigo>.xml já baixados em vez da rede")
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()

    stations = {}
    for code, name in STATIONS.items():
        if args.from_dir:
            xml_bytes = (args.from_dir / f"{code}.xml").read_bytes()
        else:
            xml_bytes = fetch_xml(code)
        daily = parse_daily(xml_bytes)
        normals = station_normals(daily)
        if not normals or len(normals["days"]) < 300:
            print(f"{code} {name}: série insuficiente "
                  f"({len(daily)} dias) — estação fora das normais.",
                  file=sys.stderr)
            continue
        stations[code] = {"name": name, **normals}
        print(f"{code} {name}: {len(daily)} dias, base "
              f"{normals['base_period'][0]}–{normals['base_period'][1]}, "
              f"{len(normals['days'])} dias do ano com normal.")

    if not stations:
        raise SystemExit("Nenhuma estação com série suficiente; arquivo preservado.")

    payload = {
        "schema": "praevia-fatores-normais-v1",
        "generated_at": date.today().isoformat(),
        "source": "ANA - HidroSerieHistorica, cotas diarias consistidas (nivelConsistencia=2)",
        "method": ("Q1/mediana/Q3 por dia do ano, janela de +/-15 dias do mesmo dia, "
                   "ultimos 30 anos consistidos de cada estacao; percentil por "
                   "interpolacao linear; minimo de 10 anos contribuintes. "
                   "days[MM-DD] = [q1_m, mediana_m, q3_m, anos]."),
        "window_days": WINDOW_DAYS,
        "stations": stations,
    }
    text = json.dumps(payload, ensure_ascii=False, allow_nan=False,
                      separators=(",", ":")) + "\n"
    fd, tmp = tempfile.mkstemp(dir=args.out.parent, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
        os.replace(tmp, args.out)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise
    print(f"Gravado {args.out} ({len(text)} bytes).")


if __name__ == "__main__":
    main()
