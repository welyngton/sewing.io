import { identity } from '../net/identity';
import type { LeagueAnswer, Period, Row } from '../net/ranking';

interface GoogleButton {
  initialize(options: { client_id: string; callback: (answer: { credential: string }) => void }): void;
  renderButton(slot: HTMLElement, options: Record<string, string | number>): void;
}
declare global {
  interface Window { google?: { accounts: { id: GoogleButton } } }
}

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Tela do ranking, aberta por cima do menu. */
export class League {
  /** Só a última consulta pedida aparece, mesmo que uma anterior chegue depois. */
  private asked = 0;

  private google: Promise<void> | null = null;

  constructor(private readonly server: string) {
    const button = el('open-league');
    button.hidden = false;
    button.addEventListener('click', () => {
      el('league').hidden = false;
      el('close-league').focus();
      void this.load();
    });
    const close = () => {
      el('league').hidden = true;
      button.focus();
    };
    el('close-league').addEventListener('click', close);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && !el('league').hidden) close();
    });
    el('sign-out').addEventListener('click', () => {
      identity.signOut();
      void this.load();
    });
    el('league-period').addEventListener('change', () => void this.load());
  }

  private async load(): Promise<void> {
    const ask = ++this.asked;
    const period = document.querySelector<HTMLInputElement>('#league-period :checked')!.value as Period;
    el('league-rows').replaceChildren();
    this.note('Carregando…');
    let table: LeagueAnswer;
    try {
      const query = new URLSearchParams({ periodo: period, eu: await identity.id() });
      const answer = await fetch(`${this.server}/ranking?${query}`, { signal: AbortSignal.timeout(10_000) });
      if (!answer.ok) throw new Error(String(answer.status));
      table = await answer.json();
    } catch {
      if (ask === this.asked) this.note('Não deu para carregar o ranking. Tente de novo em instantes.');
      return;
    }
    if (ask !== this.asked) return;
    this.account(table.google);
    this.note(table.rows.length ? '' : 'Ninguém pontuou ainda. Termine uma partida online para abrir o placar.');
    el('league-rows').replaceChildren(...table.rows.map(line), ...(table.mine ? [line(table.mine)] : []));
  }

  /** O botão do Google só carrega para quem abre o ranking, e só se o servidor tiver o login ligado. */
  private account(clientId: string): void {
    el('signed').hidden = !identity.signedIn;
    el('signed-out').hidden = identity.signedIn || !clientId;
    if (identity.signedIn || !clientId) return;
    this.google ??= new Promise<void>((done, failed) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.onload = () => {
        const { id } = window.google!.accounts;
        id.initialize({ client_id: clientId, callback: ({ credential }) => void this.signIn(credential) });
        id.renderButton(el('google'), { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', locale: 'pt-BR' });
        done();
      };
      script.onerror = () => failed(new Error('Google'));
      document.head.append(script);
    }).catch(() => {
      this.google = null;
      el('signed-out').hidden = true;
    });
  }

  private async signIn(credential: string): Promise<void> {
    try {
      await identity.signIn(this.server, credential);
    } catch {
      return this.note('Não deu para entrar com o Google. Tente de novo em instantes.');
    }
    await this.load();
  }

  private note(text: string): void {
    el('league-note').textContent = text;
    el('league-note').hidden = !text;
  }
}

function line(row: Row): HTMLLIElement {
  const li = document.createElement('li');
  if (row.me) li.className = 'me';
  li.title = row.matches === 1 ? '1 partida' : `${row.matches} partidas`;
  for (const text of [`${row.place}º`, row.name, row.points.toLocaleString('pt-BR')]) {
    li.append(Object.assign(document.createElement('span'), { textContent: text }));
  }
  return li;
}
