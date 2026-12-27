# Nexora.IPTV 2.0

PWA (React + TypeScript + Vite) que junta o seu site com tudo que dá para aproveitar do Saimo TV.

## Rodar
```
npm install
npm run dev      # desenvolvimento
npm run build    # gera dist/
```
Publicação: GitHub Pages (workflow em `.github/workflows/deploy.yml`) ou Vercel (framework Vite).

## Fontes (Ajustes → Listas e fontes)
- **Canais**: endereço que contém `catalogo.txt` (+ `canais.txt`, `restritos.txt`, `radios.txt`, `guia.txt` com `epg.json`/`epg-leve.json`, `eventos.json`).
- **Filmes e séries**: endereço com `indice.txt`, `fichas.txt`, `detalhes.txt`, `categorias.txt`, `generos.txt`, `colecoes.txt`, `marcas.txt`, `destaques.txt`, `novelinhas.txt`, `filmes-X.txt`, `reservado-X.txt`, `series-X.txt` (+ chunks `series-X-N.txt`) e, opcional, `redeflix/links-animes.txt` e `links-doramas.txt`.
- **Minhas listas**: M3U, Xtream Codes (usuário/senha) ou JSON.

## Addons (protocolo Stremio)
Ajustes → Addons: cole o endereço `/manifest.json` (ou `stremio://…`) e instale. Catálogos aparecem em On Demand, a busca consulta os addons e as fontes extras entram em "Trocar fonte" no player (filmes e episódios). Fontes HTTP/HLS diretas; fontes torrent só aparecem com o motor de torrent ligado (seção abaixo); Debrid não é suportado.

## CORS (proxy incluído)
A pasta `api/` tem um proxy (`api/proxy.js`) que a **Vercel publica sozinha** junto com o site. Quando um catálogo, lista, addon ou stream é bloqueado pelo navegador (CORS ou link `http://` num site `https://`), o app tenta de novo por `/api/proxy`. Só o próprio site pode usá-lo e ele recusa endereços de rede interna. Na Vercel não precisa configurar nada.
No GitHub Pages não existe função de servidor: use o catálogo em `public/catalogo/` ou informe um proxy seu em Ajustes → Proxy CORS.

## Catálogo dentro do projeto
Coloque os arquivos (indice.txt, fichas.txt, filmes-A.txt, catalogo.txt…) em `public/catalogo/`. Ao abrir o site pela primeira vez ele detecta e carrega sozinho; também há o botão **Usar catálogo do projeto** em Ajustes. No GitHub, cada arquivo precisa ter menos de 100 MB.

## Capas e sinopses
Chave do TMDB em Ajustes, ou no build: crie `.env` com `VITE_TMDB_KEY=sua_chave` (no GitHub: secret `VITE_TMDB_KEY`).

## Apoie e suporte
Edite `public/apoie.json` (`nome`, `pix`, `qr`, `mensagem`). A aba **Apoie** só aparece se `pix` ou `qr` estiver preenchido; a chave ganha o botão “Copiar chave Pix”.
O botão **Suporte** (menu), o **Avisar no WhatsApp** (quando um canal ou filme dá erro) e o **Pedir no WhatsApp** (busca) abrem conversa com o número definido em `src/whatsapp.ts` (`WHATS_NUMBER`, formato 55 + DDD + número), já com a mensagem preenchida. Não aparecem em perfil infantil.

## Torrent (opcional, dois motores)
Ajustes → Torrent: ligar e escolher o motor. Ligado, aparece a aba **Torrents** (magnet, infohash ou arquivo `.torrent`; lista os arquivos de vídeo e toca episódios em sequência) e as fontes `infoHash`/`magnet:` dos addons Stremio entram em “Trocar fonte”, depois das fontes diretas.
Nada vai para o repositório nem para banco algum: motor, endereço do servidor e lista de torrents ficam no `localStorage` de cada navegador (e no backup do usuário). Para quem não liga, nada muda.

**1. No navegador (WebTorrent, `src/torrentEngine.ts`)** — sem instalar nada, mas o navegador só conversa com peers **WebRTC** (e webseeds). Torrents comuns (TCP/UDP) não funcionam aqui.
- Pacote `webtorrent` em `optionalDependencies`. Se a instalação falhar, o build continua e o app avisa. Carregado sob demanda (`import()` do `dist/webtorrent.min.js`, que já vem pronto para navegador: **não precisa de polyfills do Node**). O alias `webtorrent-browser` está no `vite.config.ts`.
- Trackers `wss://` em `WSS_TRACKERS` (podem sair do ar). Arquivos ficam em memória (RAM); ao fechar o player o torrent e o armazenamento são destruídos.
- O vídeo chega ao `<video>` por `/webtorrent/<hash>/<arquivo>`, servido por um Service Worker. O build gera `webtorrent-sw.js` (copiado de `node_modules/webtorrent/dist/sw.min.js`) e o `public/sw.js` o embute com `importScripts` (só pode haver um worker por escopo). Só funciona no site publicado/`npm run preview` (em `npm run dev` o worker fica desligado). O site deve estar na raiz do domínio (Vercel).
- O `public/sw.js` **nunca** intercepta nem guarda em cache: `/webtorrent/…`, pedidos `Range`, vídeo/áudio, `blob:`, `data:` e `ws(s):`.
- Telemetria no player (peers, velocidade, buffer). Avisos de `.mkv`, HEVC e áudio AC3/DTS (pelo nome do arquivo e, em Chrome/Safari, pela decodificação real). Sem peers, ou com erro, o player oferece **“Usar servidor externo”**.

**2. Servidor externo (TorrServer)** — entra nos enxames de verdade. Rode o [TorrServer](https://github.com/YouROK/TorrServer) no PC/servidor/Docker e informe o endereço (padrão `http://127.0.0.1:8090`; o site toca `/stream/<arquivo>?link=<hash>&index=<n>&play`). Torrents são adicionados com `save_to_db: false`; o servidor é acessado direto, sem passar pelo `/api/proxy`. Site em https + servidor em http só funciona com `127.0.0.1`/`localhost` (Safari não permite); em outro aparelho o servidor precisa de https. Serve também de alternativa quando o motor do navegador não acha peers.

Limites comuns: o navegador só toca H.264/AAC (e VP9/AV1); HEVC/H.265, AC3 e DTS podem ficar sem imagem ou som, e `.mkv` só toca em alguns navegadores.

## Não incluído de propósito
Debrid dentro dos addons, conta na nuvem do Saimo, QR Pix do autor original e recursos exclusivos de TV (controle remoto nativo). Use Ajustes → Sistema → backup para levar dados entre aparelhos.


## Catálogo: atualização, novidades e diagnóstico

- O catálogo é baixado de novo a cada abertura, a cada 15 minutos e quando você volta para a aba depois de alguns minutos. Cada leitura leva um carimbo na URL, então nenhum cache devolve uma versão antiga. O botão **Atualizar** (Início) força a leitura na hora.
- O que entrou no catálogo desde a última leitura ganha o selo **Novo** por 7 dias e aparece em *Novidades no catálogo* (Início), no grupo **Novos** (On Demand) e no filtro **Novos** (Ao vivo). A primeira leitura de um endereço só registra o que já existe.
- Ajustes → Listas e fontes → **Diagnóstico do catálogo** mostra, arquivo por arquivo, quantas linhas foram lidas e aproveitadas e por que algo ficou de fora (canal sem `fonte:`, campo desconhecido, linha sem TAB, novelinha sem episódios…) e quais títulos foram unificados ou mantidos separados.
- Filmes de mesmo nome e anos diferentes (Duna 1984 / 2021) ficam separados, cada um com a sua capa e o seu arquivo. Só se juntam nomes quando o TMDB é o mesmo, o texto é igual ou há um único título com aquele nome. Capas buscadas por nome (sem ficha) só valem para o nome exato e o mesmo ano (±1).
- Canais: além de `canal:/categoria:/logo:/fonte:`, os arquivos podem ter `Nome|endereço|logo|categoria` ou ser uma lista M3U. Novelinhas: o `base:` pode ser um endereço (com ou sem `/` no fim), `2 endereço` ou `2:pasta/` (número da linha `base:` do indice.txt).
- O `api/proxy.js` reescreve as playlists HLS (.m3u8): segmentos, chaves e variantes passam pelo proxy, o que resolve o CORS e os 404 de `seg_*.ts`.


## Formato oficial do Saimo (o que a Nexora lê)

A Nexora segue o formato publicado no repositório do Saimo (`formato-saimo.md`, `saimo-exemplos.zip` e `validar_formato_saimo.py`). Arquivos opcionais que não existirem aparecem no Diagnóstico como “não publicado (opcional)”, sem erro.

- **Canais**: `catalogo.txt` com `nome/qualidade/referer/agente/chave:KID:KEY` valendo para a `fonte:` de cima; `canais.txt` entra como fonte extra de canais de mesmo nome; `restritos.txt` só é lido com o conteúdo adulto liberado e fora do modo infantil; `radios.txt` (`nome|url|logo`); `epg.json` traz a sinopse do programa (cai para `epg-leve.json`). Fontes `https` vêm antes das `http`.
- **Filmes e séries**: a letra vem do `indice.txt` (só pede o que existe); `series-L.txt` usa a coluna do **ano**, então séries de mesmo nome e anos diferentes ficam separadas; `filmes-L` cai no `reservado-L` quando o índice o declara; `marcas.txt` marca a qualidade (4K, FHD, HD, SD) e coloca o 4K primeiro; `fichas.txt` respeita a linha `capa:`; `generos.txt` e `colecoes.txt` alimentam os filtros.
- **On Demand**: filtros novos de **Ano** (década), **Classificação** (idade), **Coleção** (Franquias, Estúdios e canais, Temas) e **Origem** (catálogo × minhas listas), mais fileiras das coleções com “Ver todos”.
- **Animes e doramas (Redeflix)**: as listas grandes (`redeflix/links-animes.txt`, `links-doramas.txt`, até ~20 MB) só são lidas quando você abre a aba, ficam em cache por 3 h e não repetem títulos que já existem no catálogo.
- **Minhas listas (M3U)**: classificação de filme, série e canal igual à do Saimo (`src/classify.ts`); versões dublada/legendada viram um título só com as fontes marcadas.
- **Player**: DASH com ClearKey (`chave:KID:KEY`) via `shaka-player` e `.ts` ao vivo via `mpegts.js` (`optionalDependencies`, carregados só quando preciso; se a instalação falhar o build segue e o app avisa). Os botões **Pular abertura / Pular recapitulação / Pular créditos** usam as marcações reais do [TheIntroDB](https://theintrodb.org) pelo ID do TMDB; sem marcação, vale o salto antigo de ~85 s na abertura.
- **Chave do TMDB**: não vai no código. Use `VITE_TMDB_KEY` no build ou cole em Ajustes.

## Aplicativo (Android e PC)
A pasta `app/` transforma o site em APK (Capacitor) e em programa de PC (Electron), onde CORS e `http://` deixam de ser problema. Veja `app/LEIA-ME.md`.

## Listas por arquivo
Em Ajustes → Listas e fontes → Minhas listas há o botão **Adicionar lista por arquivo** (`.m3u`, `.m3u8`, `.txt` ou `.json`; pode escolher vários). O arquivo é lido no próprio aparelho e fica guardado só ali (IndexedDB); nada é enviado para o site. Para atualizar uma lista de arquivo, remova e adicione de novo.

## Visual
O layout e as animações (destaque grande, fileiras animadas, Continuar a ver, Top 10, barra inferior de vidro, abertura) são inspirados no AntunesPlayer (MIT). Veja `NOTICE-AntunesPlayer.txt`. A cor de destaque e a abertura animada se mudam em Ajustes.

O trailer abre dentro do site (YouTube sem cookies). Sem chave do TMDB, o botão oferece a busca do trailer no YouTube. O botão de suporte do WhatsApp usa um link real (funciona em navegador, PWA e apps).

## Vindo do Saimo 3.8.2
Canais regionais agrupados por rede (Ajustes → Canais regionais), filtro por origem no Ao vivo, rádios com colunas `estilo` e `UF` (`nome|url|logo|estilo|uf`) e renomear lista. Créditos em `NOTICE-AntunesPlayer.txt`.

## YouTube e aplicativos
- `fonte: https://www.youtube.com/watch?v=ID` (ou `youtu.be/ID`, `/live/ID`) toca no player incorporado oficial do YouTube. Sem hospedar nada. Alguns vídeos têm o embed bloqueado pelo dono.
- Botão **Aplicativos** (menu e tela Apoie) abre os Releases do repositório dos apps (`src/apps.ts`). O workflow "Gerar aplicativos" agora publica o Release sozinho (opção "publicar").

## Catálogo do site e "O que há de novo?"
- O botão **Usar catálogo do site** preenche Ajustes sozinho com os endereços de `src/catalogo.ts` (ou de `public/catalogo.json`, que tem prioridade — dá para trocar só esse arquivo no GitHub, sem recompilar).
- **O que há de novo?** mostra `src/novidades.ts`. A cada versão: mude `VERSAO` e coloque um bloco novo no topo da lista (e a `version` do `package.json`).

## Nomes com "[id]" e catálogo fora da raiz (2.1.2)

- **Filmes de mesmo nome.** Catálogos como o Mix escrevem o id do TMDB entre colchetes no fim do nome (`A Confissão [41488]`). O site mostra só `A Confissão`, usa o número para buscar a capa e os detalhes certos (nada de busca por nome) e acha o vídeo pela linha do arquivo com o `[id]`. Um `[2012]` de 4 dígitos que parece ano nunca vira id. Código: `splitTmdbTag` em `src/util.ts` e `src/catalog.ts` (`make`, `add`, `pickByTitle`).
- **404 no catálogo.** Se o endereço dado é a raiz e os arquivos estão numa subpasta, o site procura em `canais/`, `canal/`, `catalogo/`, `tv/` (canais) e `filmes/`, `vod/`, `catalogo/`, `movies/` (filmes). Hospedagens de página única (Cloudflare Pages, Netlify) respondem a página inicial com status 200 quando falta um arquivo: isso agora conta como "não publicado". A mensagem de erro e o Diagnóstico (Ajustes) dizem qual endereço foi tentado.

## Temas e listas cifradas (2.2.0)

- **Temas** (Ajustes → Aparência): 5 prontos e importação de `.json` ou `.saimo`. Vale `cores` (primaria, primariaTexto, fundo, superficie, superficieAlta, texto, textoSecundario, borda, erro, sucesso; aceita `@outra/40` e gradiente), `tipografia.fontes.texto` (`embutida:inter|roboto|poppins|montserrat|bebas|nunito|mono` ou arquivo dentro do pacote), `fundos.padrao` (imagem, escurecer, desfoque, cor) e `cantos` (0 a 28). O validador recusa texto ilegível (contraste menor que 3,5). Código: `src/temas.ts`, `src/components/Temas.tsx`.
- **Listas cifradas**: se a pasta do catálogo tem `c/k`, o `catalogo.txt` comum não existe. Em Ajustes → Listas e fontes → Lista cifrada, informe o id (4 caracteres) e a chave (64 hexadecimais) que o dono do catálogo gerou para o Nexora. Sem chave, o erro diz que a lista é cifrada. O site já vem com uma chave padrão (`CHAVE_PADRAO` em `src/cofre.ts`), visível a quem inspecionar o código publicado; a chave informada em Ajustes vale no lugar dela. Código: `src/cofre.ts` (WebCrypto + DecompressionStream).

## ZIP de listas M3U (2.3.0)

Em Ajustes → Listas e fontes, o botão **Carregar ZIP de listas** abre um `.zip` com listas M3U (`.m3u`, `.m3u8`). O arquivo é lido no navegador, por partes (`src/zipListas.ts`), e nada é enviado a servidor. Cada pasta de primeiro nível vira uma lista do app (`buildListsFromZip` em `src/lists.ts`): uma pasta com nome de **canais** (Canais, TV, Ao vivo…) guarda só canais ao vivo; uma com nome de **filmes/séries** (Filmes-Series, Novelas, VOD…) guarda filmes, séries e novelas; o que for de outro tipo é descartado e contado no resumo. Pasta sem pista no nome deixa o app decidir item a item. Arquivos soltos na raiz seguem o nome do arquivo. As listas contam nas 10 vagas de "Minhas listas" e ficam só no aparelho. O projeto não traz nenhuma lista: o zip é sempre do usuário.
