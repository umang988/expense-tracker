import { router } from 'expo-router';
import { Empty, Group, ListItem, Money, Screen, Section, T } from '../components/ui';
import { detectRecurring, type Cadence, type Recurring } from '../services/insights';
import { useLoad } from '../store/useLoad';
import { useAppTheme } from '../theme';
import { fmtDate } from '../utils/format';

const EVERY: Record<Cadence, string> = { weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' };

export default function RecurringScreen() {
  const { c } = useAppTheme();
  const [items, , loaded] = useLoad(() => detectRecurring(), [], [] as Recurring[]);
  const monthly = items.reduce((s, x) => s + x.monthly, 0);

  return (
    <Screen bottomInset={48}>
      {items.length ? (
        <Section footer="Found from payments to the same merchant, for about the same amount, at a steady interval. Food orders and shopping vary too much to show up here.">
          <Group style={{ alignItems: 'center' }}>
            <T variant="subhead">About this much a month</T>
            <Money value={monthly} size="lg" weight="700" />
            <T variant="caption">{items.length === 1 ? '1 recurring payment' : `${items.length} recurring payments`}</T>
          </Group>
        </Section>
      ) : null}
      {items.length ? (
        <Group divided>
          {items.map((x) => {
            return (
              <ListItem
                key={x.key}
                title={x.name}
                subtitle={`${EVERY[x.cadence]} · ${x.category}\n${x.overdue ? 'Was due' : 'Next'} around ${fmtDate(x.nextDate)}`}
                trailing={<Money value={x.amount} color={c.label} />}
                onPress={() => router.push({ pathname: '/transactions', params: { search: x.merchant } })}
              />
            );
          })}
        </Group>
      ) : loaded ? (
        <Empty
          icon="repeat"
          title="No recurring payments yet"
          subtitle="Subscriptions, rent and SIPs show up here after they've been paid at least three times."
        />
      ) : null}
    </Screen>
  );
}
