import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { TabHeader, useBottomPad } from "@/src/components/TabHeader";
import { Avatar, Btn, Input, ProgressBar } from "@/src/components/ui";
import { AVATARS, CATEGORIES, catColor, catOf, PREMIUM_AVATARS } from "@/src/game";
import { F, R, S, useTheme } from "@/src/theme";

export default function Perfil() {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, refresh, setUser, toast } = useAuth();
  const pad = useBottomPad();
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState("");
  const [av, setAv] = useState("");
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
  if (!user) return null;

  const stats = [
    ["XP Total", user.xp, "sparkles", colors.gold], ["Nível", user.level, "trending-up", colors.brandPrimary],
    ["Ofensiva", `${user.streak} dias`, "flame", colors.category_historia], ["Precisão", `${user.accuracy}%`, "locate", colors.success],
    ["1v1", `${user.duel_wins}V / ${user.duel_losses}D`, "flash", colors.category_profetas], ["Versículos", user.verses_unlocked, "book", colors.category_poeticos],
  ] as const;

  const save = async () => {
    try { setUser(await api("/me", { method: "PUT", body: { username: name, avatar: av } })); setEdit(false); toast("Perfil atualizado!"); }
    catch (e: any) { toast(e.message, "err"); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <TabHeader title="Perfil" />
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: pad }}>
        <View style={[st.hero, { backgroundColor: colors.brand }]}>
          <Avatar id={user.avatar} size={84} vip={user.vip} />
          <Text testID="profile-username" style={[st.name, { color: colors.onBrand }]}>{user.username}</Text>
          <Text testID="profile-rank" style={[st.rank, { color: colors.gold }]}>{user.rank} · Nível {user.level}</Text>
          <View style={{ width: "100%" }}><ProgressBar value={user.level_progress} color={colors.gold} /></View>
          {user.guest && <Text style={[st.small, { color: colors.brandTertiary }]}>Conta de convidado · vincule nas configurações</Text>}
          <View style={{ flexDirection: "row", gap: S.sm }}>
            <Btn testID="edit-profile-button" small variant="gold" icon="create" title="Editar" onPress={() => { setName(user.username); setAv(user.avatar); setEdit(true); }} />
            <Btn testID="settings-button" small variant="ghost" icon="settings" title="Ajustes" onPress={() => router.push("/settings")} />
          </View>
          <View style={{ flexDirection: "row", gap: S.sm }}>
            <Btn testID="profile-store-button" small variant="ghost" icon="diamond" title={user.vip ? "VIP ativo" : "Loja"} onPress={() => router.push("/store")} />
            <Btn testID="profile-review-button" small variant="ghost" icon="bookmarks" title={`Revisão (${user.missed_count})`}
              onPress={() => user.missed_count ? router.push("/play?mode=review") : toast("Seu caderno de revisão está vazio.")} />
          </View>
          {user.role === "admin" && <Btn testID="admin-panel-button" small variant="danger" icon="shield-checkmark" title="Painel Admin" onPress={() => router.push("/admin")} />}
        </View>
        <View style={st.grid}>
          {stats.map(([l, v, ic, c]) => (
            <View key={l} testID={`stat-${l}`} style={[st.stat, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
              <Ionicons name={ic as any} size={22} color={c} />
              <Text style={[st.statVal, { color: colors.onSurface }]}>{v}</Text>
              <Text style={[st.small, { color: colors.muted }]}>{l}</Text>
            </View>
          ))}
        </View>
        <View testID="strongest-category" style={[st.box, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
          <Text style={[st.small, { color: colors.muted }]}>Categoria mais forte</Text>
          <Text style={[st.boxTitle, { color: user.strongest_category ? catColor(colors, user.strongest_category) : colors.muted }]}>
            {user.strongest_category ? catOf(user.strongest_category).name : "Jogue para descobrir!"}
          </Text>
        </View>
        <Text style={[st.section, { color: colors.onSurface }]}>Selos dos Livros ({user.book_seals.length}/66)</Text>
        <View testID="book-seals" style={st.grid}>
          {user.book_seals.length ? user.book_seals.map((b) => (
            <View key={b} style={[st.seal, { backgroundColor: colors.gold }]}>
              <Ionicons name="ribbon" size={16} color={colors.onBrandSecondary} />
              <Text style={[st.badgeText, { color: colors.onBrandSecondary }]}>{b}</Text>
            </View>
          )) : <Text style={[st.small, { color: colors.muted }]}>Complete todas as fases de um livro para ganhar seu primeiro selo.</Text>}
        </View>
        <Text style={[st.section, { color: colors.onSurface }]}>Personagens (Roleta)</Text>
        <View style={st.grid}>
          {CATEGORIES.map((c) => {
            const has = user.badges.includes(c.badge);
            return (
              <View key={c.id} testID={`badge-${c.id}`} style={[st.badge, { backgroundColor: has ? catColor(colors, c.id) : colors.surfaceTertiary }]}>
                <Ionicons name={has ? "ribbon" : "lock-closed"} size={22} color={has ? colors.onBrandPrimary : colors.muted} />
                <Text style={[st.badgeText, { color: has ? colors.onBrandPrimary : colors.muted }]}>{c.badge}</Text>
              </View>
            );
          })}
        </View>
        <Text style={[st.section, { color: colors.onSurface }]}>Conquistas</Text>
        {user.achievements.map((a) => (
          <View key={a.id} testID={`achievement-${a.id}`} style={[st.ach, { backgroundColor: colors.surfaceSecondary, borderColor: a.unlocked ? colors.gold : colors.border, opacity: a.unlocked ? 1 : 0.6 }]}>
            <Ionicons name={a.unlocked ? "medal" : "medal-outline"} size={28} color={a.unlocked ? colors.gold : colors.muted} />
            <View style={{ flex: 1 }}>
              <Text style={[st.boxTitle, { color: colors.onSurface, fontSize: 15 }]}>{a.title}</Text>
              <Text style={[st.small, { color: colors.muted }]}>{a.description}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
      <Modal visible={edit} transparent animationType="slide" onRequestClose={() => setEdit(false)}>
        <View style={st.backdrop}>
          <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={{ flexGrow: 1, justifyContent: "flex-end" }}>
            <View testID="edit-profile-sheet" style={[st.sheet, { backgroundColor: colors.surfaceSecondary, paddingBottom: insets.bottom + S.lg }]}>
              <Text style={[st.section, { color: colors.onSurface }]}>Editar perfil</Text>
              <Input testID="edit-username-input" icon="person" value={name} onChangeText={setName} placeholder="Nome de usuário" />
              <View style={[st.grid, { justifyContent: "center" }]}>
                {Object.keys(AVATARS).filter((k) => !PREMIUM_AVATARS.includes(k) || user.vip || user.unlimited || user.owned_avatars.includes(k)).map((k) => (
                  <Pressable key={k} testID={`avatar-option-${k}`} onPress={() => setAv(k)}>
                    <Avatar id={k} size={52} ring={av === k ? colors.brandPrimary : PREMIUM_AVATARS.includes(k) ? colors.gold : colors.border} />
                  </Pressable>
                ))}
              </View>
              <Btn testID="save-profile-button" title="Salvar" onPress={save} />
              <Btn testID="cancel-profile-button" variant="ghost" title="Cancelar" onPress={() => setEdit(false)} />
            </View>
          </KeyboardAwareScrollView>
        </View>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  hero: { padding: S.xl, borderRadius: R.lg, alignItems: "center", gap: S.sm },
  name: { fontFamily: F.k, fontSize: 24 },
  rank: { fontFamily: F.x, fontSize: 14 },
  small: { fontFamily: F.b, fontSize: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: S.sm },
  stat: { width: "31.5%", padding: S.md, borderRadius: R.md, borderWidth: 1.5, alignItems: "center", gap: 2 },
  statVal: { fontFamily: F.k, fontSize: 15, textAlign: "center" },
  box: { padding: S.lg, borderRadius: R.md, borderWidth: 1.5, gap: 2 },
  boxTitle: { fontFamily: F.k, fontSize: 18 },
  section: { fontFamily: F.k, fontSize: 18 },
  badge: { width: "31.5%", padding: S.md, borderRadius: R.md, alignItems: "center", gap: 4 },
  badgeText: { fontFamily: F.x, fontSize: 13 },
  seal: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: S.md, height: 34, borderRadius: R.pill },
  ach: { flexDirection: "row", alignItems: "center", gap: S.md, padding: S.md, borderRadius: R.md, borderWidth: 1.5 },
  backdrop: { flex: 1, backgroundColor: "rgba(15,12,42,0.55)" },
  sheet: { borderTopLeftRadius: R.lg, borderTopRightRadius: R.lg, padding: S.xl, gap: S.md },
});
