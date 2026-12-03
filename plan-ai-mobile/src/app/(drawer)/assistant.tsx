import React, { useState, useRef, useEffect } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Animated,
  AppState,
  Alert,
  Keyboard,
} from "react-native";
import {
  Text,
  TextInput,
  useTheme,
  Avatar,
  ActivityIndicator,
  IconButton,
  Menu,
  Chip,
  Divider,
} from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAssistantChatMobile, type AssistantUIMessage } from "../../services/assistantChat";
import AssistantMessage from "../../components/AssistantMessage";
import { planAiApi } from "../../context/AuthContext";
import type { Project } from "../../services/planAiApi";
import { ScreenHeader } from "../../components/ScreenHeader";
import { SectionHint } from "../../components/SectionHint";
import * as Clipboard from "expo-clipboard";
import {
  setAudioModeAsync,
  requestRecordingPermissionsAsync,
} from "expo-audio";
import { audioCapture } from "../../services/audioCapture";
import { recordingService } from "../../services/recordingService";

export default function AssistantScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  const [inputText, setInputText] = useState("");
  const scrollViewRef = useRef<ScrollView>(null);

  const [isDictating, setIsDictating] = useState(false);

  // ── Project focus state ──────────────────────────────────────────────────
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>("");
  const [projectMenuVisible, setProjectMenuVisible] = useState(false);

  useEffect(() => {
    planAiApi.listProjects().then(setProjects).catch(() => setProjects([]));
  }, []);

  const focusedProject = projects.find((p) => p.id === selectedProjectId);

  // ── Chat over the AI SDK UI Message Stream (reasoning + tool cards) ────────
  const { messages, sendMessage, isStreaming } = useAssistantChatMobile({
    projectId: selectedProjectId || undefined,
  });
  const isTyping = isStreaming;

  // Auto-scroll to the newest message when one is ADDED. We deliberately do NOT
  // scroll on every content-size change (see the ScrollView below): expanding
  // the "Thinking" panel on a finished message grows the content, and yanking
  // the view to the bottom then is disorienting — the user wants to read it in
  // place, not be thrown past it.
  useEffect(() => {
    scrollViewRef.current?.scrollToEnd({ animated: true });
  }, [messages.length]);

  // The chat gets shorter when the keyboard opens. Keep the latest message in
  // view above the field instead of leaving it under the keyboard.
  useEffect(() => {
    const sub = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 50),
    );
    return () => sub.remove();
  }, []);

  // Plain text of a message = its text parts joined (for the copy button).
  const messageText = (m: AssistantUIMessage): string =>
    (m.parts ?? []).map((p) => (p.type === "text" ? p.text : "")).join("");

  const markdownStyles = React.useMemo(
    () => ({
      body: { color: theme.colors.onSurface, fontSize: 16, lineHeight: 24, marginVertical: 0 },
      paragraph: { marginTop: 0, marginBottom: 8 },
      list_item: { marginBottom: 4 },
      code_inline: {
        backgroundColor: theme.colors.surfaceVariant,
        color: theme.colors.primary,
        borderRadius: 4,
        paddingHorizontal: 4,
        fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
      },
      fence: {
        backgroundColor: theme.colors.surfaceVariant,
        color: theme.colors.onSurface,
        padding: 8,
        borderRadius: 8,
        fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
        marginTop: 8,
        marginBottom: 8,
      },
    }),
    [theme],
  );

  // Real-time dictation states
  const wsRef = useRef<WebSocket | null>(null);
  const [dictationInterim, setDictationInterim] = useState("");

  // Calm, native-driven pulse for the "Listening" dot (built-in Animated — no
  // reanimated dep). Reset to 1 and stopped on cleanup so a stale faded dot
  // never lingers after dictation ends.
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!isDictating) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.35, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [isDictating, pulse]);

  // Microphone audio comes through audioCapture, which the meeting recorder
  // shares. Calling LiveAudioStream here directly used to disconnect the next
  // meeting from the microphone (audit 2026-09-27).
  const unsubscribeAudioRef = useRef<(() => void) | null>(null);

  const stopDictation = (abort = false) => {
    if (!isDictating) return;
    setIsDictating(false);
    try {
      unsubscribeAudioRef.current?.();
      unsubscribeAudioRef.current = null;
      audioCapture.release("dictation");
      if (wsRef.current) {
        const ws = wsRef.current;
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "end_stream" }));
        }

        if (abort) {
          ws.close();
        } else {
          // Keep socket alive for 1s to receive final transcripts of already-sent audio
          setTimeout(() => {
            if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
              ws.close();
            }
          }, 1000);
        }
        // IMMEDIATELY nullify wsRef so the audio subscription stops sending new audio
        wsRef.current = null;
      }
      setDictationInterim("");
    } catch (err) {
      console.error("Dictation stop Error:", err);
    }
  };

  // Keep the latest stopDictation reachable from the mount-once AppState
  // listener below, without resubscribing on every render.
  const stopDictationRef = useRef(stopDictation);
  stopDictationRef.current = stopDictation;

  // Backgrounding the app suspends the mic at the OS level anyway — so proactively
  // close the stream and drop the "Listening" state, so it never sits open while
  // the app is hidden. We abort: trailing interim words are discarded (finals are
  // already in the input box).
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "background") stopDictationRef.current(true);
    });
    // A meeting that starts takes the microphone; dictation just ends.
    const unsubscribeEvents = audioCapture.onEvent((e) => {
      if (e.type === "preempted" && e.owner === "dictation") stopDictationRef.current(true);
    });
    return () => {
      sub.remove();
      unsubscribeEvents();
      // Leaving the screen must not leave the microphone on.
      stopDictationRef.current(true);
    };
  }, []);

  const handleDictate = async () => {
    if (isDictating) {
      stopDictation(false);
    } else {
      if (recordingService.isMeetingActive()) {
        Alert.alert(
          "A meeting is being recorded",
          "Dictation is off until the meeting stops, so it cannot take the microphone from the recording.",
        );
        return;
      }
      try {
        const perm = await requestRecordingPermissionsAsync();
        if (!perm.granted) return alert("Microphone permission required.");

        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
          allowsBackgroundRecording: false,
        });

        // Connect WebSocket
        const ws = await planAiApi.startAudioStream();
        wsRef.current = ws;

        ws.onmessage = (event: MessageEvent) => {
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === "transcript") {
              if (msg.isFinal) {
                setInputText(
                  (prev) => prev + (prev.length > 0 ? " " : "") + msg.text,
                );
                setDictationInterim("");
              } else {
                setDictationInterim(msg.text);
              }
            }
          } catch (e) {
            console.error("WS Message error", e);
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          setDictationInterim("");
        };

        if (!audioCapture.acquire("dictation")) {
          ws.close();
          wsRef.current = null;
          Alert.alert(
            "A meeting is being recorded",
            "Dictation is off until the meeting stops, so it cannot take the microphone from the recording.",
          );
          return;
        }
        unsubscribeAudioRef.current = audioCapture.onData((data) => {
          const socket = wsRef.current;
          if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: "input_audio", source: "mic", audio: data }));
          }
        });
        setIsDictating(true);
      } catch (e) {
        console.error("Recording start fail", e);
        alert("Failed to start dictation stream.");
      }
    }
  };

  const handleSend = () => {
    const text = inputText.trim();
    if (!text || isStreaming) return;

    if (isDictating) {
      stopDictation(true); // abort dictation, don't let trailing words leak into the next input
    }

    sendMessage({ text });
    setInputText("");
  };

  return (
    <KeyboardAvoidingView
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.background,
          paddingTop: Math.max(insets.top, 16),
        },
      ]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScreenHeader title="Assistant" showProfile={false} />

      {/* Project focus selector */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 16,
          paddingVertical: 8,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.colors.outlineVariant,
          backgroundColor: theme.colors.surface,
          gap: 8,
        }}
      >
        <Avatar.Icon
          size={24}
          icon="folder-outline"
          style={{ backgroundColor: "transparent" }}
          color={theme.colors.onSurfaceVariant}
        />
        <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
          Focus:
        </Text>
        <Menu
          visible={projectMenuVisible}
          onDismiss={() => setProjectMenuVisible(false)}
          anchor={
            <Pressable onPress={() => setProjectMenuVisible(true)}>
              <Chip
                icon={selectedProjectId ? "folder" : "folder-outline"}
                compact
                mode="outlined"
                onPress={() => setProjectMenuVisible(true)}
              >
                {focusedProject?.title || "All projects"}
              </Chip>
            </Pressable>
          }
          anchorPosition="bottom"
          contentStyle={{ maxHeight: 300 }}
        >
          <Menu.Item
            title="All projects (workspace-wide)"
            leadingIcon="folder-multiple-outline"
            onPress={() => {
              setSelectedProjectId("");
              setProjectMenuVisible(false);
            }}
          />
          <Divider />
          {projects.map((p) => (
            <Menu.Item
              key={p.id}
              title={p.title}
              leadingIcon={p.id === selectedProjectId ? "check" : "folder-outline"}
              onPress={() => {
                setSelectedProjectId(p.id);
                setProjectMenuVisible(false);
              }}
            />
          ))}
        </Menu>
        <View style={{ flex: 1 }} />
        {selectedProjectId ? (
          <Chip
            compact
            mode="flat"
            onClose={() => setSelectedProjectId("")}
            style={{ backgroundColor: theme.colors.primaryContainer }}
            textStyle={{ fontSize: 10, color: theme.colors.onPrimaryContainer }}
          >
            Scoped to {focusedProject?.title}
          </Chip>
        ) : null}
      </View>

      <ScrollView
        ref={scrollViewRef}
        style={styles.chatArea}
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        onContentSizeChange={() => {
          // Only follow growing content while the assistant is streaming — so
          // toggling a "Thinking" panel on a finished message doesn't scroll.
          if (isTyping) scrollViewRef.current?.scrollToEnd({ animated: true });
        }}
      >
        {messages.map((msg, index) => {
          const isUser = msg.role === "user";
          const isLastAssistant = !isUser && index === messages.length - 1;
          return (
            <View
              key={msg.id}
              style={[
                styles.messageRow,
                isUser ? styles.messageRowUser : styles.messageRowAssistant,
              ]}
            >
              {!isUser && (
                <Avatar.Icon
                  size={32}
                  icon="robot"
                  style={{
                    marginRight: 8,
                    backgroundColor: theme.colors.primary,
                  }}
                />
              )}
              <View
                style={[
                  styles.messageBubble,
                  {
                    backgroundColor: isUser
                      ? theme.colors.primaryContainer
                      : theme.colors.elevation.level1,
                  },
                ]}
              >
                <View style={{ paddingRight: 24 }}>
                  {isUser ? (
                    <Text style={{ color: theme.colors.onPrimaryContainer }}>
                      {messageText(msg)}
                    </Text>
                  ) : (
                    <AssistantMessage
                      message={msg}
                      streaming={isLastAssistant && isTyping}
                      markdownStyles={markdownStyles}
                    />
                  )}
                </View>
                <IconButton
                  icon="content-copy"
                  size={16}
                  iconColor={
                    isUser
                      ? theme.colors.onPrimaryContainer
                      : theme.colors.onSurfaceVariant
                  }
                  onPress={() => Clipboard.setStringAsync(messageText(msg))}
                  style={{
                    position: "absolute",
                    top: 4,
                    right: 4,
                    margin: 0,
                    padding: 0,
                    width: 24,
                    height: 24,
                    opacity: 0.6,
                  }}
                />
              </View>
            </View>
          );
        })}
        {messages.length === 0 && (
          <View style={{ alignItems: "center", paddingTop: 48, paddingHorizontal: 24 }}>
            <Avatar.Icon size={56} icon="robot" style={{ backgroundColor: theme.colors.primary }} />
            <Text variant="titleMedium" style={{ marginTop: 16, textAlign: "center" }}>
              How can I help you today?
            </Text>
            <Text
              variant="bodySmall"
              style={{ marginTop: 8, textAlign: "center", opacity: 0.7 }}
            >
              Ask about your meetings, or take actions like syncing tasks to Linear — with your
              confirmation.
            </Text>
          </View>
        )}
        {isTyping && (
          <View style={[styles.messageRow, styles.messageRowAssistant]}>
            <ActivityIndicator size="small" style={{ marginLeft: 40 }} />
          </View>
        )}
      </ScrollView>

      <SectionHint section="assistant" style={styles.hint} />

      <View
        style={[
          styles.composer,
          {
            backgroundColor: isDictating ? theme.colors.surfaceVariant : theme.colors.surface,
            borderTopColor: isDictating ? theme.colors.primary : theme.colors.outlineVariant,
            borderTopWidth: isDictating ? 2 : StyleSheet.hairlineWidth,
            paddingBottom: Math.max(insets.bottom, 16),
          },
        ]}
      >
        {/* Listening banner — a REAL in-flow child (never position:absolute,
            never negative-top), so it can never be clipped by the ScrollView
            boundary or the top border. Shown the instant dictation starts. */}
        {isDictating && (
          <View style={[styles.listeningBanner, { backgroundColor: theme.colors.primaryContainer }]}>
            <View style={styles.listeningHeader}>
              <Animated.View
                style={[
                  styles.listeningDot,
                  { backgroundColor: theme.colors.primary, opacity: pulse },
                ]}
              />
              <Text
                variant="labelMedium"
                style={[styles.listeningLabel, { color: theme.colors.primary }]}
              >
                Listening…
              </Text>
            </View>
            {dictationInterim ? (
              <Text
                variant="bodyMedium"
                numberOfLines={3}
                style={[styles.interimText, { color: theme.colors.onPrimaryContainer }]}
              >
                {dictationInterim}
              </Text>
            ) : null}
          </View>
        )}

        {/* Input row — TextInput accumulator + send/mic/stop button. Logic
            unchanged; row now bottom-anchors the button to the growing field. */}
        <View style={styles.inputRow}>
          <TextInput
            mode="outlined"
            placeholder={isDictating ? "Listening…" : "Message plan AI…"}
            value={inputText}
            onChangeText={setInputText}
            style={styles.textInput}
            contentStyle={styles.textInputContent}
            multiline
            maxLength={500}
          />
          <IconButton
            icon={
              inputText.trim().length > 0
                ? "send"
                : isDictating
                  ? "stop-circle"
                  : "microphone"
            }
            iconColor={isDictating ? theme.colors.error : undefined}
            mode="contained"
            size={24}
            onPress={inputText.trim().length > 0 ? handleSend : handleDictate}
            style={styles.sendButton}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  chatArea: { flex: 1 },
  messageRow: {
    flexDirection: "row",
    marginBottom: 16,
    alignItems: "flex-end",
  },
  messageRowUser: {
    justifyContent: "flex-end",
  },
  messageRowAssistant: {
    justifyContent: "flex-start",
  },
  messageBubble: {
    maxWidth: "80%",
    padding: 12,
    borderRadius: 16,
  },
  hint: {
    marginHorizontal: 16,
    marginBottom: 8,
  },
  composer: {
    paddingHorizontal: 18,
    paddingTop: 14,
    // backgroundColor, borderTopColor, borderTopWidth, paddingBottom are
    // applied inline (theme + active dictation state).
  },
  listeningBanner: {
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 12,
    gap: 6,
  },
  listeningHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  listeningDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  listeningLabel: {
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  interimText: {
    fontStyle: "italic",
    lineHeight: 20,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "flex-end", // bottom-anchors the button to the growing field
  },
  textInput: {
    flex: 1,
    marginRight: 14,
    backgroundColor: "transparent",
    maxHeight: 120,
  },
  textInputContent: {
    paddingRight: 12, // internal text → box edge clearance (send-button collision fix)
    paddingVertical: 6, // vertical breathing room so multiline text isn't cramped
  },
  sendButton: {
    marginBottom: 4,
  },
});
