import Ionicons from "@react-native-vector-icons/ionicons";
import { useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { G, Path, Text as SvgText } from "react-native-svg";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { QuizQuestion } from "@/src/components/QuizQuestion";
import { Btn } from "@/src/components/ui";
import { CATEGORIES, catColor, haptic, type Question } from "@/src/game";
import { F, R, S, useTheme } from "@/src/theme";

const SEGS = [...CATEGORIES.map((c) => ({ id: c.id as string, label: c.short })), { id: "coroa", label: "Coroa" }];
const A = 360 / SEGS.length;
const SIZE = 290, C = SIZE / 2, RAD = C - 6;

function wedge(i: number) {
  const a0 = ((i * A - 90) * Math.PI) / 180, a1 = (((i + 1) * A - 90) * Math.PI) / 180;
  return `M${C},${C} L${C + RAD * Math.cos(a0)},${C + RAD * Math.sin(a0)} A${RAD},${RAD} 0 0 1 ${C + RAD * Math.cos(a1)},${C + RAD * Math.sin(a1)} Z`;
}

export default function Roleta() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, setUser, toast } = useAuth();
  const rot = useSharedValue(0);
  const [spinning, setSpinning] = useState(false);
  const [phase, setPhase] = useState<"spin" | "pick" | "question">("spin");
  const [q, setQ] = useState<Question | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [crown, setCrown] = useState(false);
  const [landed, setLanded] = useState<string | null>(null);
  const spinTicket = useRef<{ spin_id: string; segment: string } | null>(null);
  const session = useRef<{ session_id: string } | null>(null);
  const last = useRef<{ question_id: string; selected_index: number; time_taken: number } | null>(null);
  const wheelStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${rot.value}deg` }] }));

  async function loadQuestion(category: string, isCrown: boolean, spinId?: string) {
    try {
      const g = await api("/game/start", { body: { mode: "roleta", category, crown: isCrown, spin_id: spinId } });
      session.current = { session_id: g.session_id };
      setSessionId(g.session_id);
      last.current = null;
      setQ(g.questions[0]); setCrown(isCrown); setPhase("question");
    } catch (e: any) { toast(e.message, "err"); setPhase("spin"); }
  }

  function onLanded(k: number) {
    setSpinning(false);
    haptic("heavy");
    const seg = SEGS[k];
    setLanded(seg.id);
    const ticket = spinTicket.current;
    if (seg.id === "coroa" || (user?.crown_meter ?? 0) >= 3) setPhase("pick");
    else setTimeout(() => loadQuestion(seg.id, false, ticket?.spin_id), 700);
  }

  async function spin() {
    if (spinning) return;
    setSpinning(true); setLanded(null);
    haptic();
    try {
      spinTicket.current = await api("/roleta/spin", { body: {} });
    } catch (e: any) {
      setSpinning(false);
      toast(e.message, "err");
      return;
    }
    const k = SEGS.findIndex((seg) => seg.id === spinTicket.current?.segment);
    if (k < 0) { setSpinning(false); toast("Resultado da roleta inválido.", "err"); return; }
    const cur = rot.value;
    const target = cur + 360 * 5 + ((((-(k + 0.5) * A - cur) % 360) + 360) % 360);
    rot.value = withTiming(target, { duration: 3200, easing: Easing.out(Easing.cubic) }, (f) => { if (f) runOnJS(onLanded)(k); });
  }

  async function afterQuestion() {
    if (!q || !session.current || !last.current) return;
    try {
      const r = await api("/game/finish", { body: { session_id: session.current.session_id, answers: [last.current] } });
      setUser(r.user);
      if (r.badge) { haptic("success"); toast(`Você conquistou o personagem ${r.badge}!`); }
      else if (crown && r.answers[0]?.correct) toast("Você já tinha esse personagem. +XP!");
    } catch (e: any) { toast(e.message, "err"); }
    setQ(null); setPhase("spin");
  }

  const meter = user?.crown_meter ?? 0;
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[st.head, { paddingTop: insets.top + S.sm }]}>
        <Pressable testID="roleta-back-button" onPress={() => router.back()} hitSlop={12} style={[st.close, { backgroundColor: colors.surfaceTertiary }]}>
          <Ionicons name="arrow-back" size={22} color={colors.onSurfaceTertiary} />
        </Pressable>
        <Text style={[st.title, { color: colors.onSurface }]}>Modo Roleta</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: insets.bottom + S.xl }}>
        <View testID="crown-meter" style={[st.meter, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
          <Ionicons name="ribbon" size={24} color={colors.gold} />
          <Text style={[st.meterText, { color: colors.onSurface }]}>Medidor da Coroa</Text>
          {[0, 1, 2].map((i) => <View key={i} style={[st.meterSeg, { backgroundColor: i < meter ? colors.gold : colors.surfaceTertiary }]} />)}
        </View>
        {phase === "question" && q ? (
          <>
            {crown && <Text testID="crown-question-label" style={[st.crownLabel, { color: colors.goldDeep }]}>Pergunta da Coroa! Acerte para ganhar o personagem.</Text>}
            <QuizQuestion q={q} index={0} total={1} timeLimit={20} sessionId={sessionId} nextLabel="Girar de novo"
              onAnswered={async (selected_index, time_taken) => {
                const r = await api("/game/answer", {
                  body: { session_id: session.current?.session_id, question_id: q.id, selected_index, time_taken },
                });
                last.current = { question_id: q.id, selected_index: r.selected_index, time_taken: r.time_taken };
                return r;
              }} onNext={afterQuestion} />
          </>
        ) : phase === "pick" ? (
          <View testID="crown-pick" style={{ gap: S.md }}>
            <Text style={[st.title, { color: colors.onSurface, textAlign: "center" }]}>Desafio da Coroa</Text>
            <Text style={[st.sub, { color: colors.muted, textAlign: "center" }]}>Escolha o personagem que deseja conquistar:</Text>
            {CATEGORIES.map((c) => {
              const has = user?.badges.includes(c.badge);
              return (
                <Pressable key={c.id} testID={`crown-pick-${c.id}`} onPress={() => loadQuestion(c.id, true,
                  spinTicket.current?.segment === "coroa" ? spinTicket.current.spin_id : undefined)}
                  style={[st.pick, { backgroundColor: catColor(colors, c.id), opacity: has ? 0.55 : 1 }]}>
                  <Ionicons name={has ? "checkmark-circle" : "ribbon"} size={22} color={colors.onBrandPrimary} />
                  <Text style={[st.pickText, { color: colors.onBrandPrimary }]}>{c.badge} · {c.name}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={{ alignItems: "center", gap: S.lg }}>
            <View style={{ width: SIZE, height: SIZE + 20, alignItems: "center" }}>
              <View style={[st.pointer, { borderTopColor: colors.gold }]} />
              <Animated.View testID="roleta-wheel" style={[{ width: SIZE, height: SIZE }, wheelStyle]}>
                <Svg width={SIZE} height={SIZE}>
                  {SEGS.map((sg, i) => {
                    const mid = ((i + 0.5) * A - 90) * (Math.PI / 180);
                    const tx = C + RAD * 0.64 * Math.cos(mid), ty = C + RAD * 0.64 * Math.sin(mid);
                    return (
                      <G key={sg.id}>
                        <Path d={wedge(i)} fill={catColor(colors, sg.id)} stroke={colors.surfaceSecondary} strokeWidth={3} />
                        <SvgText x={tx} y={ty} fill={colors.onBrandPrimary} fontSize={13} fontWeight="bold" textAnchor="middle"
                          transform={`rotate(${(i + 0.5) * A}, ${tx}, ${ty})`}>{sg.label}</SvgText>
                      </G>
                    );
                  })}
                </Svg>
              </Animated.View>
              <View style={[st.hub, { backgroundColor: colors.brand, borderColor: colors.gold, top: 20 + C - 30 }]}>
                <Ionicons name="book" size={26} color={colors.gold} />
              </View>
            </View>
            {landed && <Text testID="roleta-landed" style={[st.sub, { color: colors.onSurface }]}>
              Caiu em: {SEGS.find((x) => x.id === landed)?.label}</Text>}
            <Btn testID="spin-button" variant="gold" icon="sync" title={spinning ? "Girando..." : "Girar Roleta"} disabled={spinning} onPress={spin} style={{ alignSelf: "stretch" }} />
            <Text style={[st.sub, { color: colors.muted, textAlign: "center" }]}>Acerte 3 perguntas para encher a coroa e conquistar um personagem bíblico. Caindo na Coroa, você escolhe direto!</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.lg },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: F.k, fontSize: 22 },
  sub: { fontFamily: F.b, fontSize: 14 },
  meter: { flexDirection: "row", alignItems: "center", gap: S.sm, padding: S.md, borderRadius: R.md, borderWidth: 1.5 },
  meterText: { fontFamily: F.x, fontSize: 14, flex: 1 },
  meterSeg: { width: 28, height: 12, borderRadius: 6 },
  crownLabel: { fontFamily: F.k, fontSize: 15, textAlign: "center" },
  pick: { flexDirection: "row", alignItems: "center", gap: S.md, padding: S.lg, borderRadius: R.md, minHeight: 52 },
  pickText: { fontFamily: F.k, fontSize: 15 },
  pointer: { width: 0, height: 0, borderLeftWidth: 14, borderRightWidth: 14, borderTopWidth: 24, borderLeftColor: "transparent", borderRightColor: "transparent", marginBottom: -4, zIndex: 2 },
  hub: { position: "absolute", width: 60, height: 60, borderRadius: 30, borderWidth: 4, alignItems: "center", justifyContent: "center" },
});
