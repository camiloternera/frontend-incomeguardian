import { DashboardOverview } from './dashboard-overview';
import { RecentMovement } from './recent-movement';

/*
 * Solo ayudas de presentación. Las cifras financieras (gasto mensual, comprometido, disponible…) las calcula el
 * backend: el frontend ya no las recalcula.
 */

/** Promedios mensuales de los meses anteriores al del resumen. */
export interface PreviousAverages {
  months: number;
  income: number;
  expenses: number;
}

/** Movimientos de un mismo día. */
export interface MovementDay {
  /** Fecha ISO del día. */
  date: string;
  /** `today` o `yesterday` respecto a `asOf`; `null` para días anteriores. */
  relative: 'today' | 'yesterday' | null;
  movements: RecentMovement[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Fecha ISO (`yyyy-mm-dd`) a milisegundos UTC, sin depender de la zona horaria. */
function toUtc(date: string): number {
  const [year, month, day] = date.split('-').map(Number);

  return Date.UTC(year, month - 1, day);
}

/** Promedia ingresos y gastos de los meses previos al del resumen; `null` si no hay ninguno. */
export function previousAverages(overview: Pick<DashboardOverview, 'month' | 'cashFlow'>): PreviousAverages | null {
  const previous = overview.cashFlow.filter((point) => point.month < overview.month);

  if (previous.length === 0) {
    return null;
  }

  const total = previous.reduce(
    (sum, point) => ({ income: sum.income + point.income, expenses: sum.expenses + point.expenses }),
    { income: 0, expenses: 0 },
  );

  return {
    months: previous.length,
    income: total.income / previous.length,
    expenses: total.expenses / previous.length,
  };
}

/** Agrupa por día (hora de Colombia) una lista ya ordenada del más reciente al más antiguo, sin reordenarla. */
export function groupByDay(movements: readonly RecentMovement[], today: string): MovementDay[] {
  const groups: MovementDay[] = [];
  const todayMs = toUtc(today);

  for (const movement of movements) {
    const last = groups.at(-1);

    if (last?.date === movement.day) {
      last.movements.push(movement);
      continue;
    }

    const difference = Math.round((todayMs - toUtc(movement.day)) / DAY_MS);
    const relative = difference === 0 ? 'today' : difference === 1 ? 'yesterday' : null;

    groups.push({ date: movement.day, relative, movements: [movement] });
  }

  return groups;
}
