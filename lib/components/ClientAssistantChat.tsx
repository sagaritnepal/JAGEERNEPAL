// lib/components/ClientAssistantChat.tsx
import { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  Image,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Animated,
  PanResponder,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Speech from 'expo-speech';
import { useAuthStore } from '../hooks/useAuth';
import { useSupabaseQuery } from '../hooks/useSupabase';
import { useClientAssistant, type ClientChatTurnResult } from '../hooks/useClientAssistant';
import { assistantStartPosition } from '../utils/assistantBubble';

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

const BUTTON_SIZE = 52;

/** The customer-facing counterpart to FloatingAssistantChat: same photo,
 * same drag-anywhere bubble, same talk-or-type conversation pattern - but
 * for describing a problem and booking a service request instead of a
 * Finance entry. Never submits the request itself; "Open Form" hands off
 * to the real request-details screen, pre-filled, for the client to review
 * and submit. */
export function ClientAssistantChat({ basePath }: { basePath: string }) {
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const profile = useAuthStore((state) => state.profile);
  const assistantName = profile?.full_name
    ? `${profile.full_name.split(' ')[0]}'s Assistant`
    : 'Jageer Assistant';

  const { data: categoryRows } = useSupabaseQuery('service_categories', {
    filters: { is_active: true },
    orderBy: { column: 'sort_order' },
  });
  const categories = (categoryRows ?? []).map((c) => c.label);

  const { messages, recording, sending, sendText, startRecording, stopRecordingAndSend, reset, greet } =
    useClientAssistant(categories);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [lastResult, setLastResult] = useState<ClientChatTurnResult | null>(null);
  const [speakEnabled, setSpeakEnabled] = useState(true);

  // A soft, continuously pulsing glow ring behind the photo - purely
  // decorative, so it loops for as long as the component is mounted (the
  // whole time the app is open) rather than tying it to any interaction.
  const glowPulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glowPulse, { toValue: 1, duration: 1300, useNativeDriver: true }),
        Animated.timing(glowPulse, { toValue: 0, duration: 1300, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [glowPulse]);
  const glowScale = glowPulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });
  const glowOpacity = glowPulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0.9] });

  const [basePos, setBasePos] = useState(() =>
    assistantStartPosition({ screenWidth, screenHeight, insetBottom: insets.bottom, size: BUTTON_SIZE })
  );
  const drag = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const dragged = useRef(false);
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        dragged.current = false;
        drag.setValue({ x: 0, y: 0 });
      },
      onPanResponderMove: (_evt, gesture) => {
        if (Math.abs(gesture.dx) > 4 || Math.abs(gesture.dy) > 4) dragged.current = true;
        drag.setValue({ x: gesture.dx, y: gesture.dy });
      },
      onPanResponderRelease: (_evt, gesture) => {
        drag.setValue({ x: 0, y: 0 });
        if (!dragged.current) {
          handleOpen();
          return;
        }
        setBasePos((prev) => ({
          x: clamp(prev.x + gesture.dx, 0, screenWidth - BUTTON_SIZE),
          y: clamp(prev.y + gesture.dy, insets.top, screenHeight - BUTTON_SIZE - insets.bottom),
        }));
      },
    })
  ).current;

  function close() {
    Speech.stop();
    setOpen(false);
    setLastResult(null);
    reset();
  }

  // Greets out loud the moment the chat opens, instead of leaving the
  // customer looking at an empty panel wondering if anything is there -
  // greet() only actually seeds the message on a genuinely fresh
  // conversation, so reopening mid-chat won't repeat it.
  function handleOpen() {
    setOpen(true);
    const greeting = "Namaste! How can I help you today?";
    greet(greeting);
    if (speakEnabled) Speech.speak(greeting, { pitch: 0.5, rate: 0.9 });
  }

  // Searching the device's voice list for one explicitly labeled "male"
  // turned out unreliable in practice - most Nepali TTS voices aren't
  // gender-labeled at all, and even when a match was found, the OS
  // sometimes silently ignored it (wrong language) and fell back to its
  // own default anyway. A pitch this low always has an audible effect
  // regardless of which voice actually ends up speaking, so it no longer
  // depends on finding a specific voice at all.
  async function speakReply(result: ClientChatTurnResult) {
    if (!speakEnabled || !result.reply) return;
    Speech.speak(result.reply, { pitch: 0.5, rate: 0.9 });
  }

  async function handleSendText() {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    const result = await sendText(text);
    if (result) {
      setLastResult(result);
      speakReply(result);
    }
  }

  async function handleMicPress() {
    if (recording) {
      const result = await stopRecordingAndSend();
      if (result) {
        setLastResult(result);
        speakReply(result);
      }
      return;
    }
    Speech.stop();
    await startRecording();
  }

  function handleOpenForm() {
    if (!lastResult?.category || !lastResult.action) return;
    const extra: string[] = [];
    if (lastResult.notes) extra.push(`assistantNotes=${encodeURIComponent(lastResult.notes)}`);
    if (lastResult.date) extra.push(`assistantDate=${encodeURIComponent(lastResult.date)}`);
    if (lastResult.time) extra.push(`assistantTime=${encodeURIComponent(lastResult.time)}`);
    if (lastResult.address) extra.push(`assistantAddress=${encodeURIComponent(lastResult.address)}`);
    const query = extra.length ? `&${extra.join('&')}` : '';
    close();
    router.push(
      `${basePath}/request-details?category=${encodeURIComponent(lastResult.category)}&action=${encodeURIComponent(lastResult.action)}&n=${Date.now()}${query}` as any
    );
  }

  return (
    <>
      <Animated.View
        {...panResponder.panHandlers}
        style={{
          position: 'absolute',
          left: basePos.x,
          top: basePos.y,
          transform: drag.getTranslateTransform(),
          width: BUTTON_SIZE,
          height: BUTTON_SIZE,
        }}
      >
        <View
          style={{
            width: BUTTON_SIZE,
            height: BUTTON_SIZE,
            borderRadius: BUTTON_SIZE / 2,
            backgroundColor: '#000000',
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 3,
            borderColor: '#FFFFFF',
            shadowColor: '#000000',
            shadowOpacity: 0.3,
            shadowRadius: 10,
            shadowOffset: { width: 0, height: 6 },
            elevation: 8,
          }}
        >
          <Image
            source={require('../../assets/hanuman-assistant.png')}
            style={{ width: BUTTON_SIZE - 8, height: BUTTON_SIZE - 8, borderRadius: (BUTTON_SIZE - 8) / 2, backgroundColor: '#FFFFFF' }}
            resizeMode="cover"
          />
        </View>

        <View
          style={{
            position: 'absolute',
            top: -2,
            right: -2,
            width: 20,
            height: 20,
            borderRadius: 10,
            backgroundColor: '#10B981',
            borderWidth: 2,
            borderColor: '#FFFFFF',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name="chatbubble" size={9} color="#FFFFFF" />
        </View>
      </Animated.View>

      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <Pressable style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'flex-end', padding: 16 }} onPress={close}>
            {/* The same chat box as Mansa's website: a black header with Hanuman's picture, a pale grey conversation, a black bubble for
                you and a white one for Hanuman, a round text box and a crimson Send. */}
            <Pressable
              onPress={() => {}}
              style={{
                width: Math.min(370, screenWidth - 24),
                height: Math.min(540, screenHeight - 32),
                backgroundColor: '#FFFFFF',
                borderRadius: 16,
                overflow: 'hidden',
                boxShadow: '0 12px 40px rgba(0,0,0,0.3)',
              }}
            >
              <View style={{ backgroundColor: '#000000', paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Image
                  source={require('../../assets/hanuman-assistant.png')}
                  style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#FFFFFF' }}
                  resizeMode="contain"
                />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '700', textTransform: 'none' }}>Hanuman AI</Text>
                  <Text style={{ color: '#FFFFFF', opacity: 0.8, fontSize: 11, textTransform: 'none' }} numberOfLines={2}>Jageer's assistant · tell me what you need</Text>
                </View>
                <Pressable
                  onPress={() => {
                    if (speakEnabled) Speech.stop();
                    setSpeakEnabled((v) => !v);
                  }}
                  hitSlop={8}
                  accessibilityLabel="Read replies aloud"
                >
                  <Ionicons name={speakEnabled ? 'volume-high' : 'volume-mute'} size={20} color="#FFFFFF" />
                </Pressable>
                <Pressable onPress={close} hitSlop={8} accessibilityLabel="Close chat">
                  <Ionicons name="close" size={24} color="#FFFFFF" />
                </Pressable>
              </View>

              <ScrollView style={{ flex: 1, backgroundColor: '#F4F6FA' }} contentContainerStyle={{ padding: 12, gap: 8 }} keyboardShouldPersistTaps="handled">
                <View style={{ alignSelf: 'flex-start', maxWidth: '88%', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E3E7EF', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 }}>
                  <Text style={{ color: '#111111', fontSize: 14, lineHeight: 20, textTransform: 'none' }}>{'Namaste! 🙏 I\'m Hanuman, your Jageer assistant. Tell me what\'s wrong, like "my water purifier isn\'t working" - or tap the mic and just say it.'}</Text>
                </View>
                {messages.map((m, i) => (
                  <View
                    key={i}
                    style={{
                      alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                      maxWidth: '88%',
                      backgroundColor: m.role === 'user' ? '#000000' : '#FFFFFF',
                      borderWidth: m.role === 'user' ? 0 : 1,
                      borderColor: '#E3E7EF',
                      borderRadius: 14,
                      paddingHorizontal: 12,
                      paddingVertical: 9,
                    }}
                  >
                    <Text style={{ color: m.role === 'user' ? '#FFFFFF' : '#111111', fontSize: 14, lineHeight: 20, textTransform: 'none' }}>{m.text}</Text>
                  </View>
                ))}
                {sending && <Text style={{ fontSize: 12, color: '#9CA3AF', textTransform: 'none' }}>Thinking…</Text>}
              </ScrollView>

              {lastResult?.ready && lastResult.category && lastResult.action && (
                <View className="mx-4 mb-2 flex-row items-center justify-between rounded-xl bg-emerald-50 px-3.5 py-2.5">
                  <Text className="flex-1 text-xs font-semibold text-emerald-700" numberOfLines={1}>
                    Ready: {lastResult.category} · {lastResult.action}
                  </Text>
                  <Pressable onPress={handleOpenForm} className="rounded-full bg-emerald-600 px-3 py-1.5">
                    <Text className="text-xs font-semibold text-white">Open Form</Text>
                  </Pressable>
                </View>
              )}

              <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, paddingBottom: Math.max(insets.bottom, 10), borderTopWidth: 1, borderTopColor: '#E3E7EF', backgroundColor: '#FFFFFF' }}
              >
                <Pressable
                  onPress={handleMicPress}
                  accessibilityLabel="Speak"
                  className="h-10 w-10 items-center justify-center rounded-full"
                  style={{ backgroundColor: recording ? '#FEF2F2' : '#F4F6FA' }}
                >
                  <Ionicons name={recording ? 'stop-circle' : 'mic-outline'} size={20} color={recording ? '#DC2626' : '#111111'} />
                </Pressable>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  placeholder={recording ? 'Listening…' : 'Type a message…'}
                  placeholderTextColor="#9CA3AF"
                  editable={!recording}
                  style={{ flex: 1, minWidth: 0, borderWidth: 1, borderColor: '#CFD6E3', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16, color: '#111111', backgroundColor: '#FFFFFF', textTransform: 'none' }}
                  onSubmitEditing={handleSendText}
                />
                <Pressable
                  onPress={handleSendText}
                  disabled={!draft.trim() || sending}
                  accessibilityLabel="Send"
                  style={{ height: 40, paddingHorizontal: 16, borderRadius: 999, backgroundColor: '#B3132F', alignItems: 'center', justifyContent: 'center', opacity: !draft.trim() || sending ? 0.4 : 1 }}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '600', fontSize: 14, textTransform: 'none' }}>Send</Text>
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}
