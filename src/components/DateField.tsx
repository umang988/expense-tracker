import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Pressable } from 'react-native';
import { radius, spacing, useAppTheme } from '../theme';
import { fmtDate, fmtDateTime } from '../utils/format';
import { T } from './ui';

/** Looks like a filled text field; opens the platform date (then time) picker. */
export function DateField({ value, onChange, withTime = true }: { value: number; onChange: (ms: number) => void; withTime?: boolean }) {
  const { c } = useAppTheme();
  const [step, setStep] = useState<'none' | 'date' | 'time'>('none');

  const handle = (e: DateTimePickerEvent, d?: Date) => {
    if (e.type === 'dismissed' || !d) {
      setStep('none');
      return;
    }
    if (step === 'date') {
      const cur = new Date(value);
      d.setHours(cur.getHours(), cur.getMinutes());
      onChange(d.getTime());
      setStep(withTime && process.env.EXPO_OS === 'android' ? 'time' : 'none');
    } else {
      onChange(d.getTime());
      setStep('none');
    }
  };

  return (
    <>
      <Pressable
        onPress={() => setStep('date')}
        accessibilityRole="button"
        accessibilityHint="Opens a date picker"
        android_ripple={{ color: c.ripple }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          backgroundColor: c.surfaceAlt,
          borderRadius: radius.md,
          borderCurve: 'continuous',
          overflow: 'hidden',
          minHeight: 50,
          paddingHorizontal: spacing.lg,
        }}
      >
        <Ionicons name="calendar-outline" size={20} color={c.secondaryLabel} />
        <T style={{ flex: 1 }}>{withTime ? fmtDateTime(value) : fmtDate(value)}</T>
      </Pressable>
      {step !== 'none' ? (
        <DateTimePicker
          value={new Date(value)}
          mode={step}
          onChange={handle}
          themeVariant={c.dark ? 'dark' : 'light'}
          accentColor={c.primary}
        />
      ) : null}
    </>
  );
}
