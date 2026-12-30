// lib/components/requests/JobProblem.tsx
import { useState } from 'react';
import { Image, Modal, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../supabase';

const SIGNED_FOR_SECONDS = 3600;
/** The job table's Description cell: what the customer says is wrong, and the photos sent with it.
 * A long text is cut at `lines`; tapping it opens it in full. Tapping a photo shows it full size.
 * Only `thumbs` photos are drawn in the row; any more are counted on the last one and reached in the viewer.
 * With nothing written and no photo it draws `emptyText`, or nothing at all when that is left out. */
export function JobProblem({
  description,
  photoUrls,
  lines = 3,
  thumbs = 3,
  emptyText,
}: {
  description?: string | null;
  photoUrls?: string[] | null;
  lines?: number;
  thumbs?: number;
  emptyText?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const text = description?.trim();
  const paths = photoUrls ?? [];

  // photo_urls holds private storage paths, so each needs a signed link. Kept by path, so the list
  // refreshing does not sign (and download) the same photos again.
  const { data: signed, isError } = useQuery({
    queryKey: ['request-photo-links', paths],
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('request-photos').createSignedUrls(paths, SIGNED_FOR_SECONDS);
      if (error) throw error;
      return data.map((row) => row.signedUrl || null);
    },
    enabled: paths.length > 0,
    staleTime: (SIGNED_FOR_SECONDS - 600) * 1000,
    refetchInterval: (SIGNED_FOR_SECONDS - 600) * 1000,
  });

  if (!text && paths.length === 0) {
    return emptyText ? <Text className="text-[12px] text-gray-500">{emptyText}</Text> : null;
  }

  const extra = paths.length - thumbs;
  const viewingUrl = viewing != null ? signed?.[viewing] : null;
  const step = (by: number) => setViewing((at) => (at == null ? at : (at + by + paths.length) % paths.length));

  return (
    <View style={{ gap: 4, minWidth: 0 }}>
      {!!text && (
        <Pressable
          onPress={() => setExpanded((was) => !was)}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Show less of the description' : 'Show the full description'}
        >
          <Text className="text-[12px] text-gray-800" numberOfLines={expanded ? undefined : lines}>
            {text}
          </Text>
        </Pressable>
      )}
      {paths.length > 0 && (
        <View className="flex-row" style={{ gap: 4 }}>
          {paths.slice(0, thumbs).map((path, i) => {
            const url = signed?.[i];
            const failed = isError || (!!signed && !url);
            return (
              <Pressable
                key={path}
                onPress={() => setViewing(i)}
                disabled={!url}
                accessibilityRole="button"
                accessibilityLabel={failed ? 'This photo could not be loaded' : `Open problem photo ${i + 1} of ${paths.length}`}
                className="items-center justify-center overflow-hidden rounded-md bg-gray-100"
                style={{ width: 40, height: 40 }}
              >
                {url ? (
                  <Image source={{ uri: url }} style={{ width: 40, height: 40 }} resizeMode="cover" />
                ) : (
                  <Ionicons name={failed ? 'alert-circle-outline' : 'image-outline'} size={16} color={failed ? '#DC2626' : '#9CA3AF'} />
                )}
                {i === thumbs - 1 && extra > 0 && (
                  <View className="absolute inset-0 items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.55)' }}>
                    <Text className="text-[12px] font-bold text-white">{`+${extra}`}</Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      )}

      <Modal visible={viewing != null} transparent animationType="fade" onRequestClose={() => setViewing(null)}>
        <View className="flex-1 items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.85)' }}>
          <Pressable
            onPress={() => setViewing(null)}
            accessibilityRole="button"
            accessibilityLabel="Close the photo"
            className="h-full w-full items-center justify-center"
          >
            {viewingUrl ? (
              <Image source={{ uri: viewingUrl }} style={{ width: '100%', height: '90%' }} resizeMode="contain" />
            ) : (
              <Text className="text-sm text-white">This photo could not be loaded.</Text>
            )}
          </Pressable>
          <View
            pointerEvents="none"
            className="absolute right-4 top-4 h-9 w-9 items-center justify-center rounded-full"
            style={{ backgroundColor: 'rgba(255,255,255,0.2)' }}
          >
            <Ionicons name="close" size={20} color="#FFFFFF" />
          </View>
          {paths.length > 1 && (
            <View className="absolute bottom-6 flex-row items-center" style={{ gap: 16 }}>
              <Pressable onPress={() => step(-1)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Previous photo">
                <Ionicons name="chevron-back-circle" size={36} color="#FFFFFF" />
              </Pressable>
              <Text className="text-sm font-semibold text-white">{`${(viewing ?? 0) + 1} / ${paths.length}`}</Text>
              <Pressable onPress={() => step(1)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Next photo">
                <Ionicons name="chevron-forward-circle" size={36} color="#FFFFFF" />
              </Pressable>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}
