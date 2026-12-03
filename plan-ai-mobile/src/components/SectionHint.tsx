import React, { useCallback, useEffect, useState } from "react";
import { Keyboard, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Button, IconButton, Surface, Text, useTheme } from "react-native-paper";
import { useFocusEffect } from "expo-router";
import { File, Paths } from "expo-file-system";

/**
 * A short note on what a section is for, shown the first time the user opens
 * it (test report of 2 December 2026). "Got it" hides it for good on this
 * phone. The close button hides it until the next visit. It never closes on a
 * timer, and it is a card, not a dialog, so the screen stays usable. It steps
 * aside while the keyboard is open: on a small phone the card and a long
 * message do not both fit above the keyboard.
 */

export type HintSection = "workspace" | "projects" | "assistant";

const HINTS: Record<HintSection, { title: string; text: string }> = {
  workspace: {
    title: "Workspace",
    text: "Create, save and keep track of your notes.",
  },
  projects: {
    title: "Projects",
    text: "Group your recorded meetings by topic, client or project.",
  },
  assistant: {
    title: "Assistant",
    text: "Ask about your meetings and check agreements and open tasks.",
  },
};

const hintsFile = () => new File(Paths.document, "section_hints.json");

function readSeen(): HintSection[] {
  try {
    const f = hintsFile();
    if (!f.exists) return [];
    const parsed: unknown = JSON.parse(f.textSync());
    return Array.isArray(parsed) ? (parsed as HintSection[]) : [];
  } catch {
    return [];
  }
}

function markSeen(section: HintSection): void {
  try {
    const seen = readSeen();
    if (!seen.includes(section)) hintsFile().write(JSON.stringify([...seen, section]));
  } catch {
    // a hint, never worth an error
  }
}

export function SectionHint({
  section,
  style,
}: {
  section: HintSection;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const [seen, setSeen] = useState(() => readSeen().includes(section));
  const [closed, setClosed] = useState(false);
  const [typing, setTyping] = useState(() => Keyboard.isVisible());

  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => setTyping(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setTyping(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // Closed with the cross: back on the next visit to the section.
  useFocusEffect(
    useCallback(() => {
      setClosed(false);
    }, []),
  );

  if (seen || closed || typing) return null;
  const hint = HINTS[section];

  const gotIt = () => {
    markSeen(section);
    setSeen(true);
  };

  return (
    <Surface
      elevation={3}
      style={[styles.card, { backgroundColor: theme.colors.surfaceVariant }, style]}
      accessibilityRole="summary"
    >
      <View style={styles.header}>
        <Text variant="titleSmall" style={[styles.title, { color: theme.colors.onSurface }]}>
          {hint.title}
        </Text>
        <IconButton
          icon="close"
          size={18}
          accessibilityLabel="Close"
          onPress={() => setClosed(true)}
          style={styles.close}
        />
      </View>
      <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
        {hint.text}
      </Text>
      <Button mode="text" compact onPress={gotIt} style={styles.gotIt}>
        Got it
      </Button>
    </Surface>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    paddingLeft: 16,
    paddingRight: 4,
    paddingTop: 4,
    paddingBottom: 4,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
  },
  title: {
    flex: 1,
    fontWeight: "700",
  },
  close: {
    margin: 0,
  },
  gotIt: {
    alignSelf: "flex-end",
  },
});
