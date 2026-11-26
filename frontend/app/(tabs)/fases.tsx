import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { TabHeader, useBottomPad } from "@/src/components/TabHeader";
import { ProgressBar } from "@/src/components/ui";
import { catColor } from "@/src/game";
import { F, R, S, useTheme } from "@/src/theme";

export type Book = { idx: number; name: string; testament: "AT" | "NT"; category: string; chapters: number; stages_total: number;
  stages_done: number; stars: number; unlocked: boolean; completed: boolean; sealed: boolean };
const FILTERS = [["all", "Todos"], ["AT", "Antigo Testamento"], ["NT", "Novo Testamento"]] as const;

export default function Fases() {
  const { colors } = useTheme();
  const router = useRouter();
  const { refresh, toast } = useAuth();
  const pad = useBottomPad();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");

  useFocusEffect(useCallback(() => {
    refresh();
    api<Book[]>("/books").then(setBooks).catch((e) => toast(e.message, "err"));
  }, [refresh, toast]));

  const list = (books ?? []).filter((b) => filter === "all" || b.testament === filter);
  const done = (books ?? []).filter((b) => b.completed).length;
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <TabHeader title="Trilha Bíblica" />
      <View style={{ height: 56 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm, paddingHorizontal: S.lg, alignItems: "center" }}>
          {FILTERS.map(([k, l]) => (
            <Pressable key={k} testID={`books-filter-${k}`} onPress={() => setFilter(k)}
              style={[st.chip, { backgroundColor: filter === k ? colors.brandPrimary : colors.surfaceSecondary, borderColor: filter === k ? colors.brandPrimary : colors.border }]}>
              <Text style={[st.chipText, { color: filter === k ? colors.onBrandPrimary : colors.onSurface }]}>{l}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      {!books ? <ActivityIndicator testID="books-loading" style={{ marginTop: S.xxl }} color={colors.brandPrimary} /> : (
        <FlatList data={list} keyExtractor={(b) => String(b.idx)} contentContainerStyle={{ paddingHorizontal: S.lg, paddingTop: S.xs, gap: S.md, paddingBottom: pad }}
          ListHeaderComponent={<Text testID="books-progress" style={[st.meta, { color: colors.muted }]}>{done} de 66 livros concluídos</Text>}
          renderItem={({ item: b }) => {
            const c = catColor(colors, b.category);
            return (
              <Pressable testID={`book-card-${b.idx}`} onPress={() => router.push(`/book/${b.idx}`)}
                style={[st.card, { backgroundColor: colors.surfaceSecondary, borderColor: b.sealed ? colors.gold : colors.border, opacity: b.unlocked ? 1 : 0.7 }]}>
                <View style={[st.num, { backgroundColor: b.unlocked ? c : colors.surfaceTertiary }]}>
                  {b.unlocked ? <Text style={[st.numText, { color: colors.onBrandPrimary }]}>{b.idx + 1}</Text>
                    : <Ionicons name="lock-closed" size={20} color={colors.muted} />}
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: S.sm }}>
                    <Text style={[st.name, { color: colors.onSurface }]} numberOfLines={1}>{b.name}</Text>
                    {b.sealed && <Ionicons name="ribbon" size={18} color={colors.gold} />}
                  </View>
                  <Text style={[st.meta, { color: colors.muted }]}>{b.chapters} cap. · {b.stages_done}/{b.stages_total} fases · {b.stars} estrelas</Text>
                  <ProgressBar value={b.stages_done / b.stages_total} color={b.sealed ? colors.gold : c} height={8} />
                </View>
                <Ionicons name="chevron-forward" size={20} color={colors.muted} />
              </Pressable>
            );
          }} />
      )}
    </View>
  );
}

const st = StyleSheet.create({
  chip: { height: 36, paddingHorizontal: S.lg, borderRadius: R.pill, borderWidth: 1.5, justifyContent: "center", flexShrink: 0 },
  chipText: { fontFamily: F.x, fontSize: 14 },
  card: { flexDirection: "row", alignItems: "center", gap: S.md, padding: S.md, borderRadius: R.md, borderWidth: 1.5, borderBottomWidth: 4 },
  num: { width: 48, height: 48, borderRadius: R.md, alignItems: "center", justifyContent: "center" },
  numText: { fontFamily: F.k, fontSize: 18 },
  name: { fontFamily: F.k, fontSize: 16, flexShrink: 1 },
  meta: { fontFamily: F.b, fontSize: 12 },
});
