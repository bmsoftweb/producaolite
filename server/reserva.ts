/**
 * Reserva de estoque dos documentos do ERP (ReservaCardex + PRODUTOSREFEMPRESA).
 *
 * Mesmo mecanismo da unit compartilhada do ERP (`D:\projetos\Units\UFrmMovReserva.pas`):
 *
 *  - RESERVAR   (quem faz é o ERP, ao gravar o DAV tipo Pedido ou a OS):
 *      INSERT RESERVACARDEX (TIPO, FLUXO='R', QTD, QTD_PEND=QTD,
 *                            LINK_TP, LINK_ID = documento, ID_ITEM = item do documento)
 *      UPDATE PRODUTOSREFEMPRESA SET <campo da reserva> = <campo> + QTD
 *
 *  - DESRESERVAR (o que a produção faz aqui):
 *      1. acha o "mestre" pelo ID_ITEM (FLUXO='R', TIPO do documento, ainda não OK)
 *      2. qtd = min(qtd, QTD_PEND)
 *      3. INSERT RESERVACARDEX (FLUXO='D', LINK_TP/LINK_ID = documento que desreservou,
 *                               ID_MESTRE, INFO)
 *      4. UPDATE no mestre: QTD_DES += qtd, QTD_PEND = QTD - QTD_DES, OK = (QTD_DES >= QTD)
 *      5. UPDATE PRODUTOSREFEMPRESA SET <campo da reserva> = <campo> - qtd
 *
 * A chave é sempre o ITEM do documento (ORCAMENTOP.ID ou OSP.ID), nunca o produto.
 *
 * Por documento:
 *   DAV  TIPO='D', instantâneo RESV_DAV, item em ORCAMENTOP
 *   OS   TIPO='O', instantâneo RESV_OS,  item em OSP
 *
 * O enum de documentos do ERP (DA/OS/PV/NF/CF/NC/MA) não tem código para produção:
 * a OP entra como 'MA' (manual) em LINK_TP, com LINK_ID = ID da OP e o número da OP
 * em INFO ('PR000123'), que é o rastro para o estorno.
 *
 * A bmAPI aceita um comando por requisição e não tem transação: a ordem abaixo é a
 * segura — o movimento de des-reserva entra primeiro (deixa rastro), depois o mestre
 * (derruba o QTD_PEND) e por último o instantâneo. Repetir não duplica, porque a
 * segunda passada já encontra QTD_PEND menor (ou o mestre OK).
 *
 * Atenção (visto em base real): a reserva gravada pelo ERP vem com OK nulo, não falso —
 * o `NOT OK` puro da unit não a encontraria.
 */

import {
  consultarUm,
  executar,
  sqlInteiro,
  sqlNumero,
  sqlTexto,
} from './bmapi.js';

/** Documento que reservou: 'D' = DAV (ORCAMENTOP), 'O' = OS (OSP) */
export type TipoReserva = 'D' | 'O';

/** De onde veio o item da OP: o item do documento que o gerou */
export interface OrigemDoc {
  tipo: TipoReserva;
  /** ORCAMENTOM.ID ou OSM.ID */
  idDoc: number;
  /** ORCAMENTOP.ID ou OSP.ID — a chave da reserva */
  idItem: number;
  /** ID_REFERENCIA (DAV) / ID_REF (OS) — a chave do saldo em PRODUTOSREFEMPRESA */
  idReferencia: number;
  /** Quantidade do item na unidade do documento (é nela que a reserva está) */
  qtdDoc: number;
}

/** Documento da OP no LINK_TP do ReservaCardex (o ERP não tem código para produção) */
const LINK_TP_OP = 'MA';

/** Campo da reserva instantânea em PRODUTOSREFEMPRESA, por tipo de documento */
export function campoInstantaneo(tipo: TipoReserva): 'RESV_DAV' | 'RESV_OS' {
  return tipo === 'O' ? 'RESV_OS' : 'RESV_DAV';
}

/** INFO do movimento de des-reserva: 'PR' + número da OP com 6 dígitos */
export function infoOp(idOp: number): string {
  return 'PR' + String(idOp).padStart(6, '0');
}

/**
 * Quanto desreservar: nunca mais que o pendente da reserva, nunca negativo.
 * Em 6 casas, como os campos DECIMAL(20,6) do ReservaCardex.
 */
export function qtdDesreserva(qtdPedida: number, qtdPendente: number): number {
  const casas = (v: number) => Math.round((Number(v) || 0) * 1e6) / 1e6;
  return Math.max(0, Math.min(casas(qtdPedida), casas(qtdPendente)));
}

/**
 * Quantidade a desreservar quando o usuário alterou a quantidade na OP:
 * proporcional ao que foi importado do documento.
 */
export function qtdProporcional(qtdDoc: number, qtdImportada: number, qtdGravada: number): number {
  if (!(qtdImportada > 0)) return Number(qtdDoc) || 0;
  const prop = (Number(qtdDoc) || 0) * ((Number(qtdGravada) || 0) / qtdImportada);
  return Math.max(0, Math.round(prop * 1e6) / 1e6);
}

/** O registro de reserva em aberto do item do documento, se houver */
async function reservaEmAberto(tipo: TipoReserva, idItem: number) {
  return consultarUm(
    `SELECT ID id, QTD_PEND qtd_pend
     FROM RESERVACARDEX
     WHERE ID_ITEM = :idItem AND FLUXO = 'R' AND TIPO = :tipo
       AND (NOT OK OR OK IS NULL)
     ORDER BY ID TOP 1`,
    { idItem, tipo },
  );
}

/**
 * Baixa a reserva do item do documento que a OP produziu ou consumiu.
 * Devolve quanto foi desreservado (0 = não havia reserva em aberto).
 */
export async function desreservarItem(
  idEmpresa: number,
  idOp: number,
  origem: OrigemDoc,
  qtd: number,
): Promise<number> {
  const mestre = await reservaEmAberto(origem.tipo, origem.idItem);
  if (!mestre) return 0;

  const baixa = qtdDesreserva(qtd, Number(mestre.qtd_pend || 0));
  if (baixa <= 0) return 0;

  // 1. movimento de des-reserva (rastro para o estorno)
  await executar(`
    INSERT INTO RESERVACARDEX
      (ID_EMPRESA, ID_REF, DATA, HORA, TIPO, FLUXO, QTD, LINK_TP, LINK_ID, ID_MESTRE, INFO)
    VALUES
      (${sqlInteiro(idEmpresa)}, ${sqlInteiro(origem.idReferencia)}, CURRENT_DATE, CURRENT_TIME,
       ${sqlTexto(origem.tipo, 1)}, 'D', ${sqlNumero(baixa)}, ${sqlTexto(LINK_TP_OP, 2)},
       ${sqlInteiro(idOp)}, ${sqlInteiro(mestre.id)}, ${sqlTexto(infoOp(idOp), 20)})
  `);

  // 2. mestre: soma o desreservado e fecha a reserva se zerou o pendente
  await executar(`
    UPDATE RESERVACARDEX
    SET QTD_DES = COALESCE(QTD_DES, 0) + ${sqlNumero(baixa)},
        QTD_PEND = QTD - QTD_DES,
        OK = (QTD_DES >= QTD)
    WHERE ID = ${sqlInteiro(mestre.id)}
  `);

  // 3. reserva instantânea da referência
  await executar(`
    UPDATE PRODUTOSREFEMPRESA
    SET ${campoInstantaneo(origem.tipo)} = COALESCE(${campoInstantaneo(origem.tipo)}, 0) - ${sqlNumero(baixa)}
    WHERE ID_EMPRESA = ${sqlInteiro(idEmpresa)} AND ID_REF = ${sqlInteiro(origem.idReferencia)}
  `);

  return baixa;
}

/**
 * Refaz a reserva do item do documento quando a movimentação da OP é excluída:
 * o caminho inverso, usando o movimento 'D' que a OP gravou como rastro.
 * Devolve quanto voltou a ficar reservado.
 */
export async function rereservarItem(
  idEmpresa: number,
  idOp: number,
  tipo: TipoReserva,
  idItemDoc: number,
  idReferencia: number,
): Promise<number> {
  const mestre = await consultarUm(
    `SELECT ID id FROM RESERVACARDEX
     WHERE ID_ITEM = :idItem AND FLUXO = 'R' AND TIPO = :tipo ORDER BY ID TOP 1`,
    { idItem: idItemDoc, tipo },
  );
  if (!mestre) return 0;

  const mov = await consultarUm(
    `SELECT ID id, QTD qtd, ID_REF id_ref FROM RESERVACARDEX
     WHERE FLUXO = 'D' AND ID_MESTRE = :idMestre AND LINK_TP = :linkTp AND LINK_ID = :idOp
     ORDER BY ID TOP 1`,
    { idMestre: Number(mestre.id), linkTp: LINK_TP_OP, idOp },
  );
  if (!mov) return 0;

  const volta = Math.max(0, Number(mov.qtd || 0));
  const idRef = Number(mov.id_ref || idReferencia);

  await executar(`
    UPDATE RESERVACARDEX
    SET QTD_DES = COALESCE(QTD_DES, 0) - ${sqlNumero(volta)},
        QTD_PEND = QTD - QTD_DES,
        OK = (QTD_DES >= QTD)
    WHERE ID = ${sqlInteiro(mestre.id)}
  `);

  await executar(`
    UPDATE PRODUTOSREFEMPRESA
    SET ${campoInstantaneo(tipo)} = COALESCE(${campoInstantaneo(tipo)}, 0) + ${sqlNumero(volta)}
    WHERE ID_EMPRESA = ${sqlInteiro(idEmpresa)} AND ID_REF = ${sqlInteiro(idRef)}
  `);

  await executar(`DELETE FROM RESERVACARDEX WHERE ID = ${sqlInteiro(mov.id)}`);

  return volta;
}

/**
 * Marca no documento que o item virou produção.
 *  - DAV: no cabeçalho, CAPTURADO = 'S' (o que o grid de DAV do ERP mostra) e a OP
 *    (ORCAMENTOM.ID_OP, que é o que tira o DAV da lista de pendentes daqui); no item,
 *    a quantidade produzida (ORCAMENTOP).
 *  - OS: só o cabeçalho (OSM.CAPTURADO), que é o que a OS tem.
 */
export async function marcarDocProduzido(origem: OrigemDoc, idOp: number, qtd: number) {
  if (origem.tipo === 'O') {
    await executar(`UPDATE OSM SET CAPTURADO = TRUE WHERE ID = ${sqlInteiro(origem.idDoc)}`);
    return;
  }
  await executar(`
    UPDATE ORCAMENTOP
    SET FLAG_PRODUCAO = 'S', QTDADE_PRODUZIDA = COALESCE(QTDADE_PRODUZIDA, 0) + ${sqlNumero(qtd)}
    WHERE ID = ${sqlInteiro(origem.idItem)}
  `);
  await executar(`
    UPDATE ORCAMENTOM SET CAPTURADO = 'S', ID_OP = ${sqlInteiro(idOp)}
    WHERE ID = ${sqlInteiro(origem.idDoc)}
  `);
}

/** Desmarca o item do documento na exclusão da movimentação da OP */
export async function desmarcarDocProduzido(tipo: TipoReserva, idItemDoc: number, qtd: number) {
  if (tipo === 'O') return; // a OS é desmarcada pelo cabeçalho, em marcarDocNaoCapturado
  await executar(`
    UPDATE ORCAMENTOP
    SET QTDADE_PRODUZIDA = COALESCE(QTDADE_PRODUZIDA, 0) - ${sqlNumero(qtd)}
    WHERE ID = ${sqlInteiro(idItemDoc)}
  `);
  await executar(`
    UPDATE ORCAMENTOP SET FLAG_PRODUCAO = ''
    WHERE ID = ${sqlInteiro(idItemDoc)} AND COALESCE(QTDADE_PRODUZIDA, 0) <= 0
  `);
}

/** O documento volta para a lista de pendentes: nada dele sobrou em nenhuma OP */
export async function marcarDocNaoCapturado(tipo: TipoReserva, idDoc: number) {
  if (tipo === 'O') {
    await executar(`UPDATE OSM SET CAPTURADO = FALSE WHERE ID = ${sqlInteiro(idDoc)}`);
    return;
  }
  // CAPTURADO fica 'S' de propósito: o ERP também o marca ao faturar o DAV (NF/cupom), e
  // aqui não dá para saber se o 'S' é nosso ou do faturamento. Voltar para vazio poderia
  // liberar um DAV já faturado para ser faturado de novo.
  await executar(`UPDATE ORCAMENTOM SET ID_OP = 0 WHERE ID = ${sqlInteiro(idDoc)}`);
}
