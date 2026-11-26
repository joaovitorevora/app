import Ionicons from "@react-native-vector-icons/ionicons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { RewardedAdModal, type AdReward } from "@/src/components/RewardedAd";
import { Avatar, Btn, Input, Loading } from "@/src/components/ui";
import { haptic } from "@/src/game";
import { F, R, S, useTheme } from "@/src/theme";

type Product = { id: string; title: string; price: string; kind: "vip" | "coins"; coins?: number; days?: number; tag?: string };
type Item = { id: string; title: string; cost: number; inv?: string; qty?: number; avatar?: string };
const VIP_PERKS = ["Vidas ilimitadas", "Zero anúncios", "2x XP e 2x moedas em fases e duelos", "Moldura dourada e selo VIP", "Avatares premium liberados"];

export default function Store() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, setUser, toast } = useAuth();
  const [data, setData] = useState<{ products: Product[]; items: Item[]; provider: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [ad, setAd] = useState<AdReward | null>(null);

  useEffect(() => { api("/store").then(setData).catch((e) => toast(e.message, "err")); }, [toast]);
  if (!data || !user) return <Loading testID="store-loading" />;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); haptic("success"); } catch (e: any) { toast(e.message, "err"); } finally { setBusy(null); }
  };
  const buy = (p: Product) => run(p.id, async () => {
    const r = await api("/store/purchase", { body: { product_id: p.id } });
    setUser(r.user);
    toast(p.kind === "vip" ? "Bem-vindo ao Passe Discípulo VIP!" : `+${p.coins} moedas adicionadas!`);
  });
  const buyItem = (it: Item) => run(it.id, async () => { setUser(await api("/store/buy-item", { body: { item_id: it.id } })); toast(`${it.title} comprado!`); });
  const redeem = () => run("promo", async () => { const r = await api("/promo/redeem", { body: { code } }); setUser(r.user); toast(r.message); setCode(""); });

  const vipProducts = data.products.filter((p) => p.kind === "vip");
  const coinProducts = data.products.filter((p) => p.kind === "coins");
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[st.head, { paddingTop: insets.top + S.sm }]}>
        <Pressable testID="store-back-button" onPress={() => router.back()} hitSlop={12} style={[st.close, { backgroundColor: colors.surfaceTertiary }]}>
          <Ionicons name="arrow-back" size={22} color={colors.onSurfaceTertiary} />
        </Pressable>
        <Text style={[st.title, { color: colors.onSurface, flex: 1 }]}>Loja</Text>
        <View style={[st.balance, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
          <Ionicons name="logo-bitcoin" size={16} color={colors.gold} />
          <Text testID="store-balance" style={[st.balanceText, { color: colors.onSurface }]}>{user.unlimited ? "∞" : user.coins}</Text>
        </View>
      </View>
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: insets.bottom + S.xl }}>
        {data.provider === "mock" && (
          <Text testID="store-mock-note" style={[st.note, { color: colors.muted }]}>Modo demonstração: as compras são simuladas e nenhum valor é cobrado.</Text>
        )}
        <View testID="vip-card" style={[st.vip, { backgroundColor: colors.brand, borderColor: colors.gold }]}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: S.md }}>
            <Ionicons name="diamond" size={32} color={colors.gold} />
            <View style={{ flex: 1 }}>
              <Text style={[st.title, { color: colors.onBrand }]}>Passe Discípulo VIP</Text>
              {user.vip && <Text testID="vip-active" style={[st.small, { color: colors.gold }]}>Ativo até {new Date(user.vip_until!).toLocaleDateString("pt-BR")}</Text>}
            </View>
          </View>
          {VIP_PERKS.map((p) => (
            <View key={p} style={{ flexDirection: "row", gap: S.sm, alignItems: "center" }}>
              <Ionicons name="checkmark-circle" size={18} color={colors.gold} />
              <Text style={[st.body, { color: colors.onBrand }]}>{p}</Text>
            </View>
          ))}
          <View style={{ flexDirection: "row", gap: S.sm }}>
            {vipProducts.map((p) => (
              <Pressable key={p.id} testID={`buy-${p.id}`} disabled={!!busy} onPress={() => buy(p)}
                style={[st.vipBtn, { backgroundColor: p.days === 365 ? colors.gold : colors.surfaceSecondary }]}>
                {p.tag && <Text style={[st.tag, { color: p.days === 365 ? colors.onBrandSecondary : colors.goldDeep }]}>{p.tag}</Text>}
                <Text style={[st.sub, { color: p.days === 365 ? colors.onBrandSecondary : colors.onSurface }]}>{p.days === 365 ? "Anual" : "Mensal"}</Text>
                <Text style={[st.price, { color: p.days === 365 ? colors.onBrandSecondary : colors.brandPrimary }]}>{busy === p.id ? "..." : p.price}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <Text style={[st.section, { color: colors.onSurface }]}>Pacotes de Talentos</Text>
        {coinProducts.map((p, i) => (
          <Pressable key={p.id} testID={`buy-${p.id}`} disabled={!!busy} onPress={() => buy(p)}
            style={[st.row, { backgroundColor: colors.surfaceSecondary, borderColor: p.tag ? colors.gold : colors.border }]}>
            <View style={[st.icon, { backgroundColor: colors.gold }]}>
              <Ionicons name={(["wallet", "cube", "diamond"][i] ?? "wallet") as any} size={24} color={colors.onBrandSecondary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[st.sub, { color: colors.onSurface }]}>{p.title}</Text>
              <Text style={[st.small, { color: colors.muted }]}>{p.coins} moedas{p.tag ? ` · ${p.tag}` : ""}</Text>
            </View>
            <Text style={[st.price, { color: colors.brandPrimary }]}>{busy === p.id ? "..." : p.price}</Text>
          </Pressable>
        ))}

        {!user.vip && (
          <>
            <Text style={[st.section, { color: colors.onSurface }]}>Recompensas grátis</Text>
            <Text style={[st.small, { color: colors.muted }]}>Assista a um anúncio curto (15s). Restam {user.ads_left} hoje.</Text>
            <View style={{ flexDirection: "row", gap: S.sm }}>
              <Btn testID="store-ad-hearts" small icon="heart" title="+2 vidas" disabled={user.ads_left <= 0} onPress={() => setAd("hearts")} style={{ flex: 1 }} />
              <Btn testID="store-ad-fifty" small icon="cut" title="50/50 grátis" disabled={user.ads_left <= 0} onPress={() => setAd("fifty")} style={{ flex: 1 }} />
            </View>
          </>
        )}

        <Text style={[st.section, { color: colors.onSurface }]}>Ajudas e avatares (moedas)</Text>
        {data.items.map((it) => {
          const owned = !!it.avatar && (user.owned_avatars.includes(it.avatar) || user.vip);
          return (
            <View key={it.id} style={[st.row, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
              {it.avatar ? <Avatar id={it.avatar} size={44} ring={colors.gold} /> : (
                <View style={[st.icon, { backgroundColor: colors.surfaceTertiary }]}>
                  <Ionicons name={({ fifty: "cut", hint: "document-text", time: "time" } as any)[it.inv!]} size={22} color={colors.brandPrimary} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={[st.sub, { color: colors.onSurface }]}>{it.avatar ? "Avatar premium" : it.title}</Text>
                <Text style={[st.small, { color: colors.muted }]}>
                  {it.inv ? `Você tem: ${user.inventory?.[it.inv as "fifty"] ?? 0}` : owned ? "Disponível no seu perfil" : `${it.cost} moedas`}
                </Text>
              </View>
              <Btn testID={`buy-item-${it.id}`} small variant={owned ? "ghost" : "gold"} title={owned ? "Seu" : `${it.cost}`} icon={owned ? undefined : "logo-bitcoin"}
                disabled={owned} loading={busy === it.id} onPress={() => buyItem(it)} />
            </View>
          );
        })}

        <Text style={[st.section, { color: colors.onSurface }]}>Código promocional</Text>
        <Input testID="promo-code-input" icon="pricetag" placeholder="Ex.: VIP7DIAS" autoCapitalize="characters" value={code} onChangeText={setCode} />
        <Btn testID="promo-redeem-button" variant="ghost" title="Resgatar código" loading={busy === "promo"} disabled={!code.trim()} onPress={redeem} />
      </KeyboardAwareScrollView>
      <RewardedAdModal reward={ad} onClose={() => setAd(null)} />
    </View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.lg },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: F.k, fontSize: 22 },
  balance: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: S.md, height: 34, borderRadius: R.pill, borderWidth: 1 },
  balanceText: { fontFamily: F.k, fontSize: 14 },
  note: { fontFamily: F.b, fontSize: 12, textAlign: "center" },
  vip: { padding: S.lg, borderRadius: R.lg, borderWidth: 3, gap: S.sm },
  vipBtn: { flex: 1, borderRadius: R.md, padding: S.md, alignItems: "center", minHeight: 76, justifyContent: "center", marginTop: S.sm },
  tag: { fontFamily: F.k, fontSize: 11 },
  price: { fontFamily: F.k, fontSize: 16 },
  section: { fontFamily: F.k, fontSize: 18, marginTop: S.sm },
  sub: { fontFamily: F.k, fontSize: 15 },
  body: { fontFamily: F.b, fontSize: 14 },
  small: { fontFamily: F.b, fontSize: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: S.md, padding: S.md, borderRadius: R.md, borderWidth: 1.5 },
  icon: { width: 44, height: 44, borderRadius: R.md, alignItems: "center", justifyContent: "center" },
});
