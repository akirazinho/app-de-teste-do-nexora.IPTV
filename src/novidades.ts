/** Versão atual e lista do "O que há de novo?". Ao lançar uma versão nova: mude VERSAO e acrescente um bloco NO TOPO de NOVIDADES. */
export const VERSAO = '2.3.1';

export type Item = { tipo: 'novo' | 'melhorado' | 'corrigido'; texto: string };
export type Versao = { versao: string; data: string; itens: Item[] };

export const NOVIDADES: Versao[] = [
  {
    versao: '2.3.1', data: '26/12/2026', itens: [
      { tipo: 'corrigido', texto: 'Canais ao vivo que paravam depois de um tempo: quando o servidor fecha a transmissão, o Nexora reconecta sozinho em vez de pausar.' },
      { tipo: 'corrigido', texto: 'Ao dar play num canal que ficou parado por mais de 15 segundos, ele volta ao ao vivo em vez de recomeçar do que já tinha passado.' },
      { tipo: 'melhorado', texto: 'Quando um vídeo http não toca no site, o aviso diz se o servidor da lista recusou o proxy e que o aplicativo costuma resolver.' },
    ],
  },
  {
    versao: '2.3.0', data: '25/12/2026', itens: [
      { tipo: 'novo', texto: 'Carregar ZIP de listas: em Ajustes → Listas e fontes, escolha um .zip com várias listas M3U. Cada pasta vira uma lista: "Canais" fica só com canais ao vivo e "Filmes-Series" com filmes, séries e novelas.' },
      { tipo: 'novo', texto: 'O ZIP é aberto no seu aparelho, por partes, e nada é enviado a lugar nenhum. Ao carregar o mesmo zip de novo, as listas são trocadas, não repetidas.' },
      { tipo: 'melhorado', texto: 'Listas M3U muito grandes (centenas de milhares de itens) são lidas sem travar a tela, com o andamento aparecendo.' },
    ],
  },
  {
    versao: '2.2.0', data: '24/12/2026', itens: [
      { tipo: 'novo', texto: 'Temas: em Ajustes → Aparência, escolha entre 5 temas prontos ou importe o seu (arquivo .json ou pacote .saimo do Saimo TV) com cores, fonte, cantos e imagem de fundo.' },
      { tipo: 'novo', texto: 'Listas cifradas: se o catálogo é publicado no formato protegido (pasta com c/k), coloque o id e a chave que o dono do catálogo deu ao Nexora em Ajustes → Listas e fontes → Lista cifrada.' },
      { tipo: 'melhorado', texto: 'Quando a lista é cifrada e falta a chave (ou a chave não serve), a mensagem explica isso, em vez de só mostrar erro 404.' },
      { tipo: 'melhorado', texto: 'O tema escolhido aparece já na primeira tela, sem piscar o visual padrão.' },
    ],
  },
  {
    versao: '2.1.2', data: '23/12/2026', itens: [
      { tipo: 'corrigido', texto: 'Filmes de mesmo nome (ex.: “A Confissão”) não repetem mais a mesma capa: cada um usa a sua, e o número entre colchetes sumiu do título.' },
      { tipo: 'corrigido', texto: 'Cada filme de mesmo nome abre o vídeo certo e guarda favoritos e “continuar a ver” separados.' },
      { tipo: 'melhorado', texto: 'Se o catálogo não está na raiz do endereço, o site procura nas pastas canais/ e filmes/ sozinho.' },
      { tipo: 'melhorado', texto: 'O erro 404 agora diz qual endereço foi tentado, e arquivo opcional que não existe deixa de aparecer como erro.' },
    ],
  },
  {
    versao: '2.1.1', data: '23/12/2026', itens: [
      { tipo: 'corrigido', texto: 'Trailers: agora o botão acha o trailer mesmo quando ele só existe em inglês (antes dizia que não tinha).' },
      { tipo: 'melhorado', texto: 'Se o TMDB realmente não tiver trailer, a mensagem diz isso e oferece a busca no YouTube.' },
    ],
  },
  {
    versao: '2.1.0', data: '23/12/2026', itens: [
      { tipo: 'novo', texto: 'Botão “Usar catálogo Mix”: preenche os endereços sozinho, sem mexer em links.' },
      { tipo: 'novo', texto: 'Visual novo, estilo streaming: destaque grande no topo, Top 10, “Continuar a ver”, barra de vidro no celular e abertura animada.' },
      { tipo: 'novo', texto: 'Trailer abre dentro do site.' },
      { tipo: 'novo', texto: 'Links do YouTube funcionam como fonte (player oficial incorporado).' },
      { tipo: 'novo', texto: 'Canais regionais (Globo, SBT, Record, Band) agrupados por rede, com as praças como fontes. Dá para escolher em Ajustes.' },
      { tipo: 'novo', texto: 'Rádios com filtro por estado e por estilo.' },
      { tipo: 'novo', texto: 'Filtro por lista no Ao vivo e botão para renomear suas listas.' },
      { tipo: 'novo', texto: 'Adicionar lista M3U por arquivo, em Ajustes.' },
      { tipo: 'novo', texto: 'Botão Aplicativos (Windows, Linux e Android) e botão de Suporte pelo WhatsApp.' },
      { tipo: 'melhorado', texto: 'As fontes dos canais agora mostram o nome certo (ex.: Nexus FHD, HD, SD).' },
      { tipo: 'melhorado', texto: 'Quando um canal não abre, a tela explica o motivo (bloqueado, fora do ar, sem resposta).' },
      { tipo: 'melhorado', texto: 'Cor de destaque vermelha por padrão; você escolhe a sua em Ajustes.' },
      { tipo: 'corrigido', texto: 'O botão de Suporte do WhatsApp não abria em alguns navegadores.' },
      { tipo: 'corrigido', texto: 'Avisos falsos de “linha ignorada” ao ler o catálogo.' },
    ],
  },
  {
    versao: '2.0.0', data: '20/12/2026', itens: [
      { tipo: 'novo', texto: 'Formato oficial do Saimo: coleções, marcas, gêneros, restritos e guia de programação.' },
      { tipo: 'novo', texto: 'Aplicativos para Android e PC (sem bloqueio de CORS).' },
      { tipo: 'novo', texto: 'Área Pix para apoiar o site.' },
      { tipo: 'melhorado', texto: 'Atualização automática do catálogo a cada 15 minutos e botão Pular abertura.' },
    ],
  },
];

const KEY = 'nx:visto';
export const novidadeNova = (): boolean => { try { return localStorage.getItem(KEY) !== VERSAO; } catch { return false; } };
export const marcarVisto = (): void => { try { localStorage.setItem(KEY, VERSAO); } catch { /* ignore */ } };
