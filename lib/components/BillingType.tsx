// lib/components/BillingType.tsx
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { BillingType } from '../../types/database.types';

/** How a job is charged: the customer pays, it is a warranty repair, or an AMC (annual maintenance
 * contract) covers it (see migration 0129). Each has its own icon and words, never colour alone. */
export const BILLING_TYPES: Record<
  BillingType,
  { label: string; hint: string; icon: keyof typeof Ionicons.glyphMap; fg: string; bg: string; border: string }
> = {
  paid: { label: 'Paid', hint: 'Customer pays', icon: 'cash-outline', fg: '#1D4ED8', bg: '#EFF6FF', border: '#2563EB' },
  warranty: {
    label: 'Warranty',
    hint: 'Under warranty',
    icon: 'shield-checkmark',
    fg: '#047857',
    bg: '#ECFDF5',
    border: '#059669',
  },
  amc: { label: 'AMC', hint: 'Annual contract', icon: 'repeat', fg: '#6D28D9', bg: '#F5F3FF', border: '#7C3AED' },
};

/** The tag that marks a warranty or AMC job in lists and on the job itself. An ordinary paid job
 * shows nothing, so the two that need attention stand out. */
export function BillingTypeBadge({ type }: { type: BillingType | null | undefined }) {
  if (!type || type === 'paid') return null;
  const t = BILLING_TYPES[type];
  return (
    <View
      accessible
      accessibilityLabel={`${t.label} job`}
      className="flex-row items-center self-start rounded-md px-2 py-0.5"
      style={{ gap: 4, backgroundColor: t.bg, borderWidth: 1, borderColor: t.border }}
    >
      <Ionicons name={t.icon} size={12} color={t.fg} />
      <Text className="text-[11px] font-extrabold" style={{ color: t.fg }}>
        {t.label.toUpperCase()}
      </Text>
    </View>
  );
}

/** Paid / Warranty / AMC, one of the three. */
export function BillingTypePicker({
  value,
  onChange,
  wide,
}: {
  value: BillingType;
  onChange: (next: BillingType) => void;
  wide: boolean;
}) {
  return (
    <View className="flex-row" style={{ gap: 8 }} accessibilityRole="radiogroup">
      {(Object.keys(BILLING_TYPES) as BillingType[]).map((key) => {
        const t = BILLING_TYPES[key];
        const on = value === key;
        return (
          <Pressable
            key={key}
            onPress={() => onChange(key)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${t.label}, ${t.hint}`}
            className={`flex-1 items-center justify-center rounded-xl px-2 py-2.5 ${wide ? 'flex-row' : ''}`}
            style={{
              gap: wide ? 10 : 4,
              minHeight: 64,
              borderWidth: 2,
              borderColor: on ? t.border : '#E5E7EB',
              backgroundColor: on ? t.bg : '#FFFFFF',
            }}
          >
            <Ionicons name={on ? 'checkmark-circle' : t.icon} size={20} color={on ? t.fg : '#6B7280'} />
            <View className={wide ? '' : 'items-center'}>
              <Text className="text-sm font-bold" style={{ color: on ? t.fg : '#111827' }}>
                {t.label}
              </Text>
              <Text className="text-[11px] text-gray-500" numberOfLines={1}>
                {t.hint}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
