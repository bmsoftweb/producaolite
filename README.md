# ProduçãoLite — Ordens de Produção e Custos

Lançamento de ordens de produção sobre o ERP em DBISAM, pela **bmAPI**: produtos acabados
(entradas), matérias-primas (saídas), lotes, mão de obra e custos, com baixa de estoque e
kardex. Conversão do módulo de produção do Delphi.

Mesmo layout e stack do **erp-compras**: Express + Vite (middleware) + React 19 +
React Router + Tailwind 4 + mysql2, fonte Jost, tema claro/escuro, casca com sidebar,
cabeçalho da tela e barra de status. O design system (`ListaCrm`, `FormCrm`, `MenuAcoes`,
`ConfirmDialog`, `AvisoErro`, `Dica`) veio de lá, com o âmbar do ProduçãoLite no lugar do azul.

## Rodando

```bash
npm install
cp .env.example .env      # preencha MYSQL_USER / MYSQL_PASSWORD
npm run dev               # http://localhost:3004
```

O MySQL guarda apenas o cadastro de servidores da bmAPI (`bmapi.servidores`): o token
(X-API-Key) digitado no login encontra a linha do cliente, com a URL e a porta. Os dados de
produção ficam no DBISAM do ERP, acessados só pelo servidor Node.

## Executável para os clientes

```bash
npm run build:exe
```

Gera `build/ProducaoLite.exe` (~57 MB, Windows x64), com o Node embutido. Para entregar,
copie para uma pasta:

```
ProducaoLite.exe
dist\            (gerada pelo build, vai junto)
.env             (senha do MySQL, SESSION_SECRET, PRODUCAO_PORT)
```

O cliente executa o .exe: ele sobe o servidor e abre o navegador em `localhost`. A janela
de console precisa ficar aberta enquanto o sistema estiver em uso. Rodando na máquina do
cliente, um servidor bmAPI cadastrado como `localhost` volta a funcionar — o que não
acontece na versão hospedada, em que quem chama a bmAPI é o servidor na nuvem.

## Telas

| Tela | O que faz |
|---|---|
| Painel Geral | Indicadores da produção e atalhos |
| Ordens de Produção | Histórico de movimentações e a nova OP (entradas, saídas, técnicos) |
| Fichas Técnicas | Receitas reutilizáveis de produção |
| Parâmetros Produtos | Unidades, fator de conversão e quebra (`ESP_WET_PRODUTOS`) |
| Técnicos & Equipe | Operadores, valor/hora e centro de custo |
| Relatórios & Custos | Demonstrativo do período e impressão |

## Tabelas

Próprias: `ESP_WET_PRODUCAO_OP`, `ESP_WET_PRODUCAO_PRODUTOS`, `ESP_WET_PRODUCAO_TECNICOS`,
`ESP_WET_PRODUCAO_PADROES` (+ `_PRODUTOS` / `_TECNICOS`), `ESP_WET_PRODUTOS`, `ESP_WET_TECNICOS`.

Do ERP: `PRODUTOSPRINCIPAL`, `PRODUTOSREFERENCIA`, `PRODUTOSREFEMPRESA`, `PRODUTOSCARDEX`,
`PROCUSTOSEMP`, `PROLOTES`, `PROLOTESCARDEX`, `CCUSTOS`, `ORCAMENTOM`/`ORCAMENTOP`, `OSM`/`OSP`,
`RESERVACARDEX` (reserva do DAV e da OS).

`ESP_WET_PRODUCAO_PRODUTOS` precisa das colunas de origem do item (DAV ou OS), usadas na
des-reserva:

```sql
ALTER TABLE ESP_WET_PRODUCAO_PRODUTOS ADD ID_ORC INTEGER
ALTER TABLE ESP_WET_PRODUCAO_PRODUTOS ADD ID_ORC_ITEM INTEGER
ALTER TABLE ESP_WET_PRODUCAO_PRODUTOS ADD ID_OS INTEGER
ALTER TABLE ESP_WET_PRODUCAO_PRODUTOS ADD ID_OS_ITEM INTEGER
```

## Histórico

### 1.0.11
- **Pesquisa de produto pelo id**: nas Entradas e nas Saídas da OP, digitar só números busca
  também o produto com aquele id exato (`PRODUTOSPRINCIPAL.ID`), que vem no topo da lista,
  antes das descrições com os mesmos dígitos. Com número, a busca já começa no 1º dígito.

### 1.0.10
- **Erro ao salvar OP com lote** (DBISAM 11949): o DBISAM não aceita subselect no `VALUES` do
  `INSERT`; o ID do lote agora é buscado antes, em consulta separada.
- **Exclusão de OP**: a tela enviava o número da OP e o servidor procurava um item com esse ID
  ("Movimentação não encontrada", ou estorno do item de outra OP). Agora a exclusão estorna
  todos os itens da OP (kardex, lote, estoque e reserva) e apaga técnicos e cabeçalho. Item sem
  lançamento no kardex não mexe no estoque e volta um aviso para conferir o saldo.
- **Lote obrigatório nas Saídas**: produto com lote controlado (`PRODUTOSPRINCIPAL.CONTROLE_LOTE`
  `C` ou `M`) sem lote informado gera um alerta e a OP não é gravada.
- **Login**: "Lembrar neste dispositivo" guarda também o token do servidor e a senha, no
  navegador (base64, não é criptografia).

### 1.0.9
- **Des-reserva também nas Saídas**: item capturado de DAV ou de OS baixa a reserva em
  qualquer destino da OP (Entradas ou Saídas). Na 1.0.8 só as entradas desreservavam, e quem
  importa o DAV como insumo ficava com a reserva pendurada. No estorno, o tipo do documento
  sai da coluna preenchida (`ID_ORC_ITEM` ou `ID_OS_ITEM`), não do lado da OP.
- O DAV capturado fica marcado como **capturado** no grid do ERP (`ORCAMENTOM.CAPTURADO = 'S'`,
  além do `ID_OP`). Excluir a OP devolve a reserva e zera o `ID_OP`, mas **mantém** o
  `CAPTURADO`: o ERP também o marca no faturamento, e voltá-lo a vazio poderia liberar um DAV
  já faturado para novo faturamento.
- **Captura de OS com des-reserva**: os itens da OS guardam a origem (colunas novas `ID_OS` e
  `ID_OS_ITEM`), baixam `RESERVACARDEX` (`TIPO='O'`) e `PRODUTOSREFEMPRESA.RESV_OS`, marcam
  `OSM.CAPTURADO`; a exclusão refaz a reserva e desmarca a OS. A tela da OS ganhou datas
  `dd/mm/aaaa`, o filtro "só OS que ainda não viraram OP", a coluna Reservado e o selo
  "capturada".

### 1.0.8
- **Des-reserva do DAV na produção**: produzir um item capturado de DAV baixa a reserva do
  estoque, no mesmo mecanismo da unit compartilhada do ERP (`Units\UFrmMovReserva.pas`) —
  movimento `FLUXO='D'` no `RESERVACARDEX` (`LINK_TP='MA'`, `LINK_ID` = OP, `INFO='PR000360'`),
  `QTD_DES`/`QTD_PEND`/`OK` no registro da reserva e `PRODUTOSREFEMPRESA.RESV_DAV`. Tudo em
  `server/reserva.ts`, com a conferência do cálculo em `server/reserva.check.ts`.
- A captura de DAV passou a trazer os itens **um a um** (`ORCAMENTOP`), com o nº do DAV,
  data, cliente e a reserva pendente de cada item: a reserva é por item, então o
  `GROUP BY` por produto da versão anterior impedia a baixa. Novo filtro "só DAVs que
  ainda não geraram OP" (padrão ligado), por `ORCAMENTOM.ID_OP`.
- Ao gravar, o item da OP guarda a origem (colunas novas `ID_ORC` e `ID_ORC_ITEM` em
  `ESP_WET_PRODUCAO_PRODUTOS`), marca o DAV (`ORCAMENTOM.ID_OP`, `ORCAMENTOP.FLAG_PRODUCAO`
  e `QTDADE_PRODUZIDA`) e, na exclusão da movimentação, **refaz a reserva** e devolve o DAV
  para a lista de pendentes.
- Só as **entradas** desreservam: quem importa o DAV como insumo (destino Saídas) só guarda
  o rastro. A chave `DESRESERVAR_DAV` (S/N, padrão S) em `servidores.config` desliga a baixa.
- Falha na des-reserva não derruba a OP já gravada (a bmAPI não tem transação): a resposta
  volta com `avisos`, mostrados em âmbar na pilha do canto.
- Correções contra o DBISAM, apuradas no teste em base real: a reserva vem com `OK` nulo
  (o `NOT OK` da unit do ERP não a encontraria — a busca usa `NOT OK OR OK IS NULL`) e o
  `ORDER BY` da consulta de DAVs precisa das colunas do próprio SELECT.

### 1.0.7
- A bmAPI passou a aceitar **um comando por requisição**: os scripts `SELECT …; INSERT …;
  SELECT ID TOP 1` (usados para pegar o ID gerado) davam erro 403. Entrou
  `inserirRetornandoId()` em `bmapi.ts` — INSERT numa requisição e o maior ID da tabela
  na outra —, aplicado nos sete pontos de gravação (OP, entradas, saídas,
  `ESP_WET_PRODUTOS`, `PROLOTES`, técnicos e padrões).

### 1.0.6
- Erro 403 da bmAPI: o app repete a mensagem da própria bmAPI (somente leitura, tabela
  fora das liberadas ou IP de origem) em vez de dizer sempre "allowWrite=false" — a
  configuração de `allowWrite`/`maxRows` agora vem de `servidores.config` no MySQL.

### 1.0.5
- Captura de DAV: a consulta traz só os orçamentos da classificação de produção
  (`ORCAMENTOM.COD_CLASSIFIC`), configurável em `DAV_CLASSIFICACAO` (padrão `9`, vazio =
  todas) e editável na própria tela de captura, por consulta.
- Ao importar, o usuário escolhe o destino dos itens — **Entradas** (produtos acabados,
  o normal) ou **Saídas** (insumos consumidos, como alguns clientes trabalham). A última
  escolha volta marcada na captura seguinte.
- Datas da captura de DAV no padrão `dd/mm/aaaa` com calendário (`DateField`), no lugar
  do seletor nativo.

### 1.0.4
- Nova OP: cada seção (Entradas, Saídas, Mão de Obra) num container próprio, com
  moldura e respiro entre os blocos, em vez de faixas coladas; o cabeçalho da OP também
  virou um card. A faixa de título passou a usar o tom do bloco (verde, azul e roxo).

### 1.0.3
- Layout e stack do **erp-compras** em todo o app: `globals.css` (campos com moldura e
  barra à esquerda, select customizado, tabelas `planilha`), `ListaCrm` nas listas,
  `FormCrm`/`TelaCheia` nos formulários, `MenuAcoes`, `ConfirmDialog`, `AvisoErro` e
  `Dica`. O destaque continua âmbar; o azul ficou só no fundo dos campos e na opção
  escolhida do select, como manda o padrão.
- Casca com React Router: `LayoutApp` (sidebar recolhível, cabeçalho da tela e barra de
  status com versão, servidor, filial e usuário) e uma rota por tela.
- Login pelo **token (X-API-Key)** do servidor, não mais pelo número: a busca em
  `bmapi.servidores` é pelo token e a rota `GET /api/servidores/:numero` saiu, para
  ninguém varrer números e ver a identificação de outros clientes. O token não é guardado
  no navegador. Tela refeita no modelo do erp-compras.
- Correção: ao recarregar a página, as telas consultavam a API antes de o token de sessão
  ser definido, tomavam 401 e caíam para o login.
- Preferências das listas (larguras, ordem, grade, modo das Ações) ainda valem só na aba;
  o destino é `WEB_USUARIOS.CONFIG_LISTAS`.

### 1.0.1
- PWA: manifesto, ícones (normal e maskable) e service worker próprios, sem dependência
  nova. O service worker só é registrado na versão compilada e não guarda nada de `/api`:
  o cache serve apenas para abrir a tela sem rede, já que os dados vêm da bmAPI.

### 1.0.0
- Primeira versão publicada.
- Telas no layout do Admin B2B: painel chapado ocupando a área de trabalho, grade com
  cabeçalho fixo, coluna indicadora e coluna Ações fixa.
- Campos no padrão da casa: data `dd/mm/aaaa` com calendário próprio, números digitados da
  direita para a esquerda, sim/não em toggle, seleção do conteúdo ao focar e confirmação
  em toda exclusão ou remoção.
- Correções na gravação da OP contra o DBISAM: nomes de tabela e coluna (`PROLOTES.IDPRO`,
  `PROCUSTOSEMP`, `PRODUTOSCARDEX.ESTOQUEVALOR` / `CORRECAOAPONTAMENTO`,
  `ESP_WET_PRODUCAO_TECNICOS`), `ORDER BY` com a coluna no SELECT, contagem de colunas do
  kardex e leitura do ID gerado (o script precisa começar por um SELECT).
