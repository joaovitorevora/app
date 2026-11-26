import Ionicons from "@react-native-vector-icons/ionicons";
import { Redirect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Avatar, Btn, Input } from "@/src/components/ui";
import type { User } from "@/src/game";
import { F, R, S, useTheme } from "@/src/theme";

type Tab = "painel" | "usuarios" | "reportadas";
type AUser = User & { unlocked_books: number[] };
type Rep = { id: string; qid: string; reason: string; created_at: string;
  question: { id: string; text: string; correct: string; wrong: string[]; ref: string; explanation: string } | null };

export default function Admin() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, toast } = useAuth();
  const [tab, setTab] = useState<Tab>("painel");
  if (user?.role !== "admin") return <Redirect href="/(tabs)/perfil" />;
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[st.head, { paddingTop: insets.top + S.sm }]}>
        <Pressable testID="admin-back-button" onPress={() => router.back()} hitSlop={12} style={[st.close, { backgroundColor: colors.surfaceTertiary }]}>
          <Ionicons name="arrow-back" size={22} color={colors.onSurfaceTertiary} />
        </Pressable>
        <Text style={[st.title, { color: colors.onSurface }]}>Painel Admin</Text>
      </View>
      <View style={{ height: 56 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm, paddingHorizontal: S.lg, alignItems: "center" }}>
          {([["painel", "Painel"], ["usuarios", "Usuários"], ["reportadas", "Perguntas Reportadas"]] as const).map(([k, l]) => (
            <Pressable key={k} testID={`admin-tab-${k}`} onPress={() => setTab(k)}
              style={[st.chip, { backgroundColor: tab === k ? colors.brandPrimary : colors.surfaceSecondary, borderColor: tab === k ? colors.brandPrimary : colors.border }]}>
              <Text style={[st.chipText, { color: tab === k ? colors.onBrandPrimary : colors.onSurface }]}>{l}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      {tab === "painel" ? <Panel toast={toast} bottom={insets.bottom} /> : tab === "usuarios" ? <Users toast={toast} bottom={insets.bottom} /> : <Reports toast={toast} bottom={insets.bottom} />}
    </View>
  );
}

function Panel({ toast, bottom }: { toast: (m: string, k?: "ok" | "err") => void; bottom: number }) {
  const { colors } = useTheme();
  const [stats, setStats] = useState<Record<string, number> | null>(null);
  const [promos, setPromos] = useState<any[]>([]);
  const [ann, setAnn] = useState("");
  const [kind, setKind] = useState<"vip_days" | "coins">("vip_days");
  const [value, setValue] = useState("7");
  const [code, setCode] = useState("");
  const [book, setBook] = useState("1");
  const [busy, setBusy] = useState("");
  const load = useCallback(() => {
    api("/admin/stats").then(setStats).catch((e) => toast(e.message, "err"));
    api("/admin/promos").then(setPromos).catch(() => {});
    api("/announcement").then((a) => setAnn(a.text ?? "")).catch(() => {});
  }, [toast]);
  useEffect(load, [load]);
  const run = async (k: string, fn: () => Promise<void>) => { setBusy(k); try { await fn(); } catch (e: any) { toast(e.message, "err"); } finally { setBusy(""); } };
  const KPIS = [["total_users", "Usuários", "people"], ["dau", "Ativos hoje", "pulse"], ["active_rooms", "Salas 1v1 ativas", "flash"],
    ["total_questions", "Perguntas", "help-circle"], ["vips", "VIPs", "diamond"], ["open_reports", "Reports abertos", "flag"]] as const;
  return (
    <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: bottom + S.xl }}>
      <View style={st.grid}>
        {KPIS.map(([k, l, ic]) => (
          <View key={k} testID={`kpi-${k}`} style={[st.kpi, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
            <Ionicons name={ic as any} size={20} color={colors.brandPrimary} />
            <Text style={[st.kpiVal, { color: colors.onSurface }]}>{stats ? stats[k] : "–"}</Text>
            <Text style={[st.small, { color: colors.muted }]}>{l}</Text>
          </View>
        ))}
      </View>
      <Text style={[st.section, { color: colors.onSurface }]}>Banner de anúncio global</Text>
      <Input testID="announcement-input" icon="megaphone" placeholder="Ex.: Novo desafio de Páscoa!" value={ann} onChangeText={setAnn} />
      <View style={{ flexDirection: "row", gap: S.sm }}>
        <Btn testID="announcement-save-button" small title="Publicar" loading={busy === "ann"} style={{ flex: 1 }}
          onPress={() => run("ann", async () => { await api("/admin/announcement", { body: { text: ann, active: true } }); toast("Banner publicado!"); })} />
        <Btn testID="announcement-clear-button" small variant="ghost" title="Remover" style={{ flex: 1 }}
          onPress={() => run("ann", async () => { await api("/admin/announcement", { body: { text: "", active: false } }); setAnn(""); toast("Banner removido."); })} />
      </View>
      <Text style={[st.section, { color: colors.onSurface }]}>Gerador de código promocional</Text>
      <View style={{ flexDirection: "row", gap: S.sm }}>
        {([["vip_days", "Dias VIP"], ["coins", "Moedas"]] as const).map(([k, l]) => (
          <Pressable key={k} testID={`promo-kind-${k}`} onPress={() => setKind(k)}
            style={[st.chip, { backgroundColor: kind === k ? colors.brandPrimary : colors.surfaceSecondary, borderColor: colors.border }]}>
            <Text style={[st.chipText, { color: kind === k ? colors.onBrandPrimary : colors.onSurface }]}>{l}</Text>
          </Pressable>
        ))}
      </View>
      <Input testID="promo-value-input" icon="calculator" keyboardType="number-pad" placeholder="Valor" value={value} onChangeText={setValue} />
      <Input testID="promo-code-custom-input" icon="pricetag" autoCapitalize="characters" placeholder="Código (opcional, ex.: VIP7DIAS)" value={code} onChangeText={setCode} />
      <Btn testID="promo-create-button" variant="gold" title="Gerar código" loading={busy === "promo"}
        onPress={() => run("promo", async () => {
          const p = await api("/admin/promos", { body: { kind, value: Number(value) || 1, code: code.trim() || undefined } });
          toast(`Código criado: ${p.code}`); setCode(""); load();
        })} />
      {promos.map((p) => (
        <Text key={p.code} testID={`promo-row-${p.code}`} style={[st.small, { color: colors.onSurface }]}>
          {p.code} · {p.kind === "vip_days" ? `${p.value} dias VIP` : `${p.value} moedas`} · {p.uses}/{p.max_uses} usos
        </Text>
      ))}
      <Text style={[st.section, { color: colors.onSurface }]}>Gerar +20 perguntas via API bíblica</Text>
      <Text style={[st.small, { color: colors.muted }]}>Número do livro (1 = Gênesis ... 66 = Apocalipse)</Text>
      <Input testID="generate-book-input" icon="book" keyboardType="number-pad" value={book} onChangeText={setBook} />
      <Btn testID="generate-questions-button" icon="sparkles" title="Gerar +20 Perguntas" loading={busy === "gen"}
        onPress={() => run("gen", async () => {
          const n = Math.min(66, Math.max(1, Number(book) || 1)) - 1;
          const r = await api(`/admin/books/${n}/generate`, { method: "POST" });
          toast(`${r.generated} perguntas geradas para ${r.book} (total: ${r.total_book_questions})`); load();
        })} />
    </KeyboardAwareScrollView>
  );
}

function Users({ toast, bottom }: { toast: (m: string, k?: "ok" | "err") => void; bottom: number }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<AUser[]>([]);
  const [sel, setSel] = useState<AUser | null>(null);
  const [form, setForm] = useState({ coins: "", hearts: "", xp: "", books: "" });
  const search = useCallback((text: string) => { api(`/admin/users?q=${encodeURIComponent(text)}`).then(setRows).catch((e) => toast(e.message, "err")); }, [toast]);
  useEffect(() => { const t = setTimeout(() => search(q), 300); return () => clearTimeout(t); }, [q, search]);
  const open = (u: AUser) => { setSel(u); setForm({ coins: String(u.coins), hearts: String(u.hearts), xp: String(u.xp), books: u.unlocked_books.map((b) => b + 1).join(", ") }); };
  const patch = async (body: any) => {
    try { const u = await api(`/admin/users/${sel!.id}`, { method: "PATCH", body }); setSel(u); setRows((r) => r.map((x) => (x.id === u.id ? u : x))); toast("Usuário atualizado."); }
    catch (e: any) { toast(e.message, "err"); }
  };
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: S.lg }}><Input testID="admin-user-search" icon="search" placeholder="Buscar por nome ou e-mail" value={q} onChangeText={setQ} autoCapitalize="none" /></View>
      <FlatList data={rows} keyExtractor={(u) => u.id} contentContainerStyle={{ padding: S.lg, gap: S.sm, paddingBottom: bottom + S.xl }}
        renderItem={({ item: u }) => (
          <Pressable testID={`admin-user-row-${u.id}`} onPress={() => open(u)} style={[st.row, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
            <Avatar id={u.avatar} size={40} vip={u.vip} />
            <View style={{ flex: 1 }}>
              <Text style={[st.sub, { color: colors.onSurface }]} numberOfLines={1}>{u.username}{u.role === "admin" ? " · admin" : ""}</Text>
              <Text style={[st.small, { color: colors.muted }]} numberOfLines={1}>{u.email ?? "convidado"} · Nv {u.level} · {u.coins} moedas</Text>
            </View>
            {u.unlimited && <Ionicons name="infinite" size={20} color={colors.gold} />}
          </Pressable>
        )} />
      <Modal visible={!!sel} transparent animationType="slide" onRequestClose={() => setSel(null)}>
        <View style={st.backdrop}>
          <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: "flex-end" }}>
            {sel && (
              <View testID="admin-user-modal" style={[st.sheet, { backgroundColor: colors.surfaceSecondary, paddingBottom: insets.bottom + S.lg }]}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: S.md }}>
                  <Avatar id={sel.avatar} size={52} vip={sel.vip} />
                  <View style={{ flex: 1 }}>
                    <Text style={[st.section, { color: colors.onSurface }]}>{sel.username}</Text>
                    <Text style={[st.small, { color: colors.muted }]}>{sel.email ?? "convidado"} · {sel.answered} respostas · {sel.accuracy}% precisão</Text>
                  </View>
                </View>
                {([["unlimited_resources", "Recursos Ilimitados", sel.unlimited], ["vip", "Status VIP (30 dias)", sel.vip], ["role", "Administrador", sel.role === "admin"]] as const).map(([k, l, v]) => (
                  <View key={k} style={[st.row, { borderColor: colors.border }]}>
                    <Text style={[st.sub, { color: colors.onSurface, flex: 1 }]}>{l}</Text>
                    <Switch testID={`admin-switch-${k}`} value={v} trackColor={{ true: colors.brandPrimary, false: colors.borderStrong }}
                      onValueChange={(nv) => patch(k === "role" ? { role: nv ? "admin" : "user" } : { [k]: nv })} />
                  </View>
                ))}
                <View style={{ flexDirection: "row", gap: S.sm }}>
                  <View style={{ flex: 1 }}><Input testID="admin-coins-input" icon="logo-bitcoin" keyboardType="number-pad" value={form.coins} onChangeText={(t) => setForm({ ...form, coins: t })} /></View>
                  <View style={{ flex: 1 }}><Input testID="admin-hearts-input" icon="heart" keyboardType="number-pad" value={form.hearts} onChangeText={(t) => setForm({ ...form, hearts: t })} /></View>
                </View>
                <Input testID="admin-xp-input" icon="sparkles" keyboardType="number-pad" value={form.xp} onChangeText={(t) => setForm({ ...form, xp: t })} />
                <Input testID="admin-books-input" icon="book" placeholder="Livros desbloqueados (ex.: 2, 5, 40)" value={form.books} onChangeText={(t) => setForm({ ...form, books: t })} />
                <Btn testID="admin-save-user-button" title="Salvar alterações" onPress={() => patch({
                  coins: Number(form.coins) || 0, hearts: Number(form.hearts) || 0, xp: Number(form.xp) || 0,
                  unlocked_books: form.books.split(",").map((s) => Number(s.trim()) - 1).filter((n) => n >= 0 && n < 66),
                })} />
                <Btn testID="admin-close-user-button" variant="ghost" title="Fechar" onPress={() => setSel(null)} />
              </View>
            )}
          </KeyboardAwareScrollView>
        </View>
      </Modal>
    </View>
  );
}

function Reports({ toast, bottom }: { toast: (m: string, k?: "ok" | "err") => void; bottom: number }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<Rep[] | null>(null);
  const [edit, setEdit] = useState<Rep | null>(null);
  const [f, setF] = useState({ text: "", correct: "", w0: "", w1: "", w2: "", explanation: "" });
  const load = useCallback(() => { api("/admin/reports").then(setRows).catch((e) => toast(e.message, "err")); }, [toast]);
  useEffect(load, [load]);
  const act = async (fn: () => Promise<any>, msg: string) => { try { await fn(); toast(msg); load(); } catch (e: any) { toast(e.message, "err"); } };
  return (
    <View style={{ flex: 1 }}>
      <FlatList data={rows ?? []} keyExtractor={(r) => r.id} contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: bottom + S.xl }}
        ListEmptyComponent={<Text testID="reports-empty" style={[st.sub, { color: colors.muted, textAlign: "center" }]}>{rows ? "Nenhuma pergunta reportada." : "Carregando..."}</Text>}
        renderItem={({ item: r }) => (
          <View testID={`report-row-${r.id}`} style={[st.card, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
            <Text style={[st.tag, { color: colors.error }]}>{r.reason}</Text>
            <Text style={[st.sub, { color: colors.onSurface }]}>{r.question?.text ?? "(pergunta removida)"}</Text>
            {r.question && <Text style={[st.small, { color: colors.success }]}>Resposta: {r.question.correct} · {r.question.ref}</Text>}
            <View style={{ flexDirection: "row", gap: S.sm }}>
              <Btn testID={`report-edit-${r.id}`} small title="Editar" style={{ flex: 1 }} disabled={!r.question}
                onPress={() => { const q = r.question!; setF({ text: q.text, correct: q.correct, w0: q.wrong[0], w1: q.wrong[1], w2: q.wrong[2], explanation: q.explanation }); setEdit(r); }} />
              <Btn testID={`report-ignore-${r.id}`} small variant="ghost" title="Ignorar" style={{ flex: 1 }} onPress={() => act(() => api(`/admin/reports/${r.id}/ignore`, { method: "POST" }), "Report ignorado.")} />
              <Btn testID={`report-delete-${r.id}`} small variant="danger" title="Excluir" style={{ flex: 1 }} onPress={() => act(() => api(`/admin/questions/${r.qid}`, { method: "DELETE" }), "Pergunta excluída.")} />
            </View>
          </View>
        )} />
      <Modal visible={!!edit} transparent animationType="slide" onRequestClose={() => setEdit(null)}>
        <View style={st.backdrop}>
          <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: "flex-end" }}>
            <View testID="edit-question-modal" style={[st.sheet, { backgroundColor: colors.surfaceSecondary, paddingBottom: insets.bottom + S.lg }]}>
              <Text style={[st.section, { color: colors.onSurface }]}>Editar pergunta</Text>
              <Input testID="edit-q-text" multiline value={f.text} onChangeText={(t) => setF({ ...f, text: t })} placeholder="Pergunta" />
              <Input testID="edit-q-correct" icon="checkmark-circle" value={f.correct} onChangeText={(t) => setF({ ...f, correct: t })} placeholder="Resposta correta" />
              {(["w0", "w1", "w2"] as const).map((k) => <Input key={k} testID={`edit-q-${k}`} icon="close-circle" value={f[k]} onChangeText={(t) => setF({ ...f, [k]: t })} placeholder="Alternativa errada" />)}
              <Input testID="edit-q-explanation" value={f.explanation} onChangeText={(t) => setF({ ...f, explanation: t })} placeholder="Explicação" />
              <Btn testID="edit-q-save" title="Salvar" onPress={() => act(async () => {
                await api(`/admin/questions/${edit!.qid}`, { method: "PUT", body: { text: f.text, correct: f.correct, wrong: [f.w0, f.w1, f.w2], explanation: f.explanation } });
                setEdit(null);
              }, "Pergunta atualizada.")} />
              <Btn testID="edit-q-cancel" variant="ghost" title="Cancelar" onPress={() => setEdit(null)} />
            </View>
          </KeyboardAwareScrollView>
        </View>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.lg },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: F.k, fontSize: 22 },
  chip: { height: 36, paddingHorizontal: S.lg, borderRadius: R.pill, borderWidth: 1.5, justifyContent: "center", flexShrink: 0 },
  chipText: { fontFamily: F.x, fontSize: 14 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: S.sm },
  kpi: { width: "31.5%", padding: S.md, borderRadius: R.md, borderWidth: 1.5, alignItems: "center", gap: 2 },
  kpiVal: { fontFamily: F.k, fontSize: 20 },
  section: { fontFamily: F.k, fontSize: 17, marginTop: S.sm },
  sub: { fontFamily: F.x, fontSize: 15 },
  small: { fontFamily: F.b, fontSize: 12 },
  tag: { fontFamily: F.k, fontSize: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: S.md, padding: S.md, borderRadius: R.md, borderWidth: 1.5 },
  card: { padding: S.lg, borderRadius: R.md, borderWidth: 1.5, gap: S.sm },
  backdrop: { flex: 1, backgroundColor: "rgba(15,12,42,0.55)" },
  sheet: { borderTopLeftRadius: R.lg, borderTopRightRadius: R.lg, padding: S.xl, gap: S.md },
});
