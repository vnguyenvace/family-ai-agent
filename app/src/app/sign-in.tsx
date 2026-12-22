import { Image } from "expo-image";
import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button, ErrorText, Field } from "@/components/form";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { FormColumn, Spacing } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { PENDING_INVITE_KEY } from "@/lib/invite";
import { supabase } from "@/lib/supabase";

export default function SignInScreen() {
  const scheme = useColorScheme(); // navy logo on light backgrounds, white logo on dark
  // Someone who opened an invite link most likely needs a new account.
  const [mode, setMode] = useState<"sign-in" | "sign-up">(() =>
    localStorage.getItem(PENDING_INVITE_KEY) ? "sign-up" : "sign-in",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const creds = { email: email.trim(), password };
    if (mode === "sign-in") {
      const { error } = await supabase.auth.signInWithPassword(creds);
      if (error) setError(error.message);
    } else {
      const { data, error } = await supabase.auth.signUp(creds);
      if (error) setError(error.message);
      else if (!data.session)
        setNotice("Check your email to confirm your account, then sign in.");
    }
    setBusy(false);
  }

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={[styles.container, FormColumn]}
        >
          <View style={styles.brand}>
            <Image
              source={
                scheme === "dark"
                  ? require("@/assets/images/logo-light.png")
                  : require("@/assets/images/logo-dark.png")
              }
              style={styles.icon}
              contentFit="contain"
              accessibilityLabel="nBOT"
            />
            <ThemedText type="title" style={styles.center}>
              nBOT
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.center}>
              {mode === "sign-in"
                ? "Sign in to your family."
                : localStorage.getItem(PENDING_INVITE_KEY)
                  ? "You've been invited! Create your account, and your invite code will be filled in."
                  : "Create your account."}
            </ThemedText>
          </View>

          <Field
            placeholder="Email"
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
            value={email}
            onChangeText={setEmail}
          />
          <Field
            placeholder="Password"
            secureTextEntry
            textContentType={mode === "sign-in" ? "password" : "newPassword"}
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={submit}
          />
          <ErrorText message={error} />
          {notice && (
            <ThemedText themeColor="textSecondary">{notice}</ThemedText>
          )}

          <Button
            title={mode === "sign-in" ? "Sign in" : "Create account"}
            onPress={submit}
            busy={busy}
          />
          <Button
            variant="secondary"
            title={
              mode === "sign-in"
                ? "New here? Create an account"
                : "Have an account? Sign in"
            }
            onPress={() => setMode(mode === "sign-in" ? "sign-up" : "sign-in")}
          />
          <Button
            variant="secondary"
            title="I'm a kid – sign in with my family"
            onPress={() => router.push("/kid-sign-in")}
          />
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: Spacing.four,
    gap: Spacing.three,
  },
  brand: {
    alignItems: "center",
    gap: Spacing.two,
    marginBottom: Spacing.three,
  },
  icon: { width: 120, height: 120 },
  center: { textAlign: "center" },
});
