import { Observable } from 'rxjs';
import { Account, AccountDraft, AccountKindOption } from './account';
import { CardStatement } from './card-statement';
import { CardMonth } from './credit-card-calendar';

/**
 * Puerto: cómo llega el dominio de cuentas al backend. Se implementa en infrastructure.
 * Todo fallo llega como `AccountError`.
 */
export abstract class AccountRepository {
  /** Cuentas del usuario, activas y desactivadas. */
  abstract list(): Observable<Account[]>;

  /** Una cuenta del usuario por su identificador, aunque esté desactivada. */
  abstract get(id: number): Observable<Account>;

  /** Crea una cuenta para el usuario. */
  abstract create(draft: AccountDraft): Observable<Account>;

  /** Actualiza una cuenta activa del usuario. */
  abstract update(id: number, draft: AccountDraft): Observable<Account>;

  /** El backend desactiva la cuenta; sigue apareciendo en `list` con `isActive` en false. */
  abstract deactivate(id: number): Observable<void>;

  /** Extracto de una tarjeta en el mes de corte indicado; sin mes, el del próximo corte. */
  abstract statement(id: number, month?: CardMonth): Observable<CardStatement>;

  /** Confirma o corrige el interés que el banco facturó en una cuota (0: el banco no cobró). Idempotente. */
  abstract confirmInstallmentInterest(accountId: number, installmentId: number, billedInterest: number): Observable<void>;

  /** Quita la confirmación del interés de una cuota: vuelve a ser una estimación. Idempotente. */
  abstract clearInstallmentInterest(accountId: number, installmentId: number): Observable<void>;

  /** Confirma el interés TOTAL del extracto, cuando el banco no lo desglosa por compra. Idempotente. */
  abstract confirmStatementInterest(accountId: number, month: CardMonth, billedInterest: number): Observable<void>;

  /** Quita el interés total del extracto. Idempotente. */
  abstract clearStatementInterest(accountId: number, month: CardMonth): Observable<void>;
}

/** Puerto: el catálogo de tipos de cuenta activos, para el selector de tipo. */
export abstract class AccountKindRepository {
  /** Tipos activos que la app sabe manejar, en el orden del backend. */
  abstract list(): Observable<AccountKindOption[]>;
}
