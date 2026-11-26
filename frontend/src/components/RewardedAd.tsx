import Ionicons from "@react-native-vector-icons/ionicons";
import React, { useEffect, useState } from "react";
import { Modal, StyleSheet, Text, View } from "react-native";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Btn, ProgressBar } from "@/src/components/ui";
import { haptic } from "@/src/game";
import { F, R, S, useTheme } from "@/src/theme";

export type AdReward = "hearts" | "double_coins" | "fifty";
const LABEL: Record<AdReward, string> = { hearts: "+2 vidas", double_coins: "Dobrar moedas da fase", fifty: "1 ajuda 50/50 grátis" };
const AD_SECONDS = 15;

// Placeholder de anúncio recompensado (MOCK). A integração real (ex.: AdMob) exige build nativa.
type RewardedAdProps = { reward: AdReward | null; onClose: (granted?: string) => void };

export function RewardedAdModal(props: RewardedAdProps) {
  return <RewardedAdContent key={props.reward ?? "closed"} {...props} />;
}

function RewardedAdContent({ reward, onClose }: RewardedAdProps) {
  const { colors } = useTheme();
  const { setUser, toast } = useAuth();
  const [left, setLeft] = useState(AD_SECONDS);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!reward) return;
    const t = setInterval(() => setLeft((l) => Math.max(0, l - 1)), 1000);
    return () => clearInterval(t);
  }, [reward]);

  const claim = async () => {
    setBusy(true);
    try {
      const r = await api("/ads/reward", { body: { reward } });
      setUser(r.user);
      haptic("success");
      toast(`Recompensa recebida: ${r.granted}`);
      onClose(r.granted);
    } catch (e: any) { toast(e.message, "err"); onClose(); } finally { setBusy(false); }
  };

  return (
    <Modal visible={!!reward} transparent animationType="fade" onRequestClose={() => onClose()}>
      <View style={[st.back, { backgroundColor: colors.surfaceInverse }]}>
        <View testID="rewarded-ad-modal" style={[st.card, { backgroundColor: colors.surfaceSecondary }]}>
          <Text style={[st.small, { color: colors.muted }]}>ANÚNCIO · demonstração</Text>
          <Ionicons name="play-circle" size={72} color={colors.brandPrimary} />
          <Text style={[st.title, { color: colors.onSurface }]}>Assista até o fim para ganhar</Text>
          <Text style={[st.reward, { color: colors.goldDeep }]}>{reward ? LABEL[reward] : ""}</Text>
          <View style={{ alignSelf: "stretch" }}><ProgressBar testID="ad-progress" value={1 - left / AD_SECONDS} color={colors.gold} /></View>
          <Text testID="ad-countdown" style={[st.small, { color: colors.muted }]}>{left > 0 ? `${left}s restantes` : "Pronto!"}</Text>
          <Btn testID="ad-claim-button" variant="gold" title="Receber recompensa" disabled={left > 0} loading={busy} onPress={claim} style={{ alignSelf: "stretch" }} />
          <Btn testID="ad-close-button" variant="ghost" small title="Fechar" onPress={() => onClose()} style={{ alignSelf: "stretch" }} />
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  back: { flex: 1, alignItems: "center", justifyContent: "center", padding: S.xl },
  card: { width: "100%", borderRadius: R.lg, padding: S.xl, alignItems: "center", gap: S.md },
  title: { fontFamily: F.k, fontSize: 18, textAlign: "center" },
  reward: { fontFamily: F.k, fontSize: 20 },
  small: { fontFamily: F.x, fontSize: 12, letterSpacing: 1 },
});
