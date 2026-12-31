import { isKey, newKey, playerId } from './ranking';

const KEY = 'sewing.io.chave';
const ACCOUNT = 'sewing.io.conta';

function read(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

function write(name: string, value: string): void {
  try {
    localStorage.setItem(name, value);
  } catch {
    // Navegação privada: a identidade dura até fechar a página.
  }
}

/** Quem joga neste aparelho: uma chave sorteada, que o login opcional liga a uma conta do Google. */
class Identity {
  key: string;
  signedIn = read(ACCOUNT) === 'google';

  constructor() {
    const saved = read(KEY);
    this.key = isKey(saved) ? saved : newKey();
    if (this.key !== saved) write(KEY, this.key);
  }

  id(): Promise<string> {
    return playerId(this.key);
  }

  /** Liga este aparelho à conta. Falha se o servidor não aceitar a credencial. */
  async signIn(server: string, credential: string): Promise<void> {
    // Texto puro dispensa a consulta prévia do navegador, que gastaria mais uma requisição.
    const answer = await fetch(`${server}/entrar`, {
      method: 'POST', body: JSON.stringify({ chave: this.key, credencial: credential }), signal: AbortSignal.timeout(10_000),
    });
    if (!answer.ok) throw new Error(String(answer.status));
    this.signedIn = true;
    write(ACCOUNT, 'google');
  }

  /** Volta a ser visitante, com uma chave nova: a antiga continua sendo da conta. */
  signOut(): void {
    this.key = newKey();
    this.signedIn = false;
    write(KEY, this.key);
    write(ACCOUNT, '');
  }
}

export const identity = new Identity();
