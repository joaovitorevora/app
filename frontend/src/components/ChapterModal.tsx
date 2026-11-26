import Ionicons from "@react-native-vector-icons/ionicons";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { F, R, S, useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";

type Chapter = { book: string; chapter: number; highlight: number | null; testament: string; translation: string;
  verses: { n: number; text: string }[] };

type ChapterModalProps = { refText: string | null; onClose: () => void };

export function ChapterModal(props: ChapterModalProps) {
  return <ChapterModalContent key={props.refText ?? "closed"} {...props} />;
}

function ChapterModalContent({ refText, onClose }: ChapterModalProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<Chapter | null>(null);
  const [err, setErr] = useState("");
  const scroller = useRef<React.ElementRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (!refText) return;
    const key = `chapter:${refText.replace(/:\d+$/, "")}`;
    (async () => {
      const cached = await storage.getItem<string | null>(key, null);
      if (cached) {
        const c = JSON.parse(cached);
        const hl = refText.match(/:(\d+)/);
        setData({ ...c, highlight: hl ? Number(hl[1]) : null });
        return;
      }
      try {
        const c = await api<Chapter>(`/bible/chapter?ref=${encodeURIComponent(refText)}`);
        setData(c);
        storage.setItem(key, JSON.stringify(c)); // cache offline
      } catch (e: any) {
        setErr(e.message);
      }
    })();
  }, [refText]);

  return (
    <Modal visible={!!refText} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[st.backdrop, { backgroundColor: "rgba(15,12,42,0.55)" }]}>
        <View testID="chapter-modal" style={[st.sheet, { backgroundColor: colors.surfaceSecondary, paddingBottom: insets.bottom + S.lg, marginTop: insets.top + S.xxl }]}>
          <View style={st.head}>
            <View style={{ flex: 1 }}>
              <Text style={[st.title, { color: colors.onSurface }]}>{data ? `${data.book} ${data.chapter}` : refText}</Text>
              <Text style={[st.sub, { color: colors.muted }]}>{data ? `${data.testament} · ${data.translation}` : "Carregando..."}</Text>
            </View>
            <Pressable testID="chapter-modal-close" onPress={onClose} hitSlop={12} style={[st.close, { backgroundColor: colors.surfaceTertiary }]}>
              <Ionicons name="close" size={22} color={colors.onSurfaceTertiary} />
            </Pressable>
          </View>
          {!data && !err ? <ActivityIndicator testID="chapter-loading" color={colors.brandPrimary} style={{ marginTop: S.xxl }} /> : null}
          {err ? <Text testID="chapter-error" style={[st.sub, { color: colors.error, padding: S.lg }]}>{err}</Text> : null}
          {data && (
            <ScrollView ref={scroller} contentContainerStyle={{ padding: S.lg, gap: S.sm }}>
              {data.verses.map((v) => {
                const hl = v.n === data.highlight;
                return (
                  <View key={v.n} onLayout={hl ? (e) => scroller.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 80), animated: true }) : undefined}
                    style={[st.verse, hl && { backgroundColor: colors.surfaceTertiary, borderLeftColor: colors.gold }]}>
                    <Text style={[st.verseText, { color: colors.onSurface }]}>
                      <Text style={{ fontFamily: F.k, color: colors.brandPrimary }}>{v.n} </Text>{v.text}
                    </Text>
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end" },
  sheet: { flex: 1, borderTopLeftRadius: R.lg, borderTopRightRadius: R.lg, overflow: "hidden" },
  head: { flexDirection: "row", alignItems: "center", padding: S.lg, gap: S.md },
  title: { fontFamily: F.k, fontSize: 22 },
  sub: { fontFamily: F.b, fontSize: 13 },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  verse: { padding: S.sm, borderRadius: R.sm, borderLeftWidth: 4, borderLeftColor: "transparent" },
  verseText: { fontFamily: F.r, fontSize: 16, lineHeight: 25 },
});
