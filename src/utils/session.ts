import { Empresa, ServidorInfo, Usuario } from '../types';

const SESSAO = 'producaolite_sessao';
const LEMBRETE = 'producaolite_lembrar_email';

export interface SessaoSalva {
  token: string;
  usuario: Usuario;
  empresa: Empresa;
  servidor: ServidorInfo;
}

function seguro<T>(fn: () => T, padrao: T): T {
  try { return fn(); } catch { return padrao; }
}

export function lerSessao(): SessaoSalva | null {
  return seguro(() => {
    const bruto = localStorage.getItem(SESSAO) ?? sessionStorage.getItem(SESSAO);
    const sessao = bruto ? (JSON.parse(bruto) as SessaoSalva) : null;
    return sessao?.servidor ? sessao : null;
  }, null);
}

export function salvarSessao(sessao: SessaoSalva, lembrar: boolean) {
  seguro(() => {
    const destino = lembrar ? localStorage : sessionStorage;
    const outro = lembrar ? sessionStorage : localStorage;
    destino.setItem(SESSAO, JSON.stringify(sessao));
    outro.removeItem(SESSAO);
  }, undefined);
}

export function atualizarSessao(parcial: Partial<SessaoSalva>) {
  seguro(() => {
    for (const s of [localStorage, sessionStorage]) {
      const bruto = s.getItem(SESSAO);
      if (bruto) s.setItem(SESSAO, JSON.stringify({ ...JSON.parse(bruto), ...parcial }));
    }
  }, undefined);
}

export function limparSessao() {
  seguro(() => {
    localStorage.removeItem(SESSAO);
    sessionStorage.removeItem(SESSAO);
  }, undefined);
}

/**
 * "Lembrar neste dispositivo": token do servidor, usuário e senha do último acesso.
 * ATENÇÃO: o base64 só evita a leitura de relance; NÃO é criptografia.
 */
export interface Lembrete {
  tokenServidor: string;
  email: string;
  senha: string;
}

const codificar = (s: string) => btoa(unescape(encodeURIComponent(s)));
const decodificar = (s?: string) => (s ? decodeURIComponent(escape(atob(s))) : '');

export function lerLembrete(): Lembrete | null {
  return seguro(() => {
    const bruto = localStorage.getItem(LEMBRETE);
    if (!bruto) return null;
    // Até a 1.0.9 a chave guardava só o usuário, em texto puro
    if (!bruto.startsWith('{')) return { tokenServidor: '', email: bruto, senha: '' };
    const l = JSON.parse(bruto);
    return { tokenServidor: decodificar(l.tokenServidor), email: String(l.email || ''), senha: decodificar(l.senha) };
  }, null);
}
export function salvarLembrete({ tokenServidor, email, senha }: Lembrete) {
  seguro(
    () => localStorage.setItem(LEMBRETE, JSON.stringify({ tokenServidor: codificar(tokenServidor), email, senha: codificar(senha) })),
    undefined,
  );
}
export function limparLembrete() {
  seguro(() => localStorage.removeItem(LEMBRETE), undefined);
}
