import Ionicons from "@react-native-vector-icons/ionicons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Btn, Input } from "@/src/components/ui";
import { F, R, S, useTheme } from "@/src/theme";

type Mode = "login" | "register" | "forgot";

export function AuthScreen({ mode }: { mode: Mode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { signIn, toast } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key); setErr("");
    try { await fn(); } catch (e: any) { setErr(e.message); } finally { setBusy(null); }
  }
  const enter = async (path: string, body?: any) => {
    const r = await api(path, { method: "POST", body });
    await signIn(r.token, r.user);
    router.replace("/(tabs)");
  };

  const title = { login: "Bem-vindo de volta!", register: "Crie sua conta", forgot: "Recuperar senha" }[mode];
  return (
    <View style={{ flex: 1, backgroundColor: colors.brand }}>
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + S.xl, paddingBottom: insets.bottom + S.xl }}>
        <View style={st.hero}>
          <View style={[st.logo, { backgroundColor: colors.gold }]}>
            <Ionicons name="book" size={40} color={colors.onBrandSecondary} />
          </View>
          <Text testID="app-title" style={[st.brand, { color: colors.onBrand }]}>Jornada Bíblica</Text>
          <Text style={[st.tag, { color: colors.brandTertiary }]}>Aprenda a Bíblia jogando</Text>
        </View>
        <View style={[st.card, { backgroundColor: colors.surfaceSecondary }]}>
          <Text style={[st.title, { color: colors.onSurface }]}>{title}</Text>
          {mode === "register" && <Input testID="register-username-input" icon="person" placeholder="Nome de usuário" value={username} onChangeText={setUsername} />}
          <Input testID={`${mode}-email-input`} icon="mail" placeholder="E-mail" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
          {mode !== "forgot" && <Input testID={`${mode}-password-input`} icon="lock-closed" placeholder="Senha (mín. 6 caracteres)" secureTextEntry value={password} onChangeText={setPassword} />}
          {mode === "forgot" && sent && (
            <>
              <Input testID="forgot-code-input" icon="key" placeholder="Código de 6 dígitos" keyboardType="number-pad" value={code} onChangeText={setCode} />
              <Input testID="forgot-new-password-input" icon="lock-closed" placeholder="Nova senha" secureTextEntry value={password} onChangeText={setPassword} />
            </>
          )}
          {err ? <Text testID="auth-error" style={[st.err, { color: colors.error }]}>{err}</Text> : null}
          {mode === "login" && (
            <>
              <Btn testID="login-submit-button" title="Entrar" loading={busy === "l"} onPress={() => run("l", () => enter("/auth/login", { email, password }))} />
              <Pressable testID="forgot-password-link" onPress={() => router.push("/(auth)/forgot")}><Text style={[st.link, { color: colors.brandPrimary }]}>Esqueci minha senha</Text></Pressable>
            </>
          )}
          {mode === "register" && <Btn testID="register-submit-button" title="Cadastrar" loading={busy === "r"} onPress={() => run("r", () => enter("/auth/register", { email, password, username }))} />}
          {mode === "forgot" && !sent && (
            <Btn testID="forgot-send-button" title="Enviar código" loading={busy === "f"} onPress={() => run("f", async () => {
              const r = await api("/auth/forgot-password", { body: { email } });
              setSent(true);
              toast(r.dev_code ? `Código (modo teste): ${r.dev_code}` : r.message);
            })} />
          )}
          {mode === "forgot" && sent && (
            <Btn testID="forgot-reset-button" title="Redefinir senha" loading={busy === "x"} onPress={() => run("x", async () => {
              await api("/auth/reset-password", { body: { email, code, password } });
              toast("Senha alterada! Faça login.");
              router.replace("/(auth)/login");
            })} />
          )}
          <View style={[st.divider, { backgroundColor: colors.border }]} />
          <Btn testID="guest-login-button" variant="gold" icon="game-controller" title="Jogar como Convidado" loading={busy === "g"} onPress={() => run("g", () => enter("/auth/guest"))} />
          {mode === "login" ? (
            <Pressable testID="go-register-link" onPress={() => router.push("/(auth)/register")}><Text style={[st.link, { color: colors.brandPrimary }]}>Não tem conta? Cadastre-se</Text></Pressable>
          ) : (
            <Pressable testID="go-login-link" onPress={() => router.replace("/(auth)/login")}><Text style={[st.link, { color: colors.brandPrimary }]}>Já tenho conta. Entrar</Text></Pressable>
          )}
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  hero: { alignItems: "center", gap: S.sm, paddingVertical: S.xl },
  logo: { width: 84, height: 84, borderRadius: 28, alignItems: "center", justifyContent: "center", transform: [{ rotate: "-6deg" }] },
  brand: { fontFamily: F.k, fontSize: 32 },
  tag: { fontFamily: F.b, fontSize: 15 },
  card: { marginHorizontal: S.lg, borderRadius: R.lg, padding: S.xl, gap: S.md },
  title: { fontFamily: F.k, fontSize: 22, marginBottom: S.xs },
  err: { fontFamily: F.b, fontSize: 14 },
  link: { fontFamily: F.x, fontSize: 15, textAlign: "center", paddingVertical: S.sm },
  divider: { height: 1, marginVertical: S.xs },
});
