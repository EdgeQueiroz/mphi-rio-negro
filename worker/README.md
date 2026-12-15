# Pergunta pro rio — proxy

Worker da Cloudflare que recebe a pergunta da Praevia, monta o prompt com os
dados atuais da página e chama a API do Gemini. A chave fica só no secret do
Worker; nunca no código público do site.

## Deploy (passo final, com o Edge)

1. Conferir no AI Studio o identificador exato do modelo barato e, se preciso,
   ajustar `GEMINI_MODEL` em `wrangler.toml`.
2. Na pasta `worker/`: `wrangler deploy`.
3. Cadastrar a chave como secret (ela não aparece no repositório):
   `wrangler secret put GEMINI_API_KEY`
4. Copiar a URL pública do Worker e preencher a constante
   `PRAEVIA_CHAT_ENDPOINT` em `docs/app.js`.
5. Publicar o site e testar uma pergunta na página ao vivo.

## Proteções

- Só aceita requisições com origem `https://edgequeiroz.github.io` (CORS restrito).
- Pergunta limitada a 240 caracteres e contexto a 4.000 caracteres.
- Resposta curta (`maxOutputTokens` baixo) e prompt que só usa os dados fornecidos.
- Rate limit simples em memória por IP (20 perguntas/hora, melhor esforço —
  reinicia quando o Worker recicla; para limite duro, usar KV/Durable Objects
  ou as regras de rate limiting da Cloudflare).
- Erros retornam mensagens genéricas, sem vazar chave nem detalhe do provedor.
