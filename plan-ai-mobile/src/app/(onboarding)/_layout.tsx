import { Stack } from "expo-router";

// The voice setup screen draws its own title and back button.
export default function OnboardingLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
