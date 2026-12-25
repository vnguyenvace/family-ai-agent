import * as AppleAuthentication from "expo-apple-authentication";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button, ErrorText, Field } from "@/components/form";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { FormColumn, Spacing } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTheme } from "@/hooks/use-theme";
import { PENDING_INVITE_KEY } from "@/lib/invite";
import { appleSignInAvailable, signInWithApple, signInWithGoogle } from "@/lib/social-sign-in";
import { supabase } from "@/lib/supabase";

export default function SignInScreen() {
  const scheme = useColorScheme(); // navy logo on light backgrounds, white logo on dark
  const theme = useTheme();
  // Smaller logo on short screens (iPhone SE), so everything fits without scrolling.
  const compact = useWindowDimensions().height < 740;
  // Someone who opened an invite link most likely needs a new account.
  const [mode, setMode] = useState<"sign-in" | "sign-up">(() =>
    localStorage.getItem(PENDING_INVITE_KEY) ? "sign-up" : "sign-in",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [apple, setApple] = useState(false);

  useEffect(() => {
    appleSignInAvailable().then(setApple, () => setApple(false));
  }, []);

  /** Apple or Google: one tap, no password, and no email to confirm. */
  async function social(signIn: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    setError(await signIn());
    setBusy(false);
  }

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
          style={styles.flex}
        >
          {/* Centred when it fits; scrolls on small phones or with the keyboard up. */}
          <ScrollView
            contentContainerStyle={[styles.container, FormColumn]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
          <View style={styles.brand}>
            <Image
              source={
                scheme === "dark"
                  ? require("@/assets/images/logo-light.png")
                  : require("@/assets/images/logo-dark.png")
              }
              style={compact ? styles.iconSmall : styles.icon}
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

          {apple && (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={
                mode === "sign-up"
                  ? AppleAuthentication.AppleAuthenticationButtonType.SIGN_UP
                  : AppleAuthentication.AppleAuthenticationButtonType.CONTINUE
              }
              buttonStyle={
                scheme === "dark"
                  ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                  : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
              }
              cornerRadius={Spacing.three}
              style={styles.apple}
              onPress={() => !busy && social(signInWithApple)}
            />
          )}
          <Button
            variant="secondary"
            title="Continue with Google"
            onPress={() => social(signInWithGoogle)}
            busy={busy}
          />
          <View style={styles.divider}>
            <View style={[styles.line, { backgroundColor: theme.backgroundSelected }]} />
            <ThemedText type="small" themeColor="textSecondary">
              or with email
            </ThemedText>
            <View style={[styles.line, { backgroundColor: theme.backgroundSelected }]} />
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
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: {
    flexGrow: 1,
    paddingVertical: Spacing.three,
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
  iconSmall: { width: 64, height: 64 },
  apple: { height: 52 },
  divider: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  line: { flex: 1, height: StyleSheet.hairlineWidth },
  center: { textAlign: "center" },
});
