import { runAutoBackup } from './autoBackup';
import { checkBudgets, scheduleReminders } from './notify';
import { updateWidget } from './widget';

/**
 * Work that follows the data: reminders for the current cards and EMIs, budget alerts, the
 * home screen widget and the weekly backup. Each step fails on its own.
 */
export async function runUpkeep(opts: { backup?: boolean } = {}): Promise<void> {
  const steps: [string, () => Promise<unknown>][] = [
    ['reminders', scheduleReminders],
    ['budgets', checkBudgets],
    ['widget', updateWidget],
  ];
  if (opts.backup) steps.push(['backup', () => runAutoBackup()]);
  for (const [name, fn] of steps) {
    try {
      await fn();
    } catch (e) {
      console.warn(`upkeep: ${name} failed`, e);
    }
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;

/** Many writes arrive together (a sync imports dozens), so wait for them to settle. */
export function scheduleUpkeep(delay = 1500) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    runUpkeep();
  }, delay);
}
