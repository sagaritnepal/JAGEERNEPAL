// lib/components/FloatingAssistantChat.tsx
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
import { useChatAssistant, type ChatTurnResult } from '../hooks/useChatAssistant';
import { useStatementImport, usePendingStatementRows } from '../hooks/useStatementImport';
import { assistantStartPosition } from '../utils/assistantBubble';
import { useAlertStore } from '../utils/alert';
import { FINANCE_ACTION_META, buildFinancePrefillRoute } from '../utils/financeVoiceActions';

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

const BUTTON_SIZE = 52;

/** The app-wide floating chat launcher: the owner's own photo in a
 * shadow-lifted circle, bottom-left, on every Finance-capable screen (see
 * app/_layout.tsx). Opens a real conversation (type or speak) that can ask
 * a clarifying question before it has enough to act - once it does, it
 * hands off to the exact same Finance forms Scan Bill and the voice button
 * use, pre-filled but never auto-saved. */
export function FloatingAssistantChat({ basePath }: { basePath: string }) {
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const profile = useAuthStore((state) => state.profile);
  const userId = useAuthStore((state) => state.session?.user.id);
  const { picking, pickAndParse } = useStatementImport(userId);
  const assistantName = profile?.full_name ? `${profile.full_name.split(' ')[0]} AI Assistant` : 'Jageer Assistant';
  const { messages, recording, sending, sendText, startRecording, stopRecordingAndSend, reset } = useChatAssistant();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [lastResult, setLastResult] = useState<ChatTurnResult | null>(null);
  const [speakEnabled, setSpeakEnabled] = useState(true);

  // A soft, continuously pulsing glow ring behind the photo - purely
  // decorative, so it loops for as long as the component is mounted.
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

  // The bubble can be dragged anywhere on screen (starts bottom-left) - a
  // committed position (React state, survives re-renders) plus a live
  // Animated delta that resets to zero and folds into that position on
  // release, so dragging feels smooth without ever reading Animated's
  // private internals. A release that barely moved (a real tap) opens the
  // chat instead of "dropping" the bubble in place.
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
          setOpen(true);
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

  // Searching the device's voice list for one explicitly labeled "male"
  // turned out unreliable in practice - most Nepali TTS voices aren't
  // gender-labeled at all, and even when a match was found, the OS
  // sometimes silently ignored it (wrong language) and fell back to its
  // own default anyway. A pitch this low always has an audible effect
  // regardless of which voice actually ends up speaking, so it no longer
  // depends on finding a specific voice at all.
  async function speakReply(result: ChatTurnResult) {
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

  // An attached Excel file is a bank/wallet statement: parse it here, then
  // hand the rows to the same review screen as Finance > Import Statement
  // (nothing is saved until the owner confirms there).
  async function handleAttach() {
    Speech.stop();
    const rows = await pickAndParse();
    if (!rows) {
      // A bad file is reported as a toast, which renders under this modal -
      // close it so the reason is actually visible. (A cancelled picker
      // queues nothing, so the chat stays open then.)
      if (useAlertStore.getState().queue.length > 0) close();
      return;
    }
    usePendingStatementRows.getState().setRows(rows);
    close();
    router.push(`${basePath}/import-statement` as any);
  }

  function handleOpenForm() {
    if (!lastResult?.action) return;
    const route = buildFinancePrefillRoute(basePath, lastResult.action, lastResult);
    close();
    router.push(route as any);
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
                  <Text style={{ color: '#FFFFFF', opacity: 0.8, fontSize: 11, textTransform: 'none' }} numberOfLines={2}>Jageer's assistant · type, speak or attach a statement</Text>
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
                  <Text style={{ color: '#111111', fontSize: 14, lineHeight: 20, textTransform: 'none' }}>{'Namaste! 🙏 I\'m Hanuman, your Jageer assistant. Try "add expense 500 for tea", tap the mic and just say it, or attach a statement (.xlsx).'}</Text>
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

              {lastResult?.ready && lastResult.action && (
                <View className="mx-4 mb-2 flex-row items-center justify-between rounded-xl bg-emerald-50 px-3.5 py-2.5">
                  <Text className="flex-1 text-xs font-semibold text-emerald-700" numberOfLines={1}>
                    Ready: {FINANCE_ACTION_META[lastResult.action].label}
                    {lastResult.amount != null ? ` · NPR ${lastResult.amount.toLocaleString()}` : ''}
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
                <Pressable
                  onPress={handleAttach}
                  disabled={recording || picking}
                  accessibilityLabel="Attach an Excel statement"
                  className="h-10 w-10 items-center justify-center rounded-full disabled:opacity-40"
                  style={{ backgroundColor: '#F4F6FA' }}
                >
                  <Ionicons name={picking ? 'hourglass-outline' : 'attach'} size={20} color="#111111" />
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
