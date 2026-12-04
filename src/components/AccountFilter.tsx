import type { Account } from '../types';
import { ChipRow, type IconName } from './ui';

export function accountIcon(type: Account['type']): IconName {
  return type === 'credit_card' ? 'card' : type === 'cash' ? 'cash' : type === 'wallet' ? 'wallet' : 'business';
}

/** "All accounts" + one chip per account. value null = combined view. */
export function AccountFilter({
  accounts,
  value,
  onChange,
  allLabel = 'All accounts',
  scroll = true,
  hideAll,
}: {
  accounts: Account[];
  value: number | null;
  onChange: (id: number | null) => void;
  allLabel?: string;
  scroll?: boolean;
  /** Omit the "all / none" chip, e.g. when one account must be chosen. */
  hideAll?: boolean;
}) {
  return (
    <ChipRow<number | null>
      scroll={scroll}
      value={value}
      onChange={onChange}
      options={[
        ...(hideAll ? [] : [{ label: allLabel, value: null }]),
        ...accounts.map((a) => ({ label: a.name, value: a.id, icon: accountIcon(a.type) })),
      ]}
    />
  );
}
