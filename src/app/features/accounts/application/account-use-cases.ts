import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { Account, AccountDraft, AccountKindOption, sortAccounts } from '../domain/account';
import { AccountKindRepository, AccountRepository } from '../domain/account.repository';
import { CardStatement } from '../domain/card-statement';
import { CardMonth } from '../domain/credit-card-calendar';

function trimmed(draft: AccountDraft): AccountDraft {
  return { ...draft, name: draft.name.trim() };
}

@Injectable()
export class ListAccountsUseCase {
  private readonly repository = inject(AccountRepository);

  execute(): Observable<Account[]> {
    return this.repository.list().pipe(map(sortAccounts));
  }
}

@Injectable()
export class GetAccountUseCase {
  private readonly repository = inject(AccountRepository);

  execute(id: number): Observable<Account> {
    return this.repository.get(id);
  }
}

@Injectable()
export class CreateAccountUseCase {
  private readonly repository = inject(AccountRepository);

  execute(draft: AccountDraft): Observable<Account> {
    return this.repository.create(trimmed(draft));
  }
}

@Injectable()
export class UpdateAccountUseCase {
  private readonly repository = inject(AccountRepository);

  execute(id: number, draft: AccountDraft): Observable<Account> {
    return this.repository.update(id, trimmed(draft));
  }
}

@Injectable()
export class DeactivateAccountUseCase {
  private readonly repository = inject(AccountRepository);

  execute(id: number): Observable<void> {
    return this.repository.deactivate(id);
  }
}

@Injectable()
export class GetCardStatementUseCase {
  private readonly repository = inject(AccountRepository);

  /** Extracto del mes de corte indicado; sin mes, el del próximo corte. */
  execute(accountId: number, month?: CardMonth): Observable<CardStatement> {
    return this.repository.statement(accountId, month);
  }
}

/** Qué interés se confirma: el de una cuota o el total del extracto. */
export type InterestTarget =
  | { kind: 'installment'; installmentId: number }
  | { kind: 'statement'; month: CardMonth };

@Injectable()
export class ConfirmCardInterestUseCase {
  private readonly repository = inject(AccountRepository);

  /** Confirma o corrige el interés facturado por el banco. */
  execute(accountId: number, target: InterestTarget, billedInterest: number): Observable<void> {
    return target.kind === 'installment'
      ? this.repository.confirmInstallmentInterest(accountId, target.installmentId, billedInterest)
      : this.repository.confirmStatementInterest(accountId, target.month, billedInterest);
  }
}

@Injectable()
export class ClearCardInterestUseCase {
  private readonly repository = inject(AccountRepository);

  /** Quita la confirmación: el interés vuelve a ser una estimación. */
  execute(accountId: number, target: InterestTarget): Observable<void> {
    return target.kind === 'installment'
      ? this.repository.clearInstallmentInterest(accountId, target.installmentId)
      : this.repository.clearStatementInterest(accountId, target.month);
  }
}

@Injectable()
export class ListAccountKindsUseCase {
  private readonly repository = inject(AccountKindRepository);

  /** Tipos de cuenta que ofrece el selector al crear o editar una cuenta. */
  execute(): Observable<AccountKindOption[]> {
    return this.repository.list();
  }
}
