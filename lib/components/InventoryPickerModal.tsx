// lib/components/InventoryPickerModal.tsx
import { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, Pressable, FlatList, Modal, Image } from 'react-native';
import { toSafeImageUri } from '../utils/image';

/** One inventory item as a quotation needs it: what the Inventory page keeps for it. */
export interface InventoryPick {
  key: string;
  name: string;
  model: string;
  description: string;
  price: number | null;
  unit: string;
  stock: number | null;
  imageUrl: string | null;
}

/** Popup for picking an item from the Inventory as a quotation line: its picture, name, model, description, price and unit all come
 * with it, so nothing is retyped. */
export function InventoryPickerModal({
  visible,
  items,
  onSelect,
  onClose,
}: {
  visible: boolean;
  items: InventoryPick[];
  onSelect: (item: InventoryPick) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (visible) setSearch('');
  }, [visible]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((p) => `${p.name} ${p.model} ${p.description}`.toLowerCase().includes(q));
  }, [items, search]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable className="flex-1 items-center justify-center bg-black/40 px-6" onPress={onClose}>
        <Pressable onPress={() => {}} className="w-full rounded-xl bg-white p-3" style={{ maxWidth: 520, maxHeight: '80%' }}>
          <View className="mb-2 flex-row items-center justify-between">
            <Text className="text-base font-semibold text-gray-900">Pick from inventory</Text>
            <Pressable onPress={onClose} className="px-2 py-1">
              <Text className="text-sm font-semibold text-blue-700">Close</Text>
            </Pressable>
          </View>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search name, model or description"
            autoFocus
            className="mb-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          />
          <FlatList
            data={filtered}
            keyExtractor={(p) => p.key}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item: p }) => {
              const uri = toSafeImageUri(p.imageUrl);
              return (
                <Pressable onPress={() => onSelect(p)} className="flex-row items-center gap-3 border-b border-gray-100 px-2 py-2.5">
                  <View className="h-12 w-12 items-center justify-center overflow-hidden rounded-lg bg-gray-100">
                    {uri ? <Image source={{ uri }} className="h-full w-full" resizeMode="cover" /> : <Text>🖥️</Text>}
                  </View>
                  <View className="flex-1">
                    <Text className="text-sm font-semibold text-gray-900" numberOfLines={1}>{p.name}</Text>
                    {p.model ? <Text className="text-xs text-gray-500" numberOfLines={1} style={{ textTransform: 'none' }}>Model: {p.model}</Text> : null}
                    {p.description ? <Text className="text-xs text-gray-400" numberOfLines={1} style={{ textTransform: 'none' }}>{p.description}</Text> : null}
                  </View>
                  <View className="items-end">
                    <Text className="text-sm font-bold text-gray-900">{p.price != null ? `NPR ${p.price.toLocaleString()}` : '—'}</Text>
                    <Text className="text-xs text-gray-500" style={{ textTransform: 'none' }}>
                      {[p.unit ? `per ${p.unit}` : null, p.stock != null ? `${p.stock} in stock` : null].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </Pressable>
              );
            }}
            ListEmptyComponent={<Text className="px-2 py-3 text-center text-sm text-gray-400">Nothing in the inventory matches.</Text>}
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
}
