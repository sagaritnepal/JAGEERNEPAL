import { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, Image } from 'react-native';
import { toSafeImageUri } from '../utils/image';
import type { Product } from '../../types/database.types';

const SPEED = 40; // pixels a second
const CARD_WIDTH = 168;
const GAP = 12;

/** One line of products drifting from left to right (web only: used by the public home page).
 * It stops while the pointer or a finger is on it, can still be scrolled by hand, and stays still for
 * people who ask their system for less motion. The list is drawn twice so the loop has no seam. */
export function ProductStrip({ products, onOpen }: { products: Product[]; onOpen: () => void }) {
  const scroller = useRef<ScrollView>(null);
  const paused = useRef(false);
  const [width, setWidth] = useState(0);
  const loops = width > 0 && products.length * (CARD_WIDTH + GAP) > width;
  const items = loops ? [...products, ...products] : products;

  useEffect(() => {
    if (!loops || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const node = (scroller.current as unknown as { getScrollableNode?: () => HTMLElement } | null)?.getScrollableNode?.();
    if (!node) return;
    const half = products.length * (CARD_WIDTH + GAP);
    let position = half;
    node.scrollLeft = position;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      // The browser rounds scrollLeft, so keep the exact position here unless someone scrolled by hand.
      if (Math.abs(node.scrollLeft - position) > 2) position = node.scrollLeft;
      if (!paused.current) {
        position -= (SPEED * Math.min(now - last, 50)) / 1000;
        if (position <= 0) position += half;
        node.scrollLeft = position;
      }
      last = now;
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [loops, products.length]);

  const pause = () => (paused.current = true);
  const resume = () => (paused.current = false);
  // The DOM's mouse and touch events: web only, so typed as an object.
  const events = { onMouseEnter: pause, onMouseLeave: resume, onTouchStart: pause, onTouchEnd: resume } as object;

  return (
    <View {...events} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false}>
        {items.map((item, index) => (
          <Pressable
            key={`${item.id}-${index}`}
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityLabel={`${item.name}, NPR ${Number(item.price).toLocaleString()}`}
            className="rounded-xl border border-gray-200 bg-white p-2.5"
            style={{ width: CARD_WIDTH, marginRight: GAP }}
          >
            <View className="mb-2 items-center justify-center overflow-hidden rounded-lg bg-gray-100" style={{ height: 120 }}>
              {item.image_url ? (
                <Image source={{ uri: toSafeImageUri(item.image_url)! }} className="h-full w-full" resizeMode="cover" />
              ) : (
                <Text className="text-3xl">🖥️</Text>
              )}
            </View>
            <Text className="text-[13px] font-semibold text-gray-900" numberOfLines={1}>
              {item.name}
            </Text>
            <Text className="text-sm font-bold text-gray-900">NPR {Number(item.price).toLocaleString()}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
