import Ionicons from "@react-native-vector-icons/ionicons";
import * as Linking from "expo-linking";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, FadeOutUp, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { wsUrl } from "@/src/api";
import { useAuth } from "@/src/auth";
import { ChapterModal } from "@/src/components/ChapterModal";
import { ShareCardModal, type ShareData } from "@/src/components/ShareCard";
import { Avatar, Btn, ProgressBar } from "@/src/components/ui";
import { catColor, catOf, EMOTES, haptic } from "@/src/game";
import { F, R, S, useTheme, type ThemeColors } from "@/src/theme";

type P = { id: string; username: string; avatar: string; level: number; bot: boolean };
type Phase = "connecting" | "queued" | "room" | "matched" | "round" | "end" | "error";
type Emote = { from: string; text: string; k: number };

function DuelHeader({ colors, topInset, you, opp, scores, streaks, phase, result, mine, oppAnswered, oppGone, emote }: {
  colors: ThemeColors; topInset: number; you: P | null; opp: P | null; scores: Record<string, number>;
  streaks: Record<string, number>; phase: Phase; result: any; mine: number | null; oppAnswered: boolean;
  oppGone: boolean; emote: Emote | null;
}) {
  return (
    <View style={[st.hud, { backgroundColor: colors.brand, paddingTop: topInset + S.sm }]}>
      {[you, opp].map((p, i) => p && (
        <View key={p.id} testID={i === 0 ? "hud-you" : "hud-opponent"} style={[st.hudSide, i === 1 && { flexDirection: "row-reverse" }]}>
          <Avatar id={p.avatar} size={44} ring={i === 0 ? colors.gold : colors.category_profetas} />
          <View style={{ alignItems: i === 0 ? "flex-start" : "flex-end", flex: 1 }}>
            <Text style={[st.hudName, { color: colors.onBrand }]} numberOfLines={1}>{i === 0 ? "Você" : p.username}</Text>
            <Text testID={i === 0 ? "hud-you-score" : "hud-opponent-score"} style={[st.hudScore, { color: colors.gold }]}>{scores[p.id] ?? 0}</Text>
            <Text testID={i === 0 ? "hud-you-status" : "hud-opponent-status"} style={[st.hudStatus, { color: colors.brandTertiary }]}>
              {i === 1 && oppGone ? "Desconectado..." : phase === "round" && !result
                ? ((i === 0 ? mine !== null : oppAnswered) ? "Respondeu!" : "Pensando...")
                : (streaks[p.id] ?? 0) > 1 ? `${streaks[p.id]} seguidas` : `Nível ${p.level}`}
            </Text>
          </View>
        </View>
      ))}
      {emote && (
        <Animated.View key={emote.k} entering={ZoomIn} exiting={FadeOutUp} testID="emote-bubble"
          style={[st.bubble, { backgroundColor: colors.gold, [emote.from === you?.id ? "left" : "right"]: S.lg }]}>
          <Text style={[st.bubbleText, { color: colors.onBrandSecondary }]}>{emote.text}</Text>
        </Animated.View>
      )}
    </View>
  );
}

export default function DuelMatch() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { mode, code: joinCode } = useLocalSearchParams<{ mode: "quick" | "create" | "join"; code?: string }>();
  const { refresh, toast } = useAuth();
  const ws = useRef<WebSocket | null>(null);
  const inMatch = useRef(false);
  const leaving = useRef(false);
  const [phase, setPhase] = useState<Phase>("connecting");
  const [err, setErr] = useState("");
  const [room, setRoom] = useState("");
  const [waitLeft, setWaitLeft] = useState(10);
  const [you, setYou] = useState<P | null>(null);
  const [opp, setOpp] = useState<P | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [streaks, setStreaks] = useState<Record<string, number>>({});
  const [round, setRound] = useState<any>(null);
  const [deadline, setDeadline] = useState(0);
  const [now, setNow] = useState(0);
  const [mine, setMine] = useState<number | null>(null);
  const [oppAnswered, setOppAnswered] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [end, setEnd] = useState<any>(null);
  const [emote, setEmote] = useState<Emote | null>(null);
  const [oppGone, setOppGone] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const [rematchWait, setRematchWait] = useState(false);
  const [shareCard, setShareCard] = useState<ShareData | null>(null);

  const send = (m: any) => ws.current?.readyState === 1 && ws.current.send(JSON.stringify(m));

  useEffect(() => {
    let retry: any;
    const connect = (resume: boolean) => {
      const sock = new WebSocket(wsUrl());
      ws.current = sock;
      sock.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        switch (m.type) {
          case "hello":
            if (resume) send({ type: "resume" });
            else if (mode === "create") send({ type: "create_room" });
            else if (mode === "join") send({ type: "join_room", code: joinCode });
            else send({ type: "quick" });
            break;
          case "queued": setPhase("queued"); setWaitLeft(m.wait); break;
          case "room_created": setRoom(m.code); setPhase("room"); break;
          case "matched":
            inMatch.current = true;
            setYou(m.you); setOpp(m.opponent); setScores(m.scores); setEnd(null); setResult(null); setRematchWait(false);
            if (!m.resumed) { setPhase("matched"); setRound(null); haptic("heavy"); }
            else toast("Reconectado à partida!");
            break;
          case "round_start":
            setRound(m); setDeadline(Date.now() + m.duration * 1000); setMine(null); setOppAnswered(false); setResult(null);
            setScores(m.scores); setPhase("round");
            break;
          case "opponent_status": setOppAnswered(true); haptic(); break;
          case "round_result":
            setResult(m); setScores(m.scores); setStreaks(m.streaks);
            break;
          case "emote": setEmote((previous) => ({ from: m.from, text: m.text, k: (previous?.k ?? 0) + 1 })); break;
          case "opponent_disconnected": setOppGone(true); break;
          case "opponent_reconnected": setOppGone(false); break;
          case "rematch_requested": toast("Seu oponente quer revanche!"); break;
          case "match_end":
            inMatch.current = false;
            setEnd(m); setPhase("end"); setOppGone(false); refresh();
            haptic("success");
            break;
          case "no_match": setErr("A partida foi encerrada."); setPhase("error"); break;
          case "error": setErr(m.message); setPhase("error"); break;
        }
      };
      sock.onclose = () => {
        if (!leaving.current && inMatch.current) retry = setTimeout(() => connect(true), 1500);
      };
    };
    connect(false);
    return () => { leaving.current = true; clearTimeout(retry); send({ type: "cancel" }); ws.current?.close(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (phase !== "queued") return;
    const t = setInterval(() => setWaitLeft((w) => Math.max(0, w - 1)), 1000);
    return () => clearInterval(t);
  }, [phase]);
  useEffect(() => {
    if (!emote) return;
    const t = setTimeout(() => setEmote(null), 2200);
    return () => clearTimeout(t);
  }, [emote]);

  const answer = (i: number) => {
    if (mine !== null || result) return;
    setMine(i); haptic();
    send({ type: "answer", round: round.round, choice: i });
  };
  const share = () => Share.share({ message: `Bora duelar no Jornada Bíblica? Código da sala: ${room}\n${Linking.createURL("/duelo", { queryParams: { code: room } })}` });
  const leave = () => router.back();

  if (phase === "connecting" || phase === "queued" || phase === "room" || phase === "error") {
    return (
      <View style={[st.center, { backgroundColor: colors.brand, paddingTop: insets.top, paddingBottom: insets.bottom + S.lg }]}>
        {phase === "error" ? <Ionicons name="alert-circle" size={64} color={colors.error} /> : phase === "room" ? <Ionicons name="people" size={64} color={colors.gold} /> : <ActivityIndicator size="large" color={colors.gold} />}
        <Text testID="duel-wait-title" style={[st.big, { color: colors.onBrand }]}>
          {phase === "error" ? "Ops!" : phase === "room" ? "Sala criada!" : phase === "queued" ? "Procurando oponente..." : "Conectando..."}
        </Text>
        {phase === "queued" && <Text testID="queue-countdown" style={[st.sub, { color: colors.brandTertiary }]}>Se ninguém aparecer em {waitLeft}s, você enfrentará o Discípulo Virtual.</Text>}
        {phase === "error" && <Text testID="duel-error" style={[st.sub, { color: colors.onBrand }]}>{err}</Text>}
        {phase === "room" && (
          <>
            <Text style={[st.sub, { color: colors.brandTertiary }]}>Compartilhe o código com seu amigo:</Text>
            <View style={[st.code, { backgroundColor: colors.surfaceSecondary }]}><Text testID="room-code" style={[st.codeText, { color: colors.brandPrimary }]}>{room}</Text></View>
            <Btn testID="share-room-button" variant="gold" icon="share-social" title="Compartilhar convite" onPress={share} />
            <Text style={[st.sub, { color: colors.brandTertiary }]}>Aguardando seu amigo entrar...</Text>
          </>
        )}
        <Btn testID="duel-cancel-button" variant="ghost" title={phase === "error" ? "Voltar" : "Cancelar"} onPress={leave} />
      </View>
    );
  }

  if (phase === "end" && end) {
    const won = end.winner === you?.id, draw = !end.winner;
    return (
      <View style={{ flex: 1, backgroundColor: colors.surface }}>
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + S.xl }}>
          <View style={[st.endHero, { backgroundColor: won ? colors.success : draw ? colors.brandPrimary : colors.brand, paddingTop: insets.top + S.xl }]}>
            <Animated.View entering={ZoomIn}><Ionicons name={won ? "trophy" : draw ? "hand-left" : "sad"} size={72} color={colors.gold} /></Animated.View>
            <Text testID="duel-end-title" style={[st.big, { color: colors.onBrand }]}>{won ? "Vitória! Glória a Deus!" : draw ? "Empate!" : "Não foi dessa vez"}</Text>
            {end.forfeit_by && <Text style={[st.sub, { color: colors.onBrand }]}>{end.forfeit_by === you?.id ? "Você saiu da partida." : "Oponente desconectou — vitória por W.O."}</Text>}
            <Text testID="duel-final-score" style={[st.mid, { color: colors.onBrand }]}>{scores[you!.id] ?? 0} x {scores[opp!.id] ?? 0}</Text>
            <View style={{ flexDirection: "row", gap: S.md }}>
              <View style={[st.reward, { backgroundColor: colors.surfaceSecondary }]}><Text testID="duel-xp" style={[st.mid, { color: colors.brandPrimary }]}>+{end.rewards.xp} XP</Text></View>
              <View style={[st.reward, { backgroundColor: colors.surfaceSecondary }]}><Text testID="duel-coins" style={[st.mid, { color: colors.goldDeep }]}>+{end.rewards.coins} moedas</Text></View>
            </View>
          </View>
          <View style={{ padding: S.lg, gap: S.md }}>
            <View style={{ flexDirection: "row", gap: S.md }}>
              <Btn testID="rematch-button" variant="gold" icon="refresh" title={rematchWait ? "Aguardando..." : "Revanche"} disabled={rematchWait}
                onPress={() => { setRematchWait(true); send({ type: "rematch" }); }} style={{ flex: 1 }} />
              <Btn testID="duel-exit-button" variant="ghost" title="Sair" onPress={leave} style={{ flex: 1 }} />
            </View>
            {won && (
              <Btn testID="share-duel-win-button" icon="share-social" title="Compartilhar Conquista"
                onPress={() => setShareCard({ title: "Venci um Duelo Bíblico!", subtitle: `${scores[you!.id] ?? 0} x ${scores[opp!.id] ?? 0} contra ${opp!.username}`, icon: "trophy" })} />
            )}
            <Text style={[st.mid, { color: colors.onSurface }]}>Revisão das perguntas</Text>
            {end.review.map((r: any) => {
              const me = r.results[you!.id], op = r.results[opp!.id];
              return (
                <View key={r.round} testID={`review-item-${r.round}`} style={[st.review, { backgroundColor: colors.surfaceSecondary, borderLeftColor: catColor(colors, r.category) }]}>
                  <Text style={[st.reviewQ, { color: colors.onSurface }]}>{r.round}. {r.text}</Text>
                  <Text style={[st.sub, { color: colors.success }]}>Resposta: {r.answer}</Text>
                  <Text style={[st.small, { color: colors.muted }]}>{r.explanation}</Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: S.md }}>
                    <Text style={[st.small, { color: me?.correct ? colors.success : colors.error }]}>Você: {me?.correct ? `+${me.points}` : "errou"}</Text>
                    <Text style={[st.small, { color: op?.correct ? colors.success : colors.error }]}>{opp!.username}: {op?.correct ? `+${op.points}` : "errou"}</Text>
                    <Pressable testID={`review-read-${r.round}`} onPress={() => setReading(r.ref)} style={{ marginLeft: "auto" }}>
                      <Text style={[st.small, { color: colors.brandPrimary, fontFamily: F.k }]}>{r.ref}</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
        <ChapterModal refText={reading} onClose={() => setReading(null)} />
        <ShareCardModal data={shareCard} onClose={() => setShareCard(null)} />
      </View>
    );
  }

  const left = Math.max(0, (deadline - now) / 1000);
  const q = round?.question;
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <DuelHeader colors={colors} topInset={insets.top} you={you} opp={opp} scores={scores} streaks={streaks}
        phase={phase} result={result} mine={mine} oppAnswered={oppAnswered} oppGone={oppGone} emote={emote} />
      {phase === "matched" || !q ? (
        <View style={st.center}>
          <Animated.Text entering={ZoomIn} testID="duel-vs" style={[st.big, { color: colors.onSurface }]}>VS</Animated.Text>
          <Text style={[st.sub, { color: colors.muted }]}>{opp?.username} entrou! Preparando 7 perguntas...</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: insets.bottom + S.xl }}>
          <View style={st.rowBetween}>
            <View style={[st.tag, { backgroundColor: round.sudden_death ? colors.error : catColor(colors, q.category) }]}>
              <Text style={[st.tagText, { color: colors.onBrandPrimary }]}>{round.sudden_death ? "MORTE SÚBITA" : catOf(q.category).name}</Text>
            </View>
            <Text testID="duel-round" style={[st.sub, { color: colors.muted }]}>Rodada {round.round}/{round.total}</Text>
          </View>
          <ProgressBar testID="duel-timer-bar" value={result ? 0 : left / round.duration} color={left < 5 ? colors.error : colors.gold} height={12} />
          <Animated.View key={q.id} entering={FadeInDown} style={[st.qCard, { backgroundColor: colors.surfaceSecondary, borderColor: catColor(colors, q.category) }]}>
            <Text testID="duel-question-text" style={[st.qText, { color: colors.onSurface }]}>{q.text}</Text>
          </Animated.View>
          {q.options.map((o: string, i: number) => {
            const isC = result && i === result.correct_index, isW = result && i === mine && i !== result.correct_index;
            const sel = !result && mine === i;
            return (
              <Pressable key={i} testID={`duel-option-${i}`} disabled={mine !== null || !!result} onPress={() => answer(i)}
                style={[st.opt, { backgroundColor: isC ? colors.success : isW ? colors.error : sel ? colors.surfaceTertiary : colors.surfaceSecondary,
                  borderColor: isC ? colors.success : isW ? colors.error : sel ? colors.brandPrimary : colors.border }]}>
                <Text style={[st.optText, { color: isC || isW ? colors.onSuccess : colors.onSurface }]}>{o}</Text>
                {result && opp && result.answers[opp.id]?.choice === i && <Avatar id={opp.avatar} size={26} ring={colors.category_profetas} />}
              </Pressable>
            );
          })}
          {result && (
            <Animated.View entering={FadeInDown} testID="duel-round-result" style={[st.learn, { backgroundColor: result.answers[you!.id]?.correct ? colors.successSoft : colors.errorSoft }]}>
              <Text style={[st.mid, { color: result.answers[you!.id]?.correct ? colors.success : colors.error }]}>
                {result.answers[you!.id]?.correct ? `Certo! +${result.answers[you!.id].points} pts` : "Errou ou tempo esgotado"}
              </Text>
              <Text style={[st.small, { color: colors.onSurface }]}>{result.explanation}</Text>
              <Text style={[st.small, { color: colors.brandPrimary, fontFamily: F.k }]}>{result.ref}</Text>
            </Animated.View>
          )}
          <View style={st.emotes}>
            {EMOTES.map((e) => (
              <Pressable key={e} testID={`emote-${e}`} onPress={() => { send({ type: "emote", text: e }); haptic(); }}
                style={[st.emote, { backgroundColor: colors.surfaceTertiary }]}>
                <Text style={[st.small, { color: colors.onSurfaceTertiary, fontFamily: F.x }]}>{e}</Text>
              </Pressable>
            ))}
          </View>
          {oppGone && <Text testID="opponent-disconnected" style={[st.small, { color: colors.error, textAlign: "center" }]}>Oponente desconectado. Se não voltar em 15s, você vence por W.O.</Text>}
        </ScrollView>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: S.lg, padding: S.xl },
  big: { fontFamily: F.k, fontSize: 28, textAlign: "center" },
  mid: { fontFamily: F.k, fontSize: 18 },
  sub: { fontFamily: F.b, fontSize: 15, textAlign: "center" },
  small: { fontFamily: F.b, fontSize: 13 },
  code: { paddingHorizontal: S.xl, paddingVertical: S.lg, borderRadius: R.md },
  codeText: { fontFamily: F.k, fontSize: 36, letterSpacing: 6 },
  hud: { flexDirection: "row", paddingHorizontal: S.lg, paddingBottom: S.md, gap: S.md },
  hudSide: { flex: 1, flexDirection: "row", alignItems: "center", gap: S.sm },
  hudName: { fontFamily: F.x, fontSize: 13 },
  hudScore: { fontFamily: F.k, fontSize: 20 },
  hudStatus: { fontFamily: F.b, fontSize: 11 },
  bubble: { position: "absolute", bottom: -18, paddingHorizontal: S.md, paddingVertical: 6, borderRadius: R.pill },
  bubbleText: { fontFamily: F.k, fontSize: 13 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: S.sm },
  tag: { paddingHorizontal: S.md, paddingVertical: 6, borderRadius: R.pill },
  tagText: { fontFamily: F.x, fontSize: 12 },
  qCard: { padding: S.xl, borderRadius: R.lg, borderWidth: 2, borderBottomWidth: 6, minHeight: 110, justifyContent: "center" },
  qText: { fontFamily: F.k, fontSize: 19, lineHeight: 26, textAlign: "center" },
  opt: { minHeight: 54, borderRadius: R.md, borderWidth: 2, borderBottomWidth: 4, paddingHorizontal: S.lg, paddingVertical: S.sm, flexDirection: "row", alignItems: "center", gap: S.sm },
  optText: { fontFamily: F.b, fontSize: 16, flex: 1 },
  learn: { padding: S.lg, borderRadius: R.lg, gap: S.xs },
  emotes: { flexDirection: "row", flexWrap: "wrap", gap: S.sm, justifyContent: "center" },
  emote: { paddingHorizontal: S.md, height: 40, borderRadius: R.pill, justifyContent: "center" },
  endHero: { alignItems: "center", gap: S.md, padding: S.xl, borderBottomLeftRadius: R.lg, borderBottomRightRadius: R.lg },
  reward: { paddingHorizontal: S.lg, paddingVertical: S.md, borderRadius: R.md },
  review: { padding: S.md, borderRadius: R.md, borderLeftWidth: 5, gap: 4 },
  reviewQ: { fontFamily: F.x, fontSize: 15 },
});
