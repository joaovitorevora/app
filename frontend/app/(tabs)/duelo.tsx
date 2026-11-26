import Ionicons from "@react-native-vector-icons/ionicons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { useAuth } from "@/src/auth";
import { TabHeader, useBottomPad } from "@/src/components/TabHeader";
import { Btn, Input } from "@/src/components/ui";
import { F, R, S, useTheme } from "@/src/theme";

export default function Duelo() {
  const { colors } = useTheme();
  const router = useRouter();
  const { user, toast } = useAuth();
  const params = useLocalSearchParams<{ code?: string }>();
  const pad = useBottomPad();
  const [code, setCode] = useState(params.code ?? "");
  if (!user) return null;
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <TabHeader title="Duelo 1v1" />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: pad }}>
        <View style={[st.hero, { backgroundColor: colors.brand }]}>
          <Ionicons name="flash" size={44} color={colors.gold} />
          <Text style={[st.heroTitle, { color: colors.onBrand }]}>Duelo Bíblico ao Vivo</Text>
          <Text style={[st.heroSub, { color: colors.brandTertiary }]}>7 perguntas · 15s cada · pontos por velocidade. Duelos não gastam vidas!</Text>
          <View style={st.record}>
            {[["Vitórias", user.duel_wins, colors.success], ["Derrotas", user.duel_losses, colors.error], ["Sequência", user.duel_win_streak, colors.gold]].map(([l, v, c]) => (
              <View key={l as string} style={st.recItem}>
                <Text testID={`duel-record-${l}`} style={[st.recNum, { color: c as string }]}>{v as number}</Text>
                <Text style={[st.recLabel, { color: colors.onBrand }]}>{l as string}</Text>
              </View>
            ))}
          </View>
        </View>
        <Btn testID="quick-match-button" variant="gold" icon="flash" title="Partida Rápida" onPress={() => router.push("/duel-match?mode=quick")} />
        <View style={[st.card, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
          <Text style={[st.cardTitle, { color: colors.onSurface }]}>Desafiar Amigo</Text>
          <Text style={[st.cardSub, { color: colors.muted }]}>Crie uma sala privada e compartilhe o código com seu amigo, grupo de jovens ou cônjuge.</Text>
          <Btn testID="create-room-button" icon="people" title="Criar Sala" onPress={() => router.push("/duel-match?mode=create")} />
          <Input testID="room-code-input" icon="key" placeholder="Código da sala (6 letras)" autoCapitalize="characters" maxLength={6} value={code} onChangeText={setCode} />
          <Btn testID="join-room-button" variant="ghost" icon="log-in" title="Entrar na Sala" onPress={() => {
            if (code.trim().length !== 6) return toast("O código tem 6 caracteres.", "err");
            router.push(`/duel-match?mode=join&code=${code.trim().toUpperCase()}`);
          }} />
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  hero: { padding: S.xl, borderRadius: R.lg, alignItems: "center", gap: S.sm },
  heroTitle: { fontFamily: F.k, fontSize: 22 },
  heroSub: { fontFamily: F.b, fontSize: 14, textAlign: "center" },
  record: { flexDirection: "row", width: "100%", marginTop: S.sm },
  recItem: { flex: 1, alignItems: "center" },
  recNum: { fontFamily: F.k, fontSize: 26 },
  recLabel: { fontFamily: F.b, fontSize: 12 },
  card: { padding: S.lg, borderRadius: R.lg, borderWidth: 1.5, gap: S.md },
  cardTitle: { fontFamily: F.k, fontSize: 18 },
  cardSub: { fontFamily: F.b, fontSize: 14 },
});
