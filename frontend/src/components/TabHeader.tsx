import React from "react";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/src/auth";
import { Pill } from "@/src/components/ui";
import { usesNativeTabs } from "@/src/navigation";
import { F, S, useTheme } from "@/src/theme";

export function TabHeader({ title }: { title: string }) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const inf = user?.unlimited || user?.vip;
  return (
    <View style={[st.head, { paddingTop: insets.top + S.sm, backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
      <Text testID="screen-title" style={[st.title, { color: colors.onSurface }]} numberOfLines={1}>{title}</Text>
      {user && (
        <View style={st.pills}>
          <Pill testID="header-streak" icon="flame" value={user.streak} color={colors.category_historia} />
          <Pill testID="header-hearts" icon="heart" value={inf ? "∞" : user.hearts} color={colors.error} />
          <Pressable testID="header-store-button" onPress={() => router.push("/store")}>
            <Pill testID="header-coins" icon="logo-bitcoin" value={user.unlimited ? "∞" : user.coins} color={colors.gold} />
          </Pressable>
        </View>
      )}
    </View>
  );
}

export function useBottomPad() {
  const insets = useSafeAreaInsets();
  return (usesNativeTabs ? insets.bottom : 0) + S.xl;
}

const st = StyleSheet.create({
  head: { paddingHorizontal: S.lg, paddingBottom: S.md, flexDirection: "row", alignItems: "center", gap: S.sm, borderBottomWidth: 1 },
  title: { fontFamily: F.k, fontSize: 24, flex: 1 },
  pills: { flexDirection: "row", gap: 6 },
});
