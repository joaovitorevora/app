import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { ShareCardModal, type ShareData } from "@/src/components/ShareCard";
import { Btn, Loading } from "@/src/components/ui";
import { catColor, catOf } from "@/src/game";
import { F, R, S, useTheme } from "@/src/theme";

type Detail = { idx: number; name: string; testament: string; category: string; chapters: number; stages_total: number; stages_done: number;
  unlocked: boolean; completed: boolean; sealed: boolean; summary: string; unlock_cost: number;
  stages: { stage: number; title: string; stars: number; unlocked: boolean }[] };
const OFFSETS = [0, 60, 90, 60, 0, -60, -90, -60];

export default function BookScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, setUser, toast } = useAuth();
  const [d, setD] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<ShareData | null>(null);

  const load = useCallback(() => { api<Detail>(`/books/${id}`).then(setD).catch((e) => toast(e.message, "err")); }, [id, toast]);
  useFocusEffect(load);
  if (!d) return <Loading testID="book-loading" />;
  const c = catColor(colors, d.category);

  const unlock = async () => {
    setBusy(true);
    try { setUser(await api(`/books/${d.idx}/unlock`, { method: "POST" })); toast(`${d.name} desbloqueado!`); load(); }
    catch (e: any) { toast(e.message, "err"); } finally { setBusy(false); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[st.hero, { backgroundColor: c, paddingTop: insets.top + S.sm }]}>
        <Pressable testID="book-back-button" onPress={() => router.back()} hitSlop={12} style={[st.close, { backgroundColor: colors.surfaceSecondary }]}>
          <Ionicons name="arrow-back" size={22} color={colors.onSurface} />
        </Pressable>
        <Text testID="book-title" style={[st.title, { color: colors.onBrandPrimary }]}>{d.name}</Text>
        <Text style={[st.meta, { color: colors.onBrandPrimary }]}>
          {d.testament === "AT" ? "Antigo Testamento" : "Novo Testamento"} · {catOf(d.category).name} · {d.chapters} capítulos
        </Text>
        <Text testID="book-progress" style={[st.meta, { color: colors.onBrandPrimary }]}>{d.stages_done}/{d.stages_total} fases concluídas</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: insets.bottom + S.xl, alignItems: "center" }}>
        {!d.unlocked && (
          <View testID="book-locked-card" style={[st.card, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
            <Ionicons name="lock-closed" size={28} color={colors.muted} />
            <Text style={[st.body, { color: colors.onSurface, textAlign: "center" }]}>Conclua o livro anterior para liberar, ou desbloqueie agora.</Text>
            <Btn testID="unlock-book-button" variant="gold" icon="logo-bitcoin" loading={busy} title={`Desbloquear por ${d.unlock_cost} moedas`} onPress={unlock} />
            <Text style={[st.meta, { color: colors.muted }]}>Seu saldo: {user?.coins} moedas</Text>
          </View>
        )}
        {d.sealed ? (
          <View testID="book-summary" style={[st.card, { backgroundColor: colors.surfaceSecondary, borderColor: colors.gold }]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: S.sm }}>
              <Ionicons name="ribbon" size={24} color={colors.gold} />
              <Text style={[st.sub, { color: colors.onSurface }]}>Selo do Livro conquistado</Text>
            </View>
            <Text style={[st.body, { color: colors.onSurface }]}>{d.summary}</Text>
            <Btn testID="share-seal-button" small variant="gold" icon="share-social" title="Compartilhar Conquista"
              onPress={() => setShare({ title: `Concluí ${d.name}!`, subtitle: "Selo do Livro conquistado", icon: "ribbon" })} />
          </View>
        ) : (
          <View style={[st.card, { backgroundColor: colors.surfaceTertiary, borderColor: colors.border }]}>
            <Text style={[st.meta, { color: colors.onSurfaceTertiary, textAlign: "center" }]}>Complete todas as fases para ganhar o Selo do Livro e o resumo de {d.name}.</Text>
          </View>
        )}
        {d.stages.map((s, i) => {
          const current = s.unlocked && s.stars === 0;
          return (
            <Animated.View key={s.stage} entering={ZoomIn.delay(i * 40)} style={{ transform: [{ translateX: OFFSETS[i % OFFSETS.length] }], alignItems: "center", marginVertical: S.xs }}>
              <Pressable testID={`stage-node-${s.stage}`}
                onPress={() => s.unlocked ? router.push(`/play?mode=stage&book=${d.idx}&stage=${s.stage}`) : toast("Complete a fase anterior para desbloquear.", "err")}
                style={[st.node, { backgroundColor: s.unlocked ? c : colors.surfaceTertiary, borderColor: current ? colors.gold : "transparent" }]}>
                <Ionicons name={s.unlocked ? (s.stars ? "checkmark" : "play") : "lock-closed"} size={28} color={s.unlocked ? colors.onBrandPrimary : colors.muted} />
              </Pressable>
              <View style={{ flexDirection: "row", gap: 2, marginTop: 4 }}>
                {[1, 2, 3].map((n) => <Ionicons key={n} name="star" size={14} color={n <= s.stars ? colors.gold : colors.border} />)}
              </View>
              <Text style={[st.label, { color: s.unlocked ? colors.onSurface : colors.muted }]}>Fase {s.stage + 1} · {s.title}</Text>
            </Animated.View>
          );
        })}
      </ScrollView>
      <ShareCardModal data={share} onClose={() => setShare(null)} />
    </View>
  );
}

const st = StyleSheet.create({
  hero: { paddingHorizontal: S.lg, paddingBottom: S.lg, gap: 4 },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", marginBottom: S.sm },
  title: { fontFamily: F.k, fontSize: 28 },
  meta: { fontFamily: F.b, fontSize: 13 },
  sub: { fontFamily: F.k, fontSize: 16 },
  body: { fontFamily: F.b, fontSize: 15, lineHeight: 21 },
  card: { alignSelf: "stretch", padding: S.lg, borderRadius: R.lg, borderWidth: 1.5, gap: S.md, alignItems: "center" },
  node: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", borderWidth: 4, borderBottomWidth: 8 },
  label: { fontFamily: F.x, fontSize: 13, marginTop: 2, textAlign: "center" },
});
