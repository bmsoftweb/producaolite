import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { DateField } from './DateField';
import { Toggle } from './Toggle';
import { ItemDav } from '../types';
import { fetchConfigPublica, fetchDavs } from '../services/api';
import { formatDateBR, hojeISO, formatDecimal } from '../utils/formatters';
import { INPUT_CLASS, LABEL_CLASS } from '@/components/FormCrm';
import { FileText, Search, Loader2, Check, AlertCircle } from 'lucide-react';

/** Última escolha de destino (Entradas/Saídas) guardada por navegador */
const DESTINO_CHAVE = 'producaolite:davDestino';

interface CapturaDavModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** destino 'E' = Entradas (produtos acabados), 'S' = Saídas (insumos consumidos) */
  onImportarItens: (itens: ItemDav[], destino: 'E' | 'S') => void;
}

export const CapturaDavModal: React.FC<CapturaDavModalProps> = ({
  isOpen,
  onClose,
  onImportarItens,
}) => {
  const [d1, setD1] = useState(hojeISO(-30));
  const [d2, setD2] = useState(hojeISO());
  const [numDav, setNumDav] = useState('');
  const [classific, setClassific] = useState('');
  // Só DAVs que ainda não geraram OP: evita produzir (e desreservar) duas vezes
  const [pendentes, setPendentes] = useState(true);
  const [desreserva, setDesreserva] = useState(false);
  // Destino dos itens: lembra a última escolha do usuário neste navegador
  const [destino, setDestino] = useState<'E' | 'S'>(() => {
    try {
      return localStorage.getItem(DESTINO_CHAVE) === 'S' ? 'S' : 'E';
    } catch {
      return 'E';
    }
  });
  const [itens, setItens] = useState<ItemDav[]>([]);
  const [selecionados, setSelecionados] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // Classificação de produção configurada no servidor (pode ser trocada aqui na busca)
  useEffect(() => {
    if (!isOpen) return;
    fetchConfigPublica()
      .then((c) => {
        setClassific(c.davClassificacao || '');
        setDesreserva(!!c.desreservarDav);
      })
      .catch(() => {});
  }, [isOpen]);

  const handleBuscar = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    try {
      setLoading(true);
      setErro(null);
      const res = await fetchDavs({
        d1,
        d2,
        id: numDav ? parseInt(numDav, 10) : undefined,
        classific,
        pendentes,
      });
      setItens(res);
      // Seleciona todos por padrão
      setSelecionados(new Set(res.map((_, idx) => idx)));
    } catch (err: any) {
      setErro(err.message || 'Erro ao consultar DAVs.');
    } finally {
      setLoading(false);
    }
  };

  const toggleItem = (index: number) => {
    const next = new Set(selecionados);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    setSelecionados(next);
  };

  const handleConfirmar = () => {
    const itensEscolhidos = itens.filter((_, idx) => selecionados.has(idx));
    if (itensEscolhidos.length === 0) {
      setErro('Selecione pelo menos um item para importar.');
      return;
    }
    try {
      localStorage.setItem(DESTINO_CHAVE, destino);
    } catch {}
    onImportarItens(itensEscolhidos, destino);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Capturar Itens do DAV / Orçamento"
      subtitle="Importe os itens do orçamento para as Entradas (produtos acabados) ou para as Saídas (insumos consumidos)"
      size="xl"
    >
      <div className="space-y-4">
        {/* Barra de Filtros */}
        <form onSubmit={handleBuscar} className="p-3 bg-stone-50 dark:bg-stone-800/40 rounded-xl border border-stone-200 dark:border-stone-800 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-3">
            <label className={LABEL_CLASS}>Data Inicial</label>
            <div >
              <DateField value={d1} onChange={setD1} />
            </div>
          </div>

          <div className="sm:col-span-3">
            <label className={LABEL_CLASS}>Data Final</label>
            <div >
              <DateField value={d2} onChange={setD2} />
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className={LABEL_CLASS}>Número do DAV (opcional)</label>
            <div >
              <input
                type="number"
                value={numDav}
                onChange={(e) => setNumDav(e.target.value)}
                placeholder="Todos"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className={LABEL_CLASS} title="Classificação do DAV (ORCAMENTOM) considerada produção" data-dica-desc="Em branco traz todas as classificações">Classificação</label>
            <div>
              <input
                type="text"
                maxLength={1}
                value={classific}
                onChange={(e) => setClassific(e.target.value.trim())}
                onFocus={(e) => e.target.select()}
                placeholder="Todas"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2 px-3 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 active:bg-amber-800 rounded-lg flex items-center justify-center gap-1.5 shadow-sm transition-colors disabled:opacity-50"
            >
              {loading ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
              <span>Consultar DAVs</span>
            </button>
          </div>

          <div className="sm:col-span-12 flex items-center justify-between gap-3">
            <Toggle
              size="sm"
              checked={pendentes}
              onChange={setPendentes}
              label="Só DAVs que ainda não geraram OP"
              title="Esconde os DAVs já capturados por uma OP"
            />
            {desreserva && (
              <span className="text-[11px] text-stone-500 dark:text-stone-400 whitespace-nowrap">
                A reserva do item é baixada ao gravar a OP.
              </span>
            )}
          </div>
        </form>

        {erro && (
          <div className="flex items-center gap-2 p-2.5 text-xs text-red-700 bg-red-50 dark:bg-red-950/40 dark:text-red-300 rounded-lg">
            <AlertCircle size={14} />
            <span>{erro}</span>
          </div>
        )}

        {/* Listagem de itens */}
        <div className="border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
          <div className="max-h-72 overflow-y-auto">
            {loading ? (
              <div className="py-12 flex flex-col items-center justify-center text-stone-400 gap-2">
                <Loader2 size={24} className="animate-spin text-amber-500" />
                <span className="text-xs">Buscando itens de orçamentos...</span>
              </div>
            ) : itens.length === 0 ? (
              <div className="py-10 text-center text-xs text-stone-400">
                Nenhum item de DAV encontrado para o filtro informado.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 font-semibold sticky top-0">
                  <tr>
                    <th className="p-2.5 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={selecionados.size === itens.length && itens.length > 0}
                        onChange={(e) => {
                          if (e.target.checked) setSelecionados(new Set(itens.map((_, i) => i)));
                          else setSelecionados(new Set());
                        }}
                        className="rounded text-amber-600"
                      />
                    </th>
                    <th className="p-2.5 text-center">DAV</th>
                    <th className="p-2.5 text-center">Data</th>
                    <th className="p-2.5">Cliente</th>
                    <th className="p-2.5">Código</th>
                    <th className="p-2.5">Descrição do Produto</th>
                    <th className="p-2.5 text-right">Qtd</th>
                    <th className="p-2.5 text-right">Reservado</th>
                    <th className="p-2.5 text-center">UN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800 text-stone-800 dark:text-stone-200">
                  {itens.map((it, idx) => {
                    const marcado = selecionados.has(idx);
                    return (
                      <tr
                        key={idx}
                        onClick={() => toggleItem(idx)}
                        className={`cursor-pointer transition-colors ${
                          marcado
                            ? 'bg-amber-50/60 dark:bg-amber-950/20'
                            : 'hover:bg-stone-50 dark:hover:bg-stone-800/50'
                        }`}
                      >
                        <td className="p-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={marcado}
                            onChange={() => toggleItem(idx)}
                            className="rounded text-amber-600"
                          />
                        </td>
                        <td className="p-2.5 text-center font-mono text-stone-500">{it.idOrc}</td>
                        <td className="p-2.5 text-center text-stone-500">{formatDateBR(it.dataDav)}</td>
                        <td className="p-2.5 text-stone-600 dark:text-stone-300 truncate max-w-[14rem]" title={it.nomeCliente}>
                          {it.nomeCliente}
                        </td>
                        <td className="p-2.5 font-mono text-stone-500">{it.idProduto}</td>
                        <td className="p-2.5 font-medium">{it.descricao}</td>
                        <td className="p-2.5 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatDecimal(it.qtdTotal)}
                        </td>
                        <td className="p-2.5 text-right font-mono text-stone-500">
                          {it.qtdReservada > 0 ? formatDecimal(it.qtdReservada) : '—'}
                        </td>
                        <td className="p-2.5 text-center text-stone-500 font-mono">{it.unvenda || 'UN'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-stone-200 dark:border-stone-800">
          <span className="text-xs text-stone-500">
            {selecionados.size} de {itens.length} item(ns) selecionado(s)
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-lg"
            >
              Cancelar
            </button>
            <select
              value={destino}
              onChange={(e) => setDestino(e.target.value as 'E' | 'S')}
              title="Para onde os itens do DAV vão"
              data-dica-desc="O normal é Entradas (produtos acabados); alguns clientes usam o contrário"
              className={INPUT_CLASS}
              style={{ width: 'auto' }}
            >
              <option value="E">Destino: Entradas (acabados)</option>
              <option value="S">Destino: Saídas (insumos)</option>
            </select>
            <button
              type="button"
              disabled={selecionados.size === 0}
              onClick={handleConfirmar}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 active:bg-amber-800 disabled:opacity-50 rounded-lg flex items-center gap-1.5 shadow-sm whitespace-nowrap"
            >
              <Check size={14} />
              <span>Importar para {destino === 'E' ? 'Entradas' : 'Saídas'}</span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
