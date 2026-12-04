import type { Emi } from '../types';
import { addMonths } from './format';

/** Standard reducing-balance EMI. rate = annual % */
export function calcEmi(principal: number, ratePct: number, months: number): number {
  const r = ratePct / 12 / 100;
  if (!r) return principal / months;
  const f = Math.pow(1 + r, months);
  return (principal * r * f) / (f - 1);
}

export interface EmiStatus {
  paid: number;
  remaining: number;
  nextDue: number | null;
  overdue: boolean;
  remainingPayable: number;
  principalLeft: number | null;
  endDate: number;
  done: boolean;
}

export function emiStatus(e: Emi & { paid_count: number }): EmiStatus {
  const paid = Math.min(e.tenure_months, e.paid_before + e.paid_count);
  const remaining = e.tenure_months - paid;
  const done = remaining <= 0;
  const nextDue = done ? null : addMonths(e.start_date, paid);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let principalLeft: number | null = null;
  if (e.principal && e.interest_rate != null) {
    const r = e.interest_rate / 12 / 100;
    principalLeft = r
      ? e.principal * Math.pow(1 + r, paid) - (e.emi_amount * (Math.pow(1 + r, paid) - 1)) / r
      : e.principal - e.emi_amount * paid;
    principalLeft = Math.max(0, principalLeft);
  }
  return {
    paid,
    remaining,
    nextDue,
    overdue: nextDue != null && nextDue < today.getTime() && e.active === 1,
    remainingPayable: remaining * e.emi_amount,
    principalLeft,
    endDate: addMonths(e.start_date, e.tenure_months - 1),
    done,
  };
}
