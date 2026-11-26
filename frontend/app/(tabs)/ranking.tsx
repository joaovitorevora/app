import { useFocusEffect } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { TabHeader, useBottomPad } from "@/src/components/TabHeader";
import { Avatar } from "@/src/components/ui";
import { F, R, S, useTheme } from "@/src/theme";

type Row = { id: string; username: string; avatar: string; level: number; value: number; position: number };
const TYPES = [["weekly", "Semanal (XP)"], ["global", "Global (XP)"], ["duels", "Vitórias 1v1"]] as const;

export default function Ranking() {
  const { colors } = useTheme();
  const { user } = useAuth();
  const pad = useBottomPad();
  const [type, setType] = useState<(typeof TYPES)[number][0]>("weekly");
  const [rows, setRows] = useState<Row[] | null>(null);

  useFocusEffect(useCallback(() => {
    setRows(null);
    api(`/leaderboard?type=${type}`).then((r) => setRows(r.rows)).catch(() => setRows([]));
  }, [type]));

  const medal = (p: number) => (p === 1 ? colors.gold : p === 2 ? colors.borderStrong : p === 3 ? colors.category_historia : colors.surfaceTertiary);
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <TabHeader title="Ranking" />
      <View style={{ height: 56 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm, paddingHorizontal: S.lg, alignItems: "center" }}>
          {TYPES.map(([k, l]) => (
            <Pressable key={k} testID={`ranking-tab-${k}`} onPress={() => setType(k)}
              style={[st.chip, { backgroundColor: type === k ? colors.brandPrimary : colors.surfaceSecondary, borderColor: type === k ? colors.brandPrimary : colors.border }]}>
              <Text style={[st.chipText, { color: type === k ? colors.onBrandPrimary : colors.onSurface }]}>{l}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      {!rows ? <ActivityIndicator testID="ranking-loading" style={{ marginTop: S.xxl }} color={colors.brandPrimary} /> : (
        <FlatList data={rows} keyExtractor={(r) => r.id} contentContainerStyle={{ padding: S.lg, gap: S.sm, paddingBottom: pad }}
          ListEmptyComponent={<Text style={[st.name, { color: colors.muted, textAlign: "center" }]}>Ninguém pontuou ainda nesta semana.</Text>}
          renderItem={({ item }) => {
            const me = item.id === user?.id;
            return (
              <View testID={`ranking-row-${item.position}`} style={[st.row, { backgroundColor: me ? colors.surfaceTertiary : colors.surfaceSecondary, borderColor: me ? colors.brandPrimary : colors.border }]}>
                <View style={[st.pos, { backgroundColor: medal(item.position) }]}>
                  <Text style={[st.posText, { color: item.position <= 3 ? colors.onBrandPrimary : colors.onSurfaceTertiary }]}>{item.position}</Text>
                </View>
                <Avatar id={item.avatar} size={40} ring={me ? colors.brandPrimary : colors.border} />
                <View style={{ flex: 1 }}>
                  <Text style={[st.name, { color: colors.onSurface }]} numberOfLines={1}>{item.username}{me ? " (você)" : ""}</Text>
                  <Text style={[st.lvl, { color: colors.muted }]}>Nível {item.level}</Text>
                </View>
                <Text style={[st.val, { color: colors.brandPrimary }]}>{item.value}{type === "duels" ? " V" : " XP"}</Text>
              </View>
            );
          }} />
      )}
    </View>
  );
}

const st = StyleSheet.create({
  chip: { height: 36, paddingHorizontal: S.lg, borderRadius: R.pill, borderWidth: 1.5, justifyContent: "center", flexShrink: 0 },
  chipText: { fontFamily: F.x, fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: S.md, padding: S.md, borderRadius: R.md, borderWidth: 1.5 },
  pos: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  posText: { fontFamily: F.k, fontSize: 14 },
  name: { fontFamily: F.x, fontSize: 15 },
  lvl: { fontFamily: F.b, fontSize: 12 },
  val: { fontFamily: F.k, fontSize: 15 },
});
