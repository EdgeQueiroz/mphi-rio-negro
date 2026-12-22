// Praevia PWA — rede primeiro, sempre, sem marcador manual de versão.
// Etapa 6 da limpeza (22/12/2026): nada de ?v= trocado à mão nem bump de
// cache a cada publicação. Online, toda leitura da própria origem revalida
// com o servidor (cache: "no-cache"), então HTML/CSS/JS/dados novos aparecem
// na primeira abertura após o deploy; offline, vale a última versão vista
// (com a data que a própria página exibe). O nome do cache é fixo de
// propósito: o conteúdo se renova a cada busca bem-sucedida.
const CACHE = "praevia-shell";
const SHELL = ["./", "./index.html", "./styles.css", "./app.js",
  "./river-opening.js", "./forecast-archive.js",
  "./manifest.webmanifest", "./icons/praevia-192.png", "./icons/praevia-512.png"];

// Chave sem query: dados buscados com ?v=<timestamp> não inflam o cache e
// o offline sempre encontra a última cópia do mesmo arquivo.
function cacheKey(url) {
  const u = new URL(url);
  u.search = "";
  return u.href;
}

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(SHELL.map((path) =>
        fetch(new Request(path, { cache: "reload" }))
          .then((res) => { if (res.ok) return c.put(cacheKey(res.url), res); })
          .catch(() => {})
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // terceiros: direto, sem cache nosso
  if (request.headers.has("range")) return; // vídeo: streaming do navegador, sem interceptar
  e.respondWith(
    fetch(request, { cache: "no-cache" })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(cacheKey(request.url), copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(cacheKey(request.url)))
  );
});
