import Ionicons from "@react-native-vector-icons/ionicons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Btn, Input } from "@/src/components/ui";
import { F, R, S, useTheme } from "@/src/theme";

function SettingsRow({ icon, label, value, onChange, testID }: {
  icon: string; label: string; value: boolean; onChange: (v: boolean) => void; testID: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={[st.row, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
      <Ionicons name={icon as any} size={22} color={colors.brandPrimary} />
      <Text style={[st.label, { color: colors.onSurface }]}>{label}</Text>
      <Switch testID={testID} value={value} onValueChange={onChange} trackColor={{ true: colors.brandPrimary, false: colors.borderStrong }} thumbColor={colors.surfaceSecondary} />
    </View>
  );
}

export default function Settings() {
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, prefs, setPref, signIn, signOut, toast } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const link = async () => {
    setBusy(true);
    try { const r = await api("/auth/link", { body: { email, password } }); await signIn(r.token, r.user); toast("Conta vinculada! Seu progresso está salvo."); }
    catch (e: any) { toast(e.message, "err"); } finally { setBusy(false); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[st.head, { paddingTop: insets.top + S.sm }]}>
        <Pressable testID="settings-back-button" onPress={() => router.back()} hitSlop={12} style={[st.close, { backgroundColor: colors.surfaceTertiary }]}>
          <Ionicons name="arrow-back" size={22} color={colors.onSurfaceTertiary} />
        </Pressable>
        <Text style={[st.title, { color: colors.onSurface }]}>Configurações</Text>
      </View>
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: insets.bottom + S.xl }}>
        <SettingsRow testID="dark-mode-switch" icon="moon" label="Modo escuro" value={prefs.dark ?? scheme === "dark"} onChange={(v) => setPref("dark", v)} />
        <SettingsRow testID="haptics-switch" icon="phone-portrait" label="Vibração (haptics)" value={prefs.haptics} onChange={(v) => setPref("haptics", v)} />
        {user?.guest && (
          <View testID="link-account-card" style={[st.card, { backgroundColor: colors.surfaceSecondary, borderColor: colors.gold }]}>
            <Text style={[st.label, { color: colors.onSurface }]}>Vincular conta</Text>
            <Text style={[st.sub, { color: colors.muted }]}>Crie um login para não perder seu progresso de convidado.</Text>
            <Input testID="link-email-input" icon="mail" placeholder="E-mail" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
            <Input testID="link-password-input" icon="lock-closed" placeholder="Senha (mín. 6)" secureTextEntry value={password} onChangeText={setPassword} />
            <Btn testID="link-account-button" variant="gold" title="Vincular" loading={busy} onPress={link} />
          </View>
        )}
        {!user?.guest && <Text testID="account-email" style={[st.sub, { color: colors.muted, textAlign: "center" }]}>Conectado como {user?.email}</Text>}
        <Btn testID="logout-button" variant="danger" icon="log-out" title="Sair" onPress={async () => { await signOut(); router.replace("/(auth)/login"); }} />
      </KeyboardAwareScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.lg },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: F.k, fontSize: 22 },
  row: { flexDirection: "row", alignItems: "center", gap: S.md, padding: S.lg, borderRadius: R.md, borderWidth: 1.5, minHeight: 60 },
  label: { fontFamily: F.k, fontSize: 16, flex: 1 },
  sub: { fontFamily: F.b, fontSize: 14 },
  card: { padding: S.lg, borderRadius: R.lg, borderWidth: 2, gap: S.md },
});
