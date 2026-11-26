import Ionicons from "@react-native-vector-icons/ionicons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { QuizQuestion } from "@/src/components/QuizQuestion";
import { RewardedAdModal } from "@/src/components/RewardedAd";
import { ShareCardModal, type ShareData } from "@/src/components/ShareCard";
import { Btn, Loading } from "@/src/components/ui";
import { haptic, type Question } from "@/src/game";
import { F, R, S, useTheme } from "@/src/theme";

type Result = { xp_earned: number; coins_earned: number; stars: number; correct: number; total: number; score: number;
  max_combo: number; vip_bonus: boolean; book_completed: { idx: number; name: string; summary: string } | null;
  new_achievements: { id: string; title: string }[] };

export default function Play() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { mode, book, stage } = useLocalSearchParams<{ mode: "stage" | "daily" | "review"; book?: string; stage?: string }>();
  const { user, setUser, refresh, toast } = useAuth();
  const [game, setGame] = useState<{ session_id: string; title: string; subtitle?: string; questions: Question[]; time_limit: number; already_done?: boolean } | null>(null);
  const [idx, setIdx] = useState(0);
  const [err, setErr] = useState<{ msg: string; status: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [sending, setSending] = useState(false);
  const [combo, setCombo] = useState(0);
  const [ad, setAd] = useState<"hearts" | "double_coins" | null>(null);
  const [doubled, setDoubled] = useState(false);
  const [share, setShare] = useState<ShareData | null>(null);
  const answers = useRef<{ question_id: string; selected_index: number; time_taken: number }[]>([]);
  const bookN = book !== undefined ? Number(book) : undefined;
  const stageN = stage !== undefined ? Number(stage) : undefined;

  const load = () => {
    answers.current = [];
    api("/game/start", { body: { mode, book: bookN, stage: stageN } })
      .then((g) => {
        setErr(null); setIdx(0); setCombo(0); setResult(null); setDoubled(false); setGame(g); refresh();
      })
      .catch((e) => { setGame(null); setErr({ msg: e.message, status: e.status }); });
  };
  useEffect(load, [mode, book, stage]); // eslint-disable-line react-hooks/exhaustive-deps

  async function next() {
    if (!game) return;
    if (idx + 1 < game.questions.length) return setIdx(idx + 1);
    setSending(true);
    try {
      const r = await api("/game/finish", { body: { session_id: game.session_id, answers: answers.current } });
      setUser(r.user);
      setResult(r);
      haptic(r.correct >= r.total / 2 ? "success" : "error");
    } catch (e: any) { toast(e.message, "err"); } finally { setSending(false); }
  }

  if (err) return (
    <View style={[st.center, { backgroundColor: colors.surface, paddingTop: insets.top }]}>
      <Ionicons name={err.status === 402 ? "heart-dislike" : "alert-circle"} size={64} color={colors.error} />
      <Text testID="play-error" style={[st.big, { color: colors.onSurface, textAlign: "center", fontSize: 20 }]}>{err.msg}</Text>
      {err.status === 402 && user && user.ads_left > 0 && (
        <Btn testID="ad-hearts-button" variant="gold" icon="play-circle" title="Assistir anúncio: +2 vidas" onPress={() => setAd("hearts")} />
      )}
      {err.status === 402 && <Btn testID="go-vip-button" icon="diamond" title="Vidas ilimitadas com VIP" onPress={() => router.push("/store")} />}
      <Btn testID="play-back-button" variant="ghost" title="Voltar" onPress={() => router.back()} />
      <RewardedAdModal reward={ad} onClose={(g) => { setAd(null); if (g) load(); }} />
    </View>
  );
  if (!game || sending) return <Loading testID="play-loading" />;

  if (result) {
    const title = mode === "stage" ? (result.stars ? "Fase concluída!" : "Quase lá!") : mode === "review" ? "Revisão concluída!" : "Desafio concluído!";
    return (
      <ScrollView style={{ backgroundColor: colors.brand }} contentContainerStyle={[st.center, { paddingTop: insets.top + S.xxl, paddingBottom: insets.bottom + S.xl }]}>
        <Animated.View entering={ZoomIn} style={{ alignItems: "center", gap: S.md }}>
          <Ionicons name={result.book_completed ? "ribbon" : result.stars || mode !== "stage" ? "trophy" : "refresh-circle"} size={80} color={colors.gold} />
          <Text testID="result-title" style={[st.big, { color: colors.onBrand }]}>{result.book_completed ? `Selo de ${result.book_completed.name}!` : title}</Text>
          {mode === "stage" && (
            <View testID="result-stars" style={{ flexDirection: "row", gap: S.sm }}>
              {[1, 2, 3].map((n) => <Ionicons key={n} name="star" size={44} color={n <= result.stars ? colors.gold : colors.brandTertiary} />)}
            </View>
          )}
          <Text testID="result-score" style={[st.mid, { color: colors.onBrand }]}>{result.correct} de {result.total} acertos · {result.score} pts</Text>
          {result.max_combo >= 2 && <Text testID="result-combo" style={[st.small, { color: colors.gold }]}>Melhor combo: {result.max_combo}x</Text>}
          <View style={{ flexDirection: "row", gap: S.md }}>
            <View style={[st.reward, { backgroundColor: colors.surfaceSecondary }]}><Text testID="result-xp" style={[st.mid, { color: colors.brandPrimary }]}>+{result.xp_earned} XP</Text></View>
            <View style={[st.reward, { backgroundColor: colors.surfaceSecondary }]}><Text testID="result-coins" style={[st.mid, { color: colors.goldDeep }]}>+{result.coins_earned * (doubled ? 2 : 1)} moedas</Text></View>
          </View>
          {result.vip_bonus && <Text style={[st.small, { color: colors.gold }]}>Bônus VIP 2x aplicado!</Text>}
          {mode === "daily" && game.already_done && <Text style={[st.small, { color: colors.brandTertiary }]}>Você já tinha feito o desafio de hoje (sem recompensa extra).</Text>}
          {result.book_completed && (
            <View testID="book-summary-card" style={[st.summary, { backgroundColor: colors.surfaceSecondary }]}>
              <Text style={[st.mid, { color: colors.brandPrimary }]}>Resumo de {result.book_completed.name}</Text>
              <Text style={[st.body, { color: colors.onSurface }]}>{result.book_completed.summary}</Text>
            </View>
          )}
          {result.new_achievements.map((a) => (
            <View key={a.id} style={[st.reward, { backgroundColor: colors.gold }]}><Text style={[st.small, { color: colors.onBrandSecondary }]}>Nova conquista: {a.title}</Text></View>
          ))}
        </Animated.View>
        <View style={{ width: "100%", gap: S.md, paddingHorizontal: S.lg, marginTop: S.lg }}>
          {result.book_completed && (
            <Btn testID="share-book-button" variant="gold" icon="share-social" title="Compartilhar Conquista"
              onPress={() => setShare({ title: `Concluí ${result.book_completed!.name}!`, subtitle: "Selo do Livro conquistado", icon: "ribbon" })} />
          )}
          {!user?.vip && !doubled && result.coins_earned > 0 && (user?.ads_left ?? 0) > 0 && (
            <Btn testID="ad-double-coins-button" icon="play-circle" title="Assistir anúncio e dobrar moedas" onPress={() => setAd("double_coins")} />
          )}
          {mode === "stage" && result.stars > 0 && !result.book_completed && (
            <Btn testID="next-stage-button" variant="gold" title="Próxima fase" onPress={() => router.replace(`/play?mode=stage&book=${bookN}&stage=${(stageN ?? 0) + 1}`)} />
          )}
          {mode === "stage" && <Btn testID="retry-stage-button" variant="ghost" title="Jogar de novo" onPress={load} />}
          <Btn testID="result-home-button" variant="ghost" title="Voltar" onPress={() => router.back()} />
        </View>
        <RewardedAdModal reward={ad} onClose={(g) => { setAd(null); if (g) setDoubled(true); }} />
        <ShareCardModal data={share} onClose={() => setShare(null)} />
      </ScrollView>
    );
  }

  const q = game.questions[idx];
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[st.head, { paddingTop: insets.top + S.sm }]}>
        <Pressable testID="quit-game-button" onPress={() => router.back()} hitSlop={12} style={[st.close, { backgroundColor: colors.surfaceTertiary }]}>
          <Ionicons name="close" size={22} color={colors.onSurfaceTertiary} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[st.mid, { color: colors.onSurface }]} numberOfLines={1}>{game.title}</Text>
          {game.subtitle ? <Text style={[st.small, { color: colors.muted, textAlign: "left" }]}>{game.subtitle}</Text> : null}
        </View>
      </View>
      <ScrollView contentContainerStyle={{ padding: S.lg, paddingBottom: insets.bottom + S.xl }}>
        <QuizQuestion q={q} index={idx} total={game.questions.length} timeLimit={game.time_limit} sessionId={game.session_id} combo={combo}
          nextLabel={idx + 1 < game.questions.length ? "Continuar" : "Ver resultado"}
          onAnswered={async (selected_index, time_taken) => {
            const r = await api("/game/answer", {
              body: { session_id: game.session_id, question_id: q.id, selected_index, time_taken },
            });
            answers.current[idx] = { question_id: q.id, selected_index: r.selected_index, time_taken: r.time_taken };
            setCombo((c) => (r.correct ? c + 1 : 0));
            return r;
          }}
          onNext={next} />
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  center: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: S.lg, padding: S.lg },
  head: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.lg },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  big: { fontFamily: F.k, fontSize: 28, textAlign: "center" },
  mid: { fontFamily: F.k, fontSize: 18 },
  small: { fontFamily: F.x, fontSize: 14, textAlign: "center" },
  body: { fontFamily: F.b, fontSize: 15, lineHeight: 21 },
  reward: { paddingHorizontal: S.lg, paddingVertical: S.md, borderRadius: R.md },
  summary: { padding: S.lg, borderRadius: R.lg, gap: S.sm, marginHorizontal: S.lg },
});
