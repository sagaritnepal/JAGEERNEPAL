import { useMemo, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSupabaseQuery } from '../hooks/useSupabase';
import { AppLogo } from './AppLogo';
import { CategoryGrid, categoryColumnsFor } from './CategoryGrid';
import { ProductStrip } from './ProductStrip';
import { ROLE_ACCENT } from '../constants/roleColors';

const PAGE_WIDTH = 1200;
const STEPS = [
  { icon: 'construct-outline', title: '1. Pick a service', text: 'Choose what needs installing or repairing.' },
  { icon: 'create-outline', title: '2. Send your request', text: 'Sign in and tell us the problem and where you are.' },
  { icon: 'checkmark-done-outline', title: '3. Track the job', text: 'Follow its status until the work is done.' },
] as const;

const goToLogin = () => router.push('/(auth)/login');
const goToGetStarted = () => router.push('/(auth)/get-started');

/** The website's home page for visitors who are not signed in: services first, with one line of shop
 * products in the middle and Login in the top right. Looking is open; booking or buying asks to sign in.
 * The database only ever returns reseller (retail) listings to a visitor (migration 0017). */
export function PublicHome() {
  const { width } = useWindowDimensions();
  const [search, setSearch] = useState('');
  const [gridWidth, setGridWidth] = useState(0);
  const columns = width < 600 ? 3 : categoryColumnsFor(gridWidth);

  const {
    data: categories,
    isLoading,
    isError,
    refetch,
  } = useSupabaseQuery('service_categories', { filters: { is_active: true }, orderBy: { column: 'sort_order' } });
  const { data: products } = useSupabaseQuery('products', { filters: { seller_role: 'reseller' } });

  const inStock = useMemo(
    () => (products ?? []).filter((p) => p.stock_level > 0 && p.is_listed !== false && Number(p.price) > 0),
    [products]
  );
  const query = search.trim().toLowerCase();
  const matches = (categories ?? []).filter((c) => !query || c.label.toLowerCase().includes(query));

  // The shop line sits part-way down the services, so a phone does not have to scroll past all of them.
  const before = query ? matches.length : columns * (width < 600 ? 4 : 2);

  return (
    <View className="flex-1 bg-gray-50">
      <View className="border-b border-gray-200 bg-white px-4 py-3">
        <View className="w-full flex-row items-center justify-between self-center" style={{ maxWidth: PAGE_WIDTH }}>
          <View className="flex-row items-center gap-2.5">
            <AppLogo size={44} />
            <Text className="text-lg font-extrabold text-gray-900">Jageer Nepal</Text>
          </View>
          <Pressable
            onPress={goToGetStarted}
            accessibilityRole="button"
            className="min-h-[44px] justify-center rounded-full px-6"
            style={{ backgroundColor: ROLE_ACCENT.client }}
          >
            <Text className="text-sm font-bold text-white">Login</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 48 }}>
        <View className="items-center bg-white px-4 py-10">
          <Text className="text-center text-3xl font-extrabold text-gray-900">IT and home services, done right</Text>
          <Text className="mt-2 text-center text-base text-gray-600">
            CCTV, computers, networking, appliances and more.
          </Text>
          <Pressable
            onPress={goToLogin}
            accessibilityRole="button"
            className="mt-5 min-h-[48px] justify-center rounded-full px-8"
            style={{ backgroundColor: ROLE_ACCENT.client }}
          >
            <Text className="text-base font-bold text-white">Book a Service</Text>
          </Pressable>
          <View className="mt-5 w-full max-w-md flex-row items-center rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3">
            <Ionicons name="search" size={18} color="#6B7280" />
            <TextInput
              value={search}
              onChangeText={setSearch}
              accessibilityLabel="Search services"
              placeholder="Search for services..."
              placeholderTextColor="#6B7280"
              className="ml-2 flex-1 text-base text-gray-900"
            />
          </View>
        </View>

        <View className="w-full self-center px-4 pt-6" style={{ maxWidth: PAGE_WIDTH }}>
          <Text className="mb-4 text-xl font-extrabold text-gray-900">Our services</Text>
          <View onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}>
            <CategoryGrid categories={matches.slice(0, before)} onSelect={goToLogin} columns={columns} />
          </View>
          {isLoading && <Text className="text-gray-500">Loading…</Text>}
          {isError && (
            <Pressable onPress={() => refetch()} accessibilityRole="button" className="py-3">
              <Text className="text-gray-700">Services could not be loaded. Tap to try again.</Text>
            </Pressable>
          )}
          {!isLoading && !isError && matches.length === 0 && (
            <Text className="text-gray-500">No service matches your search.</Text>
          )}

          {inStock.length > 0 && (
            <View className="mb-8 mt-3">
              <View className="mb-3 flex-row items-center justify-between">
                <Text className="text-xl font-extrabold text-gray-900">From our shop</Text>
                <Pressable onPress={goToLogin} accessibilityRole="button" className="min-h-[44px] justify-center pl-4">
                  <Text className="text-sm font-bold" style={{ color: ROLE_ACCENT.client }}>
                    See all
                  </Text>
                </Pressable>
              </View>
              <ProductStrip products={inStock} onOpen={goToLogin} />
            </View>
          )}

          {matches.length > before && (
            <CategoryGrid categories={matches.slice(before)} onSelect={goToLogin} columns={columns} />
          )}

          <Text className="mb-3 mt-10 text-xl font-extrabold text-gray-900">How it works</Text>
          <View className={width < 700 ? 'gap-3' : 'flex-row gap-4'}>
            {STEPS.map((step) => (
              <View
                key={step.title}
                className="rounded-2xl border border-gray-200 bg-white p-4"
                style={width < 700 ? undefined : { flex: 1 }}
              >
                <Ionicons name={step.icon} size={24} color={ROLE_ACCENT.client} />
                <Text className="mt-2 text-base font-bold text-gray-900">{step.title}</Text>
                <Text className="mt-1 text-sm text-gray-600">{step.text}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
