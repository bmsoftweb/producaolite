/**
 * Reserva de estoque do DAV (ReservaCardex + PRODUTOSREFEMPRESA.RESV_DAV).
 *
 * Mesmo mecanismo da unit compartilhada do ERP (`D:\projetos\Units\UFrmMovReserva.pas`):
 *
 *  - RESERVAR   (quem faz é o ERP, ao gravar o DAV tipo Pedido):
 *      INSERT RESERVACARDEX (TIPO='D', FLUXO='R', QTD, QTD_PEND=QTD,
 *                            LINK_TP='DA', LINK_ID=ORCAMENTOM.ID, ID_ITEM=ORCAMENTOP.ID)
 *      UPDATE PRODUTOSREFEMPRESA SET RESV_DAV = RESV_DAV + QTD
 *
 *  - DESRESERVAR (o que a produção faz aqui):
 *      1. acha o "mestre" pelo ID_ITEM (FLUXO='R', TIPO='D', ainda não OK)
 *      2. qtd = min(qtd, QTD_PEND)
 *      3. INSERT RESERVACARDEX (FLUXO='D', LINK_TP/LINK_ID = documento que desreservou,
 *                               ID_MESTRE, INFO)
 *      4. UPDATE no mestre: QTD_DES += qtd, QTD_PEND = QTD - QTD_DES, OK = (QTD_DES >= QTD)
 *      5. UPDATE PRODUTOSREFEMPRESA SET RESV_DAV = RESV_DAV - qtd
 *
 * A chave é sempre o ITEM do DAV (ORCAMENTOP.ID), nunca o produto.
 *
 * O enum de documentos do ERP (DA/OS/PV/NF/CF/NC/MA) não tem código para produção:
 * a OP entra como 'MA' (manual) em LINK_TP, com LINK_ID = ID da OP e o número da OP
 * em INFO ('PR000123'), que é o rastro para o estorno.
 *
 * A bmAPI aceita um comando por requisição e não tem transação: a ordem abaixo é a
 * segura — o movimento de des-reserva entra primeiro (deixa rastro), depois o mestre
 * (derruba o QTD_PEND) e por último o instantâneo. Repetir não duplica, porque a
 * segunda passada já encontra QTD_PEND menor (ou o mestre OK).
 */

import {
  consultarUm,
  executar,
  sqlInteiro,
  sqlNumero,
  sqlTexto,
} from './bmapi.js';

/** De onde veio o item da OP: o item do DAV que o gerou */
export interface OrigemDav {
  /** ORCAMENTOM.ID */
  idOrc: number;
  /** ORCAMENTOP.ID — a chave da reserva */
  idItem: number;
  /** ORCAMENTOP.ID_REFERENCIA — a chave do saldo/reserva em PRODUTOSREFEMPRESA */
  idReferencia: number;
  /** Quantidade do item na unidade de venda do DAV (é nela que a reserva está) */
  qtdDav: number;
}

/** Documento da OP no LINK_TP do ReservaCardex (o ERP não tem código para produção) */
const LINK_TP_OP = 'MA';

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
 * proporcional ao que foi importado do DAV.
 */
export function qtdProporcional(qtdDav: number, qtdImportada: number, qtdGravada: number): number {
  if (!(qtdImportada > 0)) return Number(qtdDav) || 0;
  const prop = (Number(qtdDav) || 0) * ((Number(qtdGravada) || 0) / qtdImportada);
  return Math.max(0, Math.round(prop * 1e6) / 1e6);
}

/** O registro de reserva em aberto do item do DAV, se houver */
async function reservaEmAberto(idItem: number) {
  return consultarUm(
    `SELECT ID id, QTD_PEND qtd_pend
     FROM RESERVACARDEX
     WHERE ID_ITEM = :idItem AND FLUXO = 'R' AND TIPO = 'D'
       AND (NOT OK OR OK IS NULL)
     ORDER BY ID TOP 1`,
    { idItem },
  );
}

/**
 * Baixa a reserva do item do DAV que a OP produziu.
 * Devolve quanto foi desreservado (0 = não havia reserva em aberto).
 */
export async function desreservarItemDav(
  idEmpresa: number,
  idOp: number,
  origem: OrigemDav,
  qtd: number,
): Promise<number> {
  const mestre = await reservaEmAberto(origem.idItem);
  if (!mestre) return 0;

  const baixa = qtdDesreserva(qtd, Number(mestre.qtd_pend || 0));
  if (baixa <= 0) return 0;

  // 1. movimento de des-reserva (rastro para o estorno)
  await executar(`
    INSERT INTO RESERVACARDEX
      (ID_EMPRESA, ID_REF, DATA, HORA, TIPO, FLUXO, QTD, LINK_TP, LINK_ID, ID_MESTRE, INFO)
    VALUES
      (${sqlInteiro(idEmpresa)}, ${sqlInteiro(origem.idReferencia)}, CURRENT_DATE, CURRENT_TIME,
       'D', 'D', ${sqlNumero(baixa)}, ${sqlTexto(LINK_TP_OP, 2)}, ${sqlInteiro(idOp)},
       ${sqlInteiro(mestre.id)}, ${sqlTexto(infoOp(idOp), 20)})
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
    SET RESV_DAV = COALESCE(RESV_DAV, 0) - ${sqlNumero(baixa)}
    WHERE ID_EMPRESA = ${sqlInteiro(idEmpresa)} AND ID_REF = ${sqlInteiro(origem.idReferencia)}
  `);

  return baixa;
}

/**
 * Refaz a reserva do item do DAV quando a movimentação da OP é excluída:
 * o caminho inverso, usando o movimento 'D' que a OP gravou como rastro.
 * Devolve quanto voltou a ficar reservado.
 */
export async function rereservarItemDav(
  idEmpresa: number,
  idOp: number,
  idItemDav: number,
  idReferencia: number,
): Promise<number> {
  const mestre = await consultarUm(
    `SELECT ID id FROM RESERVACARDEX
     WHERE ID_ITEM = :idItem AND FLUXO = 'R' AND TIPO = 'D' ORDER BY ID TOP 1`,
    { idItem: idItemDav },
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
    SET RESV_DAV = COALESCE(RESV_DAV, 0) + ${sqlNumero(volta)}
    WHERE ID_EMPRESA = ${sqlInteiro(idEmpresa)} AND ID_REF = ${sqlInteiro(idRef)}
  `);

  await executar(`DELETE FROM RESERVACARDEX WHERE ID = ${sqlInteiro(mov.id)}`);

  return volta;
}

/**
 * Marca no DAV que o item foi produzido: a OP no cabeçalho (ORCAMENTOM.ID_OP, que é o
 * que tira o DAV da lista de pendentes) e a quantidade no item (ORCAMENTOP).
 */
export async function marcarDavProduzido(origem: OrigemDav, idOp: number, qtd: number) {
  await executar(`
    UPDATE ORCAMENTOP
    SET FLAG_PRODUCAO = 'S', QTDADE_PRODUZIDA = COALESCE(QTDADE_PRODUZIDA, 0) + ${sqlNumero(qtd)}
    WHERE ID = ${sqlInteiro(origem.idItem)}
  `);
  await executar(`
    UPDATE ORCAMENTOM SET ID_OP = ${sqlInteiro(idOp)} WHERE ID = ${sqlInteiro(origem.idOrc)}
  `);
}

/** Desmarca o item do DAV na exclusão da movimentação da OP */
export async function desmarcarDavProduzido(idItemDav: number, qtd: number) {
  await executar(`
    UPDATE ORCAMENTOP
    SET QTDADE_PRODUZIDA = COALESCE(QTDADE_PRODUZIDA, 0) - ${sqlNumero(qtd)}
    WHERE ID = ${sqlInteiro(idItemDav)}
  `);
  await executar(`
    UPDATE ORCAMENTOP SET FLAG_PRODUCAO = ''
    WHERE ID = ${sqlInteiro(idItemDav)} AND COALESCE(QTDADE_PRODUZIDA, 0) <= 0
  `);
}
