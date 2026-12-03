import React, { useEffect, useMemo, useState } from "react";
import { Keyboard, Platform, View } from "react-native";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

/**
 * Makes Android shrink the app above the keyboard again.
 *
 * The app runs edge-to-edge (android/gradle.properties, and Android 15 forces
 * it anyway). In that mode windowSoftInputMode="adjustResize" no longer
 * resizes the window, so every screen built for a resizing window ended up
 * with its text field under the keyboard: Assistant, the comment box, the
 * dialogs (test report of 2 December 2026).
 *
 * This pads the whole app by the keyboard height, which is what adjustResize
 * used to do, so screens and Paper dialogs keep working without their own
 * code. While the keyboard is open the bottom safe area is 0, because the
 * keyboard covers the navigation bar. Screens that already pad themselves
 * with a KeyboardAvoidingView see no overlap and add nothing.
 *
 * iOS is left alone: its screens use KeyboardAvoidingView, which animates.
 */
export function KeyboardResize({
  children,
  backgroundColor,
}: {
  children: React.ReactNode;
  /** Shows for a moment behind the keyboard while it slides in. */
  backgroundColor?: string;
}) {
  const insets = useSafeAreaInsets();
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    // React Native reports the keyboard height without the navigation bar.
    const show = Keyboard.addListener("keyboardDidShow", (e) =>
      setKeyboardHeight(Math.max(0, e.endCoordinates.height)),
    );
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const open = Platform.OS === "android" && keyboardHeight > 0;
  const childInsets = useMemo(
    () => (open ? { ...insets, bottom: 0 } : insets),
    [open, insets],
  );

  if (Platform.OS !== "android") return <>{children}</>;

  return (
    <SafeAreaInsetsContext.Provider value={childInsets}>
      <View
        style={{
          flex: 1,
          backgroundColor,
          paddingBottom: open ? keyboardHeight + insets.bottom : 0,
        }}
      >
        {children}
      </View>
    </SafeAreaInsetsContext.Provider>
  );
}
