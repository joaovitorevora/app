import Ionicons from "@react-native-vector-icons/ionicons";
import * as Sharing from "expo-sharing";
import React, { useRef, useState } from "react";
import { Modal, Platform, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { captureRef } from "react-native-view-shot";

import { useAuth } from "@/src/auth";
import { Avatar, Btn } from "@/src/components/ui";
import { F, R, S, useTheme } from "@/src/theme";

export type ShareData = { title: string; subtitle: string; icon: string };

export function ShareCardModal({ data, onClose }: { data: ShareData | null; onClose: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { user, toast } = useAuth();
  const ref = useRef<React.ElementRef<typeof View>>(null);
  const [busy, setBusy] = useState(false);
  const text = data ? `${data.title} — ${data.subtitle}. Jogue comigo no Jornada Bíblica!` : "";

  const capture = () => captureRef(ref, { format: "png", quality: 0.95, result: Platform.OS === "web" ? "data-uri" : "tmpfile" });

  const share = async () => {
    setBusy(true);
    try {
      const uri = await capture();
      if (Platform.OS === "web") {
        const nav: any = (globalThis as any).navigator;
        const blob = await (await fetch(uri)).blob();
        const file = new (globalThis as any).File([blob], "conquista.png", { type: "image/png" });
        if (nav?.canShare?.({ files: [file] })) await nav.share({ files: [file], text, title: "Jornada Bíblica" });
        else if (nav?.share) await nav.share({ text, title: "Jornada Bíblica" });
        else { download(uri); }
      } else if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: text });
      }
    } catch { /* usuário cancelou */ } finally { setBusy(false); }
  };

  const download = (uri: string) => {
    const doc: any = (globalThis as any).document;
    const a = doc.createElement("a");
    a.href = uri; a.download = "jornada-biblica-conquista.png"; a.click();
    toast("Imagem baixada!");
  };

  return (
    <Modal visible={!!data} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[st.back, { backgroundColor: "rgba(15,12,42,0.7)", paddingBottom: insets.bottom + S.lg }]}>
        {data && (
          <View ref={ref} collapsable={false} testID="share-card" style={[st.card, { backgroundColor: colors.brand, borderColor: colors.gold }]}>
            <View style={[st.ribbon, { backgroundColor: colors.gold }]}>
              <Ionicons name={data.icon as any} size={40} color={colors.onBrandSecondary} />
            </View>
            <Text style={[st.title, { color: colors.onBrand }]}>{data.title}</Text>
            <Text style={[st.sub, { color: colors.gold }]}>{data.subtitle}</Text>
            <View style={st.userRow}>
              <Avatar id={user?.avatar} size={44} ring={colors.gold} />
              <View>
                <Text style={[st.user, { color: colors.onBrand }]}>{user?.username}</Text>
                <Text style={[st.small, { color: colors.brandTertiary }]}>Nível {user?.level} · {user?.rank}</Text>
              </View>
            </View>
            <View style={[st.brandRow, { borderTopColor: colors.brandPrimary }]}>
              <Ionicons name="book" size={18} color={colors.gold} />
              <Text style={[st.brand, { color: colors.onBrand }]}>Jornada Bíblica</Text>
            </View>
          </View>
        )}
        <View style={{ gap: S.md, alignSelf: "stretch", paddingHorizontal: S.lg }}>
          <Btn testID="share-card-share-button" variant="gold" icon="share-social" title="Compartilhar Conquista" loading={busy} onPress={share} />
          {Platform.OS === "web" && <Btn testID="share-card-download-button" icon="download" title="Baixar Imagem" onPress={async () => download(await capture())} />}
          <Btn testID="share-card-close-button" variant="ghost" title="Fechar" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  back: { flex: 1, justifyContent: "flex-end", alignItems: "center", gap: S.xl },
  card: { width: 320, borderRadius: R.lg, borderWidth: 4, padding: S.xl, alignItems: "center", gap: S.sm },
  ribbon: { width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center", marginBottom: S.sm },
  title: { fontFamily: F.k, fontSize: 24, textAlign: "center" },
  sub: { fontFamily: F.x, fontSize: 16, textAlign: "center" },
  userRow: { flexDirection: "row", alignItems: "center", gap: S.md, marginTop: S.md },
  user: { fontFamily: F.k, fontSize: 16 },
  small: { fontFamily: F.b, fontSize: 12 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: S.sm, borderTopWidth: 1, paddingTop: S.md, marginTop: S.md, alignSelf: "stretch", justifyContent: "center" },
  brand: { fontFamily: F.k, fontSize: 15 },
});
