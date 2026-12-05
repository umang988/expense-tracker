import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { getSetting } from '../db/database';
import { syncGmail } from './gmailSync';
import { processAppNotifications } from './paymentApps';
import { syncSms } from './smsSync';
import { runUpkeep } from './upkeep';

export const SYNC_TASK = 'expense-sync';

// Must run at module scope (imported from the root layout) so the OS can wake the task headlessly.
TaskManager.defineTask(SYNC_TASK, async () => {
  try {
    await processAppNotifications();
    await syncSms();
    if (await getSetting('gmailEmail')) await syncGmail();
    await runUpkeep({ backup: true });
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (e) {
    console.warn('background sync failed', e);
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function setBackgroundSync(enabled: boolean) {
  const registered = await TaskManager.isTaskRegisteredAsync(SYNC_TASK);
  if (enabled && !registered) {
    await BackgroundTask.registerTaskAsync(SYNC_TASK, { minimumInterval: 30 });
  } else if (!enabled && registered) {
    await BackgroundTask.unregisterTaskAsync(SYNC_TASK);
  }
}
