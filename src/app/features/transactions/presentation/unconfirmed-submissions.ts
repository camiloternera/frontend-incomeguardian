import { Injectable, inject, signal } from '@angular/core';
import { CurrentUser } from '@core/session/current-user';
import { TransactionDraft } from '../domain/transaction';

/** Un registro enviado cuyo resultado no se conoce: con la misma clave se puede repetir sin duplicarlo. */
export interface UnconfirmedSubmission {
  key: string;
  draft: TransactionDraft;
  currency: string;
  userId: string | null;
}

const STORAGE_KEY = 'income-guardian.unconfirmed-transactions';

/**
 * Registros enviados que todavía no tienen respuesta. Se guardan en `sessionStorage` antes de enviarlos, así que una
 * recarga o un cambio de pantalla no pierde ni los datos ni la clave de idempotencia. Se quitan en cuanto el backend
 * responde (guardado o rechazado). Solo se muestran al usuario que los envió.
 */
@Injectable({ providedIn: 'root' })
export class UnconfirmedSubmissions {
  private readonly currentUser = inject(CurrentUser, { optional: true });
  private readonly all = signal<readonly UnconfirmedSubmission[]>(read());

  /** Los del usuario de la sesión. */
  mine(): UnconfirmedSubmission[] {
    const userId = this.userId();

    return this.all().filter((item) => item.userId === userId);
  }

  /** Se va a enviar (o a reintentar) este movimiento. */
  start(key: string, draft: TransactionDraft, currency: string): void {
    this.write([
      ...this.all().filter((item) => item.key !== key),
      { key, draft, currency, userId: this.userId() },
    ]);
  }

  /** El backend respondió, o la persona descartó el aviso. */
  finish(key: string): void {
    this.write(this.all().filter((item) => item.key !== key));
  }

  private userId(): string | null {
    return this.currentUser?.profile()?.id ?? null;
  }

  private write(items: readonly UnconfirmedSubmission[]): void {
    this.all.set(items);

    try {
      if (items.length) {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(items));
      } else {
        sessionStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // Sin almacenamiento disponible queda en memoria mientras la app siga abierta.
    }
  }
}

function read(): UnconfirmedSubmission[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]');

    return Array.isArray(stored) ? (stored as UnconfirmedSubmission[]) : [];
  } catch {
    return [];
  }
}
