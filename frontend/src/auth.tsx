import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Animated, StyleSheet, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, loadToken, setToken } from "@/src/api";
import { setHapticsEnabled, type User } from "@/src/game";
import { F, R, S, setColorScheme, useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";

type Ctx = {
  user: User | null; ready: boolean; setUser: (u: User) => void; signIn: (token: string, u: User) => Promise<void>;
  signOut: () => Promise<void>; refresh: () => Promise<void>;
  prefs: { dark: boolean | null; haptics: boolean }; setPref: (k: "dark" | "haptics", v: boolean | null) => void;
  toast: (msg: string, kind?: "ok" | "err") => void;
};
const AuthCtx = createContext<Ctx>(null as any);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [prefs, setPrefs] = useState<{ dark: boolean | null; haptics: boolean }>({ dark: null, haptics: true });
  const [toastMsg, setToastMsg] = useState<{ msg: string; kind: string } | null>(null);
  const [anim] = useState(() => new Animated.Value(0));
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  const refresh = useCallback(async () => {
    try {
      setUser(await api<User>("/me"));
    } catch (e: any) {
      if (e.status === 401) {
        await setToken(null);
        setUser(null);
      }
    }
  }, []);

  useEffect(() => {
    (async () => {
      const dark = await storage.getItem<boolean | null>("pref_dark", null);
      const haptics = await storage.getItem<boolean>("pref_haptics", true);
      setPrefs({ dark, haptics: haptics ?? true });
      setHapticsEnabled(haptics ?? true);
      if (dark !== null) setColorScheme(dark ? "dark" : "light");
      if (await loadToken()) await refresh();
      setReady(true);
    })();
  }, [refresh]);

  const setPref = (k: "dark" | "haptics", v: boolean | null) => {
    setPrefs((p) => ({ ...p, [k]: v }));
    if (k === "dark") {
      setColorScheme(v === null ? null : v ? "dark" : "light");
      storage.setItem("pref_dark", v);
    } else {
      setHapticsEnabled(!!v);
      storage.setItem("pref_haptics", !!v);
    }
  };

  const toast = useCallback((msg: string, kind: "ok" | "err" = "ok") => {
    setToastMsg({ msg, kind });
    anim.setValue(0);
    Animated.sequence([
      Animated.spring(anim, { toValue: 1, useNativeDriver: true }),
      Animated.delay(2200),
      Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(() => setToastMsg(null));
  }, [anim]);

  const signIn = async (t: string, u: User) => {
    await setToken(t);
    setUser(u);
  };
  const signOut = async () => {
    await setToken(null);
    setUser(null);
  };

  return (
    <AuthCtx.Provider value={{ user, ready, setUser, signIn, signOut, refresh, prefs, setPref, toast }}>
      {children}
      {toastMsg && (
        <Animated.View
          pointerEvents="none"
          testID="toast"
          style={[st.toast, {
            top: insets.top + S.sm,
            backgroundColor: toastMsg.kind === "err" ? colors.error : colors.surfaceInverse,
            opacity: anim,
            transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-30, 0] }) }],
          }]}>
          <Text style={[st.toastText, { color: toastMsg.kind === "err" ? colors.onError : colors.onSurfaceInverse }]}>
            {toastMsg.msg}
          </Text>
        </Animated.View>
      )}
    </AuthCtx.Provider>
  );
}

const st = StyleSheet.create({
  toast: { position: "absolute", left: S.lg, right: S.lg, padding: S.lg, borderRadius: R.md, elevation: 8 },
  toastText: { fontFamily: F.b, fontSize: 15, textAlign: "center" },
});
