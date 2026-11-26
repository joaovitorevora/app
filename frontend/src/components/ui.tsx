import Ionicons from "@react-native-vector-icons/ionicons";
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, TextInputProps, View, ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { AVATARS, haptic } from "@/src/game";
import { F, R, S, useTheme } from "@/src/theme";

type BtnProps = {
  title: string; onPress: () => void; testID: string; variant?: "primary" | "gold" | "ghost" | "danger" | "success";
  icon?: string; loading?: boolean; disabled?: boolean; style?: ViewStyle; small?: boolean;
};

export function Btn({ title, onPress, testID, variant = "primary", icon, loading, disabled, style, small }: BtnProps) {
  const { colors } = useTheme();
  const scale = useSharedValue(1);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const bg = { primary: colors.brandPrimary, gold: colors.gold, ghost: colors.surfaceTertiary, danger: colors.error, success: colors.success }[variant];
  const fg = variant === "ghost" ? colors.onSurfaceTertiary : colors.onBrandPrimary;
  const shade = { primary: colors.brand, gold: colors.goldDeep, ghost: colors.borderStrong, danger: colors.error, success: colors.success }[variant];
  return (
    <Animated.View style={[a, style]}>
      <Pressable
        testID={testID}
        disabled={disabled || loading}
        onPressIn={() => scale.set(withSpring(0.96))}
        onPressOut={() => scale.set(withSpring(1))}
        onPress={() => { haptic(); onPress(); }}
        style={[s.btn, small && s.btnSmall, { backgroundColor: bg, borderBottomColor: shade, opacity: disabled ? 0.5 : 1 }]}>
        {loading ? <ActivityIndicator color={fg} /> : (
          <>
            {icon ? <Ionicons name={icon as any} size={small ? 16 : 20} color={fg} /> : null}
            <Text style={[s.btnText, small && { fontSize: 14 }, { color: fg }]}>{title}</Text>
          </>
        )}
      </Pressable>
    </Animated.View>
  );
}

export function Avatar({ id, size = 48, ring, vip }: { id?: string; size?: number; ring?: string; vip?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: vip ? colors.goldDeep : colors.surfaceTertiary,
      alignItems: "center", justifyContent: "center", borderWidth: vip ? 4 : 3, borderColor: vip ? colors.gold : ring ?? colors.gold }}>
      <Ionicons name={(AVATARS[id ?? "star"] ?? "star") as any} size={size * 0.5} color={vip ? colors.gold : colors.brandPrimary} />
      {vip && size >= 40 && (
        <View style={{ position: "absolute", bottom: -6, backgroundColor: colors.gold, borderRadius: 8, paddingHorizontal: 5 }}>
          <Text style={{ fontFamily: F.k, fontSize: 9, color: colors.onBrandSecondary }}>VIP</Text>
        </View>
      )}
    </View>
  );
}

export function Pill({ icon, value, color, testID }: { icon: string; value: string | number; color: string; testID: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={[s.pill, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
      <Ionicons name={icon as any} size={16} color={color} />
      <Text style={[s.pillText, { color: colors.onSurface }]}>{value}</Text>
    </View>
  );
}

export function Input(props: TextInputProps & { testID: string; icon?: string }) {
  const { colors } = useTheme();
  return (
    <View style={[s.input, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
      {props.icon ? <Ionicons name={props.icon as any} size={20} color={colors.muted} /> : null}
      <TextInput placeholderTextColor={colors.muted} {...props} style={[s.inputText, { color: colors.onSurface }]} />
    </View>
  );
}

export function ProgressBar({ value, color, height = 10, testID }: { value: number; color: string; height?: number; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={{ height, borderRadius: height, backgroundColor: colors.surfaceTertiary, overflow: "hidden" }}>
      <View style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, height, borderRadius: height, backgroundColor: color }} />
    </View>
  );
}

export function Loading({ testID = "loading" }: { testID?: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }}>
      <ActivityIndicator size="large" color={colors.brandPrimary} />
    </View>
  );
}

export const s = StyleSheet.create({
  btn: { minHeight: 52, borderRadius: R.md, paddingHorizontal: S.xl, flexDirection: "row", alignItems: "center",
    justifyContent: "center", gap: S.sm, borderBottomWidth: 4 },
  btnSmall: { minHeight: 44, paddingHorizontal: S.lg },
  btnText: { fontFamily: F.x, fontSize: 16, letterSpacing: 0.3 },
  pill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: S.md, height: 34, borderRadius: R.pill, borderWidth: 1 },
  pillText: { fontFamily: F.x, fontSize: 14 },
  input: { flexDirection: "row", alignItems: "center", gap: S.sm, borderWidth: 1.5, borderRadius: R.md, paddingHorizontal: S.lg, height: 54 },
  inputText: { flex: 1, fontFamily: F.b, fontSize: 16, height: "100%" },
});
