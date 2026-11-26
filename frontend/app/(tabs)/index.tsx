import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { ChapterModal } from "@/src/components/ChapterModal";
import { RewardedAdModal } from "@/src/components/RewardedAd";
import { ShareCardModal, type ShareData } from "@/src/components/ShareCard";
import { TabHeader, useBottomPad } from "@/src/components/TabHeader";
import { Avatar, Btn, ProgressBar } from "@/src/components/ui";
import { F, R, S, useTheme } from "@/src/theme";

export default function Home() {
  const { colors } = useTheme();
  const router = useRouter();
  const { user, refresh, setUser, toast } = useAuth();
  const pad = useBottomPad();
  const [verse, setVerse] = useState<{ ref: string; text: string } | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [ad, setAd] = useState<"hearts" | null>(null);
  const [share, setShare] = useState<ShareData | null>(null);

  useFocusEffect(useCallback(() => {
    refresh();
    api("/announcement").then((a) => setBanner(a.text)).catch(() => {});
  }, [refresh]));
  useEffect(() => { api("/verse-of-day").then(setVerse).catch(() => {}); }, []);
  if (!user) return null;

  const closeVerse = async () => {
    setReading(null);
    if (user.verse_refill_available && user.hearts < user.max_hearts) {
      try { setUser(await api("/hearts/refill", { method: "POST" })); toast("Vidas recarregadas! Que a Palavra te fortaleça."); } catch {}
    }
  };

  const cards = [
    { id: "daily", title: "Desafio Diário", sub: user.daily_done ? "Concluído hoje! Volte amanhã" : "10 perguntas · XP em dobro", icon: "calendar", color: colors.gold, go: () => router.push("/play?mode=daily") },
    { id: "roleta", title: "Modo Roleta", sub: `Gire e ganhe personagens · ${user.badges.length}/6`, icon: "aperture", color: colors.category_poeticos, go: () => router.push("/roleta") },
    { id: "duel", title: "Duelo Rápido 1v1", sub: "Enfrente alguém ao vivo", icon: "flash", color: colors.category_profetas, go: () => router.push("/duel-match?mode=quick") },
    { id: "campaign", title: "Trilha Bíblica", sub: `${user.book_seals.length}/66 livros com selo · Gênesis a Apocalipse`, icon: "map", color: colors.category_evangelhos, go: () => router.push("/(tabs)/fases") },
    { id: "review", title: "Caderno de Revisão", sub: user.missed_count ? `${user.missed_count} perguntas para revisar` : "Nenhum erro para revisar ainda", icon: "bookmarks", color: colors.category_profetas, go: () => user.missed_count ? router.push("/play?mode=review") : toast("Seu caderno está vazio. Continue jogando!") },
    { id: "store", title: user.vip ? "Loja · Você é VIP" : "Loja & Passe VIP", sub: user.vip ? "Benefícios VIP ativos" : "Vidas ilimitadas, 2x XP e mais", icon: "diamond", color: colors.gold, go: () => router.push("/store") },
  ];
  const milestone = [3, 7, 14, 30, 50, 100, 365].includes(user.streak);

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <TabHeader title="Início" />
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: pad }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }} />}>
        <View testID="home-profile-card" style={[st.hero, { backgroundColor: colors.brand }]}>
          <Avatar id={user.avatar} size={60} vip={user.vip} />
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={[st.hello, { color: colors.onBrand }]} numberOfLines={1}>Olá, {user.username}!</Text>
            <Text testID="home-rank" style={[st.rank, { color: colors.gold }]}>Nível {user.level} · {user.rank}</Text>
            <ProgressBar value={user.level_progress} color={colors.gold} />
          </View>
        </View>
        {banner ? (
          <View testID="announcement-banner" style={[st.banner, { backgroundColor: colors.gold }]}>
            <Ionicons name="megaphone" size={20} color={colors.onBrandSecondary} />
            <Text style={[st.bannerText, { color: colors.onBrandSecondary }]}>{banner}</Text>
          </View>
        ) : null}
        {milestone && (
          <Pressable testID="streak-share-card" onPress={() => setShare({ title: `${user.streak} dias de Ofensiva!`, subtitle: "Lendo e aprendendo a Bíblia todo dia", icon: "flame" })}
            style={[st.banner, { backgroundColor: colors.category_historia }]}>
            <Ionicons name="flame" size={20} color={colors.onBrandPrimary} />
            <Text style={[st.bannerText, { color: colors.onBrandPrimary }]}>{user.streak} dias de ofensiva! Toque para compartilhar</Text>
          </Pressable>
        )}
        {!user.vip && !user.unlimited && user.hearts < user.max_hearts && (
          <View style={st.heartRow}>
            {user.next_heart_in != null && (
              <Text testID="heart-timer" style={[st.note, { color: colors.muted, flex: 1 }]}>Próxima vida em {Math.ceil(user.next_heart_in / 60)} min</Text>
            )}
            {user.ads_left > 0 && <Btn testID="home-ad-hearts-button" small icon="play-circle" title="+2 vidas" onPress={() => setAd("hearts")} />}
          </View>
        )}
        {cards.map((c, i) => (
          <Animated.View key={c.id} entering={FadeInDown.delay(i * 70)}>
            <Pressable testID={`home-card-${c.id}`} onPress={c.go}
              style={[st.card, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
              <View style={[st.icon, { backgroundColor: c.color }]}><Ionicons name={c.icon as any} size={28} color={colors.onBrandPrimary} /></View>
              <View style={{ flex: 1 }}>
                <Text style={[st.cardTitle, { color: colors.onSurface }]}>{c.title}</Text>
                <Text style={[st.cardSub, { color: colors.muted }]}>{c.sub}</Text>
              </View>
              <Ionicons name="chevron-forward" size={22} color={colors.muted} />
            </Pressable>
          </Animated.View>
        ))}
        {verse && (
          <View testID="verse-of-day-card" style={[st.verse, { backgroundColor: colors.surfaceTertiary }]}>
            <Text style={[st.verseLabel, { color: colors.brandPrimary }]}>VERSÍCULO DO DIA</Text>
            <Text style={[st.verseText, { color: colors.onSurface }]}>“{verse.text}”</Text>
            <Text style={[st.cardTitle, { color: colors.brandPrimary }]}>{verse.ref}</Text>
            <Btn testID="read-verse-button" variant="gold" icon="book" small
              title={user.verse_refill_available && user.hearts < user.max_hearts ? "Ler e recarregar vidas" : "Ler no contexto"}
              onPress={() => setReading(verse.ref)} />
          </View>
        )}
      </ScrollView>
      <ChapterModal refText={reading} onClose={closeVerse} />
      <RewardedAdModal reward={ad} onClose={() => setAd(null)} />
      <ShareCardModal data={share} onClose={() => setShare(null)} />
    </View>
  );
}

const st = StyleSheet.create({
  hero: { flexDirection: "row", alignItems: "center", gap: S.lg, padding: S.lg, borderRadius: R.lg },
  hello: { fontFamily: F.k, fontSize: 20 },
  rank: { fontFamily: F.x, fontSize: 13 },
  note: { fontFamily: F.b, fontSize: 13, textAlign: "center" },
  banner: { flexDirection: "row", alignItems: "center", gap: S.sm, padding: S.md, borderRadius: R.md },
  bannerText: { fontFamily: F.x, fontSize: 14, flex: 1 },
  heartRow: { flexDirection: "row", alignItems: "center", gap: S.md },
  card: { flexDirection: "row", alignItems: "center", gap: S.lg, padding: S.lg, borderRadius: R.lg, borderWidth: 1.5, borderBottomWidth: 5 },
  icon: { width: 56, height: 56, borderRadius: R.md, alignItems: "center", justifyContent: "center" },
  cardTitle: { fontFamily: F.k, fontSize: 17 },
  cardSub: { fontFamily: F.b, fontSize: 13, marginTop: 2 },
  verse: { padding: S.xl, borderRadius: R.lg, gap: S.sm },
  verseLabel: { fontFamily: F.k, fontSize: 12, letterSpacing: 1.5 },
  verseText: { fontFamily: F.b, fontSize: 16, lineHeight: 24, fontStyle: "italic" },
});
