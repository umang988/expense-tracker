import { Column, LinearProgressIndicator, Row, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxSize, fillMaxWidth, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

export type SpendWidgetProps = {
  /** "Dec 2026" */
  month: string;
  /** Formatted amounts, e.g. "₹12,450" */
  spent: string;
  today: string;
  /** "₹7,550 left of ₹20,000", or empty when there's no overall budget */
  budget: string;
  /** 0..1 */
  budgetPct: number;
  over: boolean;
};

// Runs in the widget's own runtime: no hooks, no outer constants, only props and environment.
function SpendWidget(props: SpendWidgetProps, env: WidgetEnvironment) {
  'widget';
  const dark = env.colorScheme === 'dark';
  const bg = dark ? '#1B1925' : '#FFFFFF';
  const label = dark ? '#E5E1F0' : '#1B1925';
  const muted = dark ? '#A9A4BC' : '#625D75';
  const accent = props.over ? (dark ? '#FFB0A8' : '#B3261E') : dark ? '#BDB1FF' : '#5B47C8';
  return (
    <Column verticalArrangement={{ spacedBy: 6 }} modifiers={[fillMaxSize(), cornerRadius(24), background(bg), paddingAll(16)]}>
      <Text color={muted} style={{ fontSize: 13 }}>{`Spent in ${props.month}`}</Text>
      <Text color={label} maxLines={1} style={{ fontSize: 28, fontWeight: '700' }}>
        {props.spent}
      </Text>
      <Row horizontalArrangement={{ spacedBy: 6 }}>
        <Text color={muted} style={{ fontSize: 13 }}>Today</Text>
        <Text color={label} style={{ fontSize: 13, fontWeight: '600' }}>
          {props.today}
        </Text>
      </Row>
      {props.budget ? (
        <Column verticalArrangement={{ spacedBy: 4 }} modifiers={[fillMaxWidth()]}>
          <LinearProgressIndicator progress={props.budgetPct} color={accent} trackColor={dark ? '#3C3672' : '#E8E4F6'} modifiers={[fillMaxWidth()]} />
          <Text color={props.over ? accent : muted} maxLines={1} style={{ fontSize: 12 }}>
            {props.budget}
          </Text>
        </Column>
      ) : null}
    </Column>
  );
}

export default createWidget<SpendWidgetProps>('SpendWidget', SpendWidget, {
  month: '',
  spent: '₹0',
  today: '₹0',
  budget: '',
  budgetPct: 0,
  over: false,
});
