import Ionicons from "@react-native-vector-icons/ionicons";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, FadeInUp } from "react-native-reanimated";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { ChapterModal } from "@/src/components/ChapterModal";
import { Btn, ProgressBar } from "@/src/components/ui";
import { catColor, catOf, haptic, type Question } from "@/src/game";
import { F, R, S, useTheme } from "@/src/theme";

type Props = {
  q: Question; timeLimit: number; index: number; total: number; sessionId: string; powerups?: boolean;
  onAnswered: (selectedIndex: number, timeTaken: number) => Promise<AnswerFeedback>;
  onNext: () => void; nextLabel?: string; combo?: number;
};
type AnswerFeedback = { selected_index: number; correct: boolean; correct_index: number; explanation: string; ref: string };
const REASONS = ["Resposta incorreta", "Texto confuso", "Pergunta repetida", "Erro de digitação"];

const COST = { fifty: 20, hint: 15, time: 10 };

export function QuizQuestion(props: Props) {
  return <QuizQuestionContent key={`${props.q.id}:${props.timeLimit}`} {...props} />;
}

function QuizQuestionContent({ q, timeLimit, index, total, sessionId, powerups = true, onAnswered, onNext, nextLabel = "Continuar", combo = 0 }: Props) {
  const { colors } = useTheme();
  const { user, setUser, toast } = useAuth();
  const [left, setLeft] = useState(timeLimit);
  const [picked, setPicked] = useState<number | null>(null);
  const [hidden, setHidden] = useState<number[]>([]);
  const [hint, setHint] = useState(false);
  const [maxT, setMaxT] = useState(timeLimit);
  const [reading, setReading] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const [feedback, setFeedback] = useState<AnswerFeedback | null>(null);
  const [submitError, setSubmitError] = useState(false);
  const [sending, setSending] = useState(false);
  const done = useRef(false);
  const cc = catColor(colors, q.category);

  useEffect(() => {
    if (picked !== null) return;
    const t = setInterval(() => setLeft((l) => Math.max(0, l - 0.1)), 100);
    return () => clearInterval(t);
  }, [picked, q.id]);

  useEffect(() => {
    if (left <= 0 && picked === null && !done.current) answer(-1);
  }, [left]); // eslint-disable-line react-hooks/exhaustive-deps

  function answer(i: number) {
    if (done.current) return;
    done.current = true;
    setPicked(i);
    setSubmitError(false);
    setSending(true);
    onAnswered(i, Math.max(0, maxT - left)).then((result) => {
      setPicked(result.selected_index);
      setFeedback(result);
      haptic(result.correct ? "success" : "error");
    }).catch((e: any) => {
      setSubmitError(true);
      done.current = false;
      toast(e.message, "err");
    }).finally(() => setSending(false));
  }

  async function applyPower(type: "fifty" | "hint" | "time") {
    if (picked !== null || !user) return;
    const owned = user.unlimited || (user.inventory?.[type] ?? 0) > 0;
    if (!owned && user.coins < COST[type]) return toast("Moedas insuficientes. Visite a Loja!", "err");
    try {
      const r = await api<{ coins: number; inventory: any; hidden_options?: number[] }>("/powerup", {
        body: { type, session_id: sessionId, question_id: q.id },
      });
      setUser({ ...user, coins: r.coins, inventory: r.inventory });
      haptic("heavy");
      if (type === "fifty") {
        setHidden(r.hidden_options ?? []);
      } else if (type === "hint") setHint(true);
      else { setLeft((l) => l + 15); setMaxT((m) => m + 15); }
    } catch (e: any) { toast(e.message, "err"); }
  }

  const revealed = feedback !== null;
  const ok = feedback?.correct ?? false;
  const correctIndex = feedback?.correct_index;
  return (
    <View style={{ gap: S.lg }}>
      <View style={st.row}>
        <View style={[st.catTag, { backgroundColor: cc }]}>
          <Text style={[st.catText, { color: colors.onBrandPrimary }]}>{catOf(q.category).name}</Text>
        </View>
        {combo >= 2 && (
          <Animated.View key={combo} entering={FadeInUp} testID="combo-badge" style={[st.combo, { backgroundColor: colors.gold }]}>
            <Ionicons name="flame" size={14} color={colors.onBrandSecondary} />
            <Text style={[st.catText, { color: colors.onBrandSecondary }]}>Combo {combo}x</Text>
          </Animated.View>
        )}
        <Text testID="question-counter" style={[st.counter, { color: colors.muted }]}>{index + 1}/{total}</Text>
      </View>
      <View style={{ gap: S.xs }}>
        <ProgressBar testID="question-timer-bar" value={left / maxT} color={left < 5 ? colors.error : colors.gold} height={12} />
        <Text testID="question-timer" style={[st.timer, { color: left < 5 ? colors.error : colors.muted }]}>{Math.ceil(left)}s</Text>
      </View>
      <Animated.View key={q.id} entering={FadeInUp.duration(300)} style={[st.qCard, { backgroundColor: colors.surfaceSecondary, borderColor: cc }]}>
        <Text testID="question-text" style={[st.qText, { color: colors.onSurface }]}>{q.text}</Text>
        {hint && <Text testID="hint-text" style={[st.hint, { color: colors.brandPrimary }]}>Pergaminho: {q.ref.split(":")[0]}</Text>}
      </Animated.View>
      <View style={{ gap: S.md }}>
        {q.options.map((o, i) => {
          if (hidden.includes(i)) return <View key={i} style={[st.opt, { opacity: 0.15, borderColor: colors.border }]} />;
          const isC = revealed && i === correctIndex;
          const isW = revealed && i === picked && !ok;
          return (
            <Animated.View key={`${q.id}-${i}`} entering={FadeInDown.delay(i * 60)}>
              <Pressable testID={`option-${i}`} disabled={revealed} onPress={() => answer(i)}
                style={[st.opt, { backgroundColor: isC ? colors.success : isW ? colors.error : colors.surfaceSecondary,
                  borderColor: isC ? colors.success : isW ? colors.error : colors.border }]}>
                <Text style={[st.optText, { color: isC || isW ? colors.onSuccess : colors.onSurface }]}>{o}</Text>
                {isC && <Ionicons name="checkmark-circle" size={22} color={colors.onSuccess} />}
                {isW && <Ionicons name="close-circle" size={22} color={colors.onError} />}
              </Pressable>
            </Animated.View>
          );
        })}
      </View>
      {powerups && !revealed && (
        <View style={st.row}>
          {([["fifty", "cut", "50/50"], ["hint", "document-text", "Dica"], ["time", "time", "+15s"]] as const).map(([k, ic, label]) => (
            <Pressable key={k} testID={`powerup-${k}`} onPress={() => applyPower(k)}
              style={[st.power, { backgroundColor: colors.surfaceTertiary }]}>
              <Ionicons name={ic as any} size={18} color={colors.brandPrimary} />
              <Text style={[st.powerText, { color: colors.onSurfaceTertiary }]}>{label}</Text>
              <Text style={[st.powerCost, { color: colors.goldDeep }]}>
                {user?.unlimited ? "∞" : (user?.inventory?.[k] ?? 0) > 0 ? `x${user?.inventory?.[k]}` : COST[k]}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {submitError && picked !== null && (
        <View style={{ gap: S.sm }}>
          <Text style={[st.learnText, { color: colors.error }]}>Não foi possível registrar sua resposta.</Text>
          <Btn testID="retry-answer-button" small title="Tentar novamente" loading={sending} onPress={() => answer(picked)} />
        </View>
      )}
      {revealed && (
        <Animated.View entering={FadeInDown} testID="learning-card"
          style={[st.learn, { backgroundColor: ok ? colors.successSoft : colors.errorSoft }]}>
          <View style={st.row}>
            <Text testID="answer-feedback" style={[st.learnTitle, { color: ok ? colors.success : colors.error }]}>
              {ok ? "Resposta certa!" : picked === -1 ? "Tempo esgotado!" : "Não foi dessa vez"}
            </Text>
            {!reported && (
              <Pressable testID="report-question-button" hitSlop={12} onPress={() => setReporting((r) => !r)}>
                <Ionicons name="flag-outline" size={20} color={colors.muted} />
              </Pressable>
            )}
          </View>
          {reporting && (
            <View testID="report-reasons" style={{ flexDirection: "row", flexWrap: "wrap", gap: S.sm }}>
              {REASONS.map((r) => (
                <Pressable key={r} testID={`report-reason-${r}`} style={[st.reason, { borderColor: colors.borderStrong }]}
                  onPress={async () => {
                    try { await api("/questions/report", { body: { qid: q.id, reason: r } }); toast("Obrigado! Vamos revisar esta pergunta."); setReported(true); setReporting(false); }
                    catch (e: any) { toast(e.message, "err"); }
                  }}>
                  <Text style={[st.powerText, { color: colors.onSurface }]}>{r}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <Text style={[st.learnText, { color: colors.onSurface }]}>{feedback.explanation}</Text>
          <Text testID="learning-ref" style={[st.ref, { color: colors.brandPrimary }]}>{feedback.ref}</Text>
          <View style={{ flexDirection: "row", gap: S.sm }}>
            <Btn testID="read-chapter-button" small variant="ghost" icon="book" title="Ler Capítulo" onPress={() => setReading(q.ref)} style={{ flex: 1 }} />
            <Btn testID="next-question-button" small title={nextLabel} onPress={onNext} style={{ flex: 1 }} />
          </View>
        </Animated.View>
      )}
      <ChapterModal refText={reading} onClose={() => setReading(null)} />
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: S.sm },
  catTag: { paddingHorizontal: S.md, paddingVertical: 6, borderRadius: R.pill },
  catText: { fontFamily: F.x, fontSize: 12 },
  counter: { fontFamily: F.x, fontSize: 14 },
  timer: { fontFamily: F.x, fontSize: 12, alignSelf: "flex-end" },
  qCard: { padding: S.xl, borderRadius: R.lg, borderWidth: 2, borderBottomWidth: 6, minHeight: 120, justifyContent: "center", gap: S.sm },
  qText: { fontFamily: F.k, fontSize: 20, lineHeight: 27, textAlign: "center" },
  hint: { fontFamily: F.x, fontSize: 14, textAlign: "center" },
  opt: { minHeight: 56, borderRadius: R.md, borderWidth: 2, borderBottomWidth: 4, paddingHorizontal: S.lg, paddingVertical: S.md,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: S.sm },
  optText: { fontFamily: F.b, fontSize: 16, flex: 1 },
  power: { flex: 1, height: 48, borderRadius: R.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  powerText: { fontFamily: F.x, fontSize: 13 },
  powerCost: { fontFamily: F.k, fontSize: 11 },
  learn: { padding: S.lg, borderRadius: R.lg, gap: S.sm },
  learnTitle: { fontFamily: F.k, fontSize: 18 },
  learnText: { fontFamily: F.b, fontSize: 15, lineHeight: 21 },
  ref: { fontFamily: F.k, fontSize: 15 },
  combo: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: S.md, paddingVertical: 6, borderRadius: R.pill },
  reason: { borderWidth: 1.5, borderRadius: R.pill, paddingHorizontal: S.md, height: 36, justifyContent: "center" },
});
