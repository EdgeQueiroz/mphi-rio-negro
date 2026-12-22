# Arquivo de front-end — órfãos da Praevia

Arquivado em 22/12/2026, na Etapa 5 da limpeza da Praevia, por decisão de
Edye: **arquivar fora da página, sem apagar e sem religar**.

## O que está aqui

- `weather.js` — painel de clima de Manaus (MET Norway / Climatempo /
  observação METAR). Estava fora da página; os testes da vitrine travam a
  ausência dele. O CSS `weather-*`/`day-condition` saiu de
  `docs/styles.css` na mesma etapa.
- `tabatinga.js` e `tabatinga.css` — exibição da cota de Tabatinga. A
  coleta automática foi retirada em 23/11/2026 e a estação estava
  congelada desde 04/11/2026, fora da leitura de fatores.

Os três arquivos foram movidos de `docs/` para cá **byte a byte** (hash
conferido antes e depois). Como saíram de `docs/`, não são mais servidos
pelo GitHub Pages. Os testes que os leem apontam para este caminho e
continuam valendo sem afrouxar asserção.

## Coletores: o que continua rodando

Nada foi desligado nesta etapa, e nenhum histórico ou ledger foi apagado.

- **Clima:** os workflows `update-weather.yml` (4×/dia) e
  `update-observation.yml` (2×/hora) **continuam coletando** e gravando
  `docs/data/weather_*.json` e `weather_observation_*.json`, mesmo com o
  front-end arquivado. É coleta para ninguém na vitrine, mas o histórico
  append-only segue crescendo e preservado. Desligar ou manter é decisão
  separada de Edye; workflows não foram tocados.
- **Tabatinga:** sem workflow agendado desde 23/11/2026. O coletor
  `scripts/collect_tabatinga.py`, o último `docs/data/tabatinga.json` e os
  testes ficam preservados como histórico experimental.

## Como religar (se um dia fizer sentido)

1. Mover o arquivo de volta para `docs/` e referenciá-lo no
   `docs/index.html` (com a seção HTML correspondente, que também saiu).
2. Para o clima, restaurar o CSS `weather-*` a partir do histórico do
   `docs/styles.css` (commit da Etapa 4 ou anterior).
3. Atualizar os testes: os que travam a ausência na vitrine
   (`tests/test_public_view.cjs`) e os caminhos dos testes de front-end.
4. Cache-busting novo, bump do cache do service worker e conferência da
   versão servida, como nas demais etapas da limpeza.

## Nota relacionada

`docs/voz-teste.html` continua servido de propósito: é o teste fechado da
voz do rio, aprovado, sem link público. Não é órfão nem lixo de faxina —
botão público de voz só com novo ok de Edye.
