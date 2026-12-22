# Praevia — inteligência hidrológica preditiva do Rio Negro

Painel operacional para acompanhamento e projeção do nível do Rio Negro em Manaus, com foco em comportamento do rio, tendência, velocidade de vazante/enchente, aceleração, drawdown, posição sazonal, persistência e projeções de 7, 15 e 30 dias.

## Publicação

O site é publicado pelo GitHub Pages a partir da pasta `docs/` e atualizado por GitHub Actions.

### Cache sem marcador manual (Etapa 6 da limpeza, 22/12/2026)

Não use `?v=` em CSS/JS nem faça bump de versão do cache do service worker.
O `docs/sw.js` é rede-primeiro revalidando (`cache: "no-cache"`) para toda
leitura da própria origem, com cache fixo `praevia-shell` só como reserva
offline da última versão vista; o registro usa `updateViaCache: "none"`.
Publicou na `fileOrganizer`, a abertura seguinte já busca o novo — a única
espera possível é a propagação do GitHub Pages (minutos) e, para quem ainda
não tem o SW, o cache HTTP de até 10 minutos do Pages. Conferir a versão
servida continua parte do fechamento de cada publicação.

## Atualização diária

Uma vigília residente é iniciada às **07:43 America/Manaus** e permanece consultando o Porto a cada cinco minutos até encontrar a medição do dia ou chegar às 12:15. O workflow principal e dois watchdogs independentes continuam como redundância até 14:49. A coleta independe de visitas ao site, do Codex e de computador local ligado.

**Limite da infraestrutura:** o GitHub Actions pode atrasar ou descartar o início de uma execução agendada. A vigília reduz esse risco porque, depois de iniciada, as novas consultas não dependem de outros eventos do cron. Isso não constitui garantia absoluta de pontualidade às 08:00. A atualização também depende da disponibilidade do Porto e da publicação no Pages. O Porto expõe a data da medição, mas não a hora exata em que a publicou. Não se atribui uma hora fictícia à fonte.

O script `scripts/sync_mphi.py`:

1. consulta o Porto com tentativas adicionais, identificador único e cabeçalhos sem cache;
2. recupera medições do mês atual e anterior, inclusive na virada do mês;
3. rejeita dados futuros, regressões de data, tabelas conflitantes e saltos anômalos;
4. recalcula e preserva uma previsão apenas quando os dados mudam;
5. mantém previsões anteriores intactas e valida datas-alvo com observação disponível;
6. registra a consulta em `docs/data/status.json`, inclusive quando não há medição nova;
7. publica os dados e verifica todos os arquivos públicos do modelo oficial e experimental.

`latest.json.meta.updated_at` é o instante real da alteração dos dados. `status.json.checked_at` é o instante da consulta ao Porto. Acesso, recarga, dia sem leitura e falha de fonte não mudam o horário da última atualização válida. Em caso de falha, o painel preserva os dados e exibe a indisponibilidade; a execução fica marcada como falha após a publicação desse estado.

O navegador consulta a publicação a cada minuto enquanto a página estiver visível e ao retornar à aba. Isso apenas carrega o estado compartilhado. Não executa coleta nem gera horário de atualização. Valores manuais locais antigos não substituem o dado oficial.

## Interface

A interface pública apresenta **um único conjunto de projeções do Rio Negro (MPHI v1.0)** e sua validação, sem os cartões paralelos de v1.1-shadow ou v2-alpha. A projeção é exibida com cenários para 7/15/30 dias, faixa condicional sob demanda e contexto técnico discreto sobre a análise da bacia. Desde 16/12/2026, o acompanhamento do Alto e Médio Rio Negro e do Solimões em Manacapuru também alimenta a **leitura de fatores** pública ("O que está mexendo com o rio hoje", dentro de "O rio, em linguagem simples" e no contexto da "Pergunta pro rio"): fatores explicam o movimento, mas a previsão pública continua sem usar a bacia no cálculo, e o modelo experimental v2 segue exclusivamente nos workflows e ledgers. Essa leitura não altera os valores publicados de v1.0, o score nem os registros anteriores.

Panorama com medição e pontuação; gráfico com períodos de 30/60 dias e série completa; cenários de 7/15/30 dias; confiabilidade e critérios expansíveis. Azul-rio profundo, ciano discreto e sinalização âmbar/vermelha; layout responsivo, foco por teclado e preferência de movimento reduzido. A interface inclui contexto meteorológico isolado, gráfico de cenários e tabela de MAE/bias/RMSE/cobertura por horizonte. As médias são identificadas como últimas leituras disponíveis, não velocidade de corrente.

## Leitura de fatores

Três fatores, sem score novo e sem quantificar contribuição em cm/%: **água vindo de cima** (Curicuriari, Serrinha, Barcelos e Moura, por concordância contável), **remanso do Solimões** (Manacapuru, posição para a época × tendência) e **ritmo local em Manaus** (resultado, não causa). Classes: favorecendo/dificultando a subida, neutro, misto (ex.: Solimões baixo para a época mas já subindo — "o freio está soltando") e sem dado (ausência nunca vira neutro). Linguagem em escada: fato medido → comparação com o normal → associação compatível → incerteza declarada.

- `scripts/build_factors.py` gera `docs/data/factors_latest.json` a partir de `basin_signals.json` + `latest.json`, no workflow principal após o modelo experimental, com `continue-on-error`: falha de fatores nunca derruba a publicação do Porto, e entrada inválida preserva o último arquivo válido. A página lê só esse derivado pequeno — nunca os 104 KB crus de `basin_signals.json`, nem `hydrologic_latest.json`/`tabatinga.json`.
- `docs/data/factors_normals.json` é a normal sazonal versionada das 5 estações (Q1/mediana/Q3 por dia do ano, janela de ±15 dias do mesmo dia, base 1994–2023), calculada de `HidroSerieHistorica` da ANA (cotas consistidas, sem credencial) por `scripts/build_factors_normals.py`, rodado manualmente 1×/ano. Versionada, ela sobrevive à queda do serviço telemétrico legado (prorrogado até 30/06/2026 e ainda respondendo além do prazo; a nova API HidroWeb exige credencial solicitada à ANA — pendência registrada).
- Limiares provisórios declarados: posição por quartis da própria estação; tendência de 7 dias com banda morta de ±2 cm/dia. Cotas são de réguas próprias: compara-se cada estação com o seu normal e o seu ritmo, nunca a altura entre estações. Estação com leitura de mais de 3 dias sai da leitura como sem dado, com a data exibida.
- O contexto da "Pergunta pro rio" carrega o bloco compacto de fatores com a regra de atribuição embutida e trava de teto no cliente (degrada os fatores antes de estourar os 4.000 caracteres do Worker).

## Verificação

`python -m unittest discover -s tests -v` verifica os contratos da coleta e preservação dos dados. `node --check docs/app.js` verifica a sintaxe da interface.

## Validação contínua

`docs/data/forecast_ledger.json` é o registro append-only das previsões. Uma previsão já emitida não é recalculada com informação futura.

### MPHI v1.1-shadow

O v1.0 permanece como **única previsão pública** e baseline. Na ativação, o v1.1-shadow emite uma primeira previsão para a medição oficial corrente; depois disso, emite uma previsão paralela a cada nova medição, sem alterar entradas anteriores. Os resultados experimentais são mantidos nos registros e não são exibidos no painel. A correção usa a mediana dos erros assinados de previsões v1.0 já maduras na data da emissão. Com pelo menos 10 aferições no horizonte, também registra um intervalo experimental de 80%, explicitamente marcado como provisório até acumular validação prospectiva própria. O horizonte de 30 dias permanece sem correção enquanto não houver amostras maduras.

### MPHI v2 hidrológico — alpha

A primeira versão orientada pela bacia combina a projeção corrente com padrões semelhantes encontrados nas tendências diárias de cinco estações telemétricas: Curicuriari, Serrinha, Barcelos e Moura, no Rio Negro, e Manacapuru, no Solimões-Amazonas. São Gabriel da Cachoeira não integra esta versão porque a estação consultada não entregou série telemétrica recente na auditoria de implantação.

O motor exige pelo menos quatro estações atualizadas, 30 dias por estação e 20 amostras históricas completas por horizonte. As previsões são registradas prospectivamente em `docs/data/hydrologic_ledger.json`, sem retroagir ou alterar entradas anteriores. O peso inicial dos sinais da bacia é limitado a 35% até existir validação prospectiva suficiente. A identificação de defasagens entre estações é exploratória e não é apresentada como causalidade comprovada.

`docs/data/validation.json` compara cada projeção central com a cota observada na data-alvo e calcula, por horizonte e versão do modelo:

- número de amostras maduras;
- MAE;
- viés;
- RMSE;
- cobertura do envelope suave–estresse.

Lead time, falsos alertas e alertas perdidos permanecem em coleta até existir critério observacional independente e janela suficiente para avaliação sem circularidade.

## Dados principais

- `docs/data/status.json` — estado e horário real da consulta à fonte;
- `docs/data/latest.json` — estado atual do MPHI;
- `docs/data/forecast_ledger.json` — previsões congeladas;
- `docs/data/validation.json` — resultados de backtesting prospectivo.

## Fonte operacional

Porto de Manaus. O histórico de referência do projeto utiliza Manaus 14990000 — ANA/SGB.

## Tabatinga — automação retirada

A coleta e a publicação automáticas de Tabatinga foram retiradas em 23/11/2026.
A estação já não era exibida no painel nem integrava os vetores preditivos
do MPHI. O último arquivo observacional `docs/data/tabatinga.json`, o coletor
e seus testes ficam preservados como histórico experimental; não há mais
workflow agendado, por push ou por pull request para essa estação.

## Meteorologia contextual — MET Norway e Climatempo

Integração independente com [MET Norway Locationforecast](https://api.met.no/weatherapi/locationforecast/2.0/documentation), sem credencial, e com API oficial Climatempo Advisor quando o GitHub Secret `CLIMATEMPO_TOKEN` estiver configurado. O MET oferece previsão modelada para Manaus, **não observação de uma estação local**. O painel identifica modelo, fonte, horários e variáveis não fornecidas. Documentação, falhas, atribuição e testes em [documentation/METEOROLOGIA.md](documentation/METEOROLOGIA.md). Nenhuma fonte altera o MPHI v1.0.


## Arquivo de front-end e voz em teste fechado

Em 22/12/2026 (Etapa 5 da limpeza), `weather.js`, `tabatinga.js` e
`tabatinga.css` foram arquivados fora da página em
[archive/frontend/](archive/frontend/README.md), preservados byte a byte
com seus testes. Os coletores de clima continuam rodando e gravando os
históricos meteorológicos; desligar é decisão separada.

`docs/voz-teste.html` é intencional: teste fechado aprovado da voz do
rio, sem link público. Não remover em faxina; botão público só com novo
ok de Edye.
