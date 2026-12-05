# Pluggeding

Portal da loja e página de autorização do Pluggeding, hospedado em GitHub Pages.

## Estrutura

- `index.html`: loja (destaques, filtro de categorias, grade de plugins, modal de instalados).
- `auth.html`: página de autorização aberta pelos sites anfitriões.
- `config/catalog.json`: catálogo curado e auditado manualmente.
- `assets/js/main.mjs`: lógica da loja e da autorização.
- `assets/js/lib/AwesomeIndexedDB.mjs`: biblioteca de IndexedDB (banco `pluggeding`, versão 1).
- `assets/js/vendor/bootstrap-native.mjs` e `assets/css/vendor/bootstrap_min.css`: Bootstrap.
- `assets/css/main.css`: estilos próprios.

## Como rodar localmente

Módulos ES não abrem pelo `file://`. Sirva a pasta com um servidor estático, por exemplo `python3 -m http.server 8000`, e acesse `http://localhost:8000/`.

## Como o plugin é aberto

1. O card da loja dispara `pluggeding:open`.
2. `assets/js/ui/panels.mjs` abre o painel (desktop 25/50/75%, tela cheia ou 88% no celular).
3. `assets/js/sdk/pluggeding-sdk.mjs` monta o plugin num `iframe` com `sandbox="allow-scripts"` e `srcdoc`, com CSP restrita ao caminho do plugin no jsDelivr.
4. O handshake (`hello`, `port`, `ready`, `init`) libera o canal. O timeout é de 10 segundos.
5. Fechar o painel, navegar o iframe ou remover o contêiner encerra a instância.

## Pendências

- Os cards de exemplo usam o plugin `dono/calculadora`, que precisa existir no GitHub com `manifest.json`, `icon.webp`, `banner.webp`, `entry` e `style`. Sem ele, o card mostra erro genérico.
- Imports dentro de um plugin devem usar URLs absolutas do jsDelivr, porque o `srcdoc` herda a base do portal.
- A autorização de permissões essenciais do site anfitrião ainda não está ligada: o SDK do portal concede todas as opcionais declaradas.
- O `auth.html` segue o handshake combinado; o SDK do site anfitrião que a chama ainda não faz parte deste pacote.

## Licença

MIT. Copyright (c) 2026 Lauro Moraes.
