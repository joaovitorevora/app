import Ionicons from "@react-native-vector-icons/ionicons";
import { Redirect, Tabs } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { Platform } from "react-native";

import { useAuth } from "@/src/auth";
import { usesNativeTabs } from "@/src/navigation";
import { F, useTheme } from "@/src/theme";

const TABS = [
  { name: "index", label: "Início", icon: "home", sf: "house.fill" },
  { name: "fases", label: "Fases", icon: "map", sf: "map.fill" },
  { name: "duelo", label: "Duelo", icon: "flash", sf: "bolt.fill" },
  { name: "ranking", label: "Ranking", icon: "trophy", sf: "trophy.fill" },
  { name: "perfil", label: "Perfil", icon: "person", sf: "person.fill" },
];

export default function TabsLayout() {
  const { colors } = useTheme();
  const { user } = useAuth();
  if (!user) return <Redirect href="/(auth)/login" />;
  if (usesNativeTabs) {
    return (
      <NativeTabs tintColor={colors.brandPrimary}>
        {TABS.map((t) => (
          <NativeTabs.Trigger key={t.name} name={t.name}>
            <NativeTabs.Trigger.Icon sf={t.sf as any} />
            <NativeTabs.Trigger.Label>{t.label}</NativeTabs.Trigger.Label>
          </NativeTabs.Trigger>
        ))}
      </NativeTabs>
    );
  }
  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: colors.brandPrimary,
      tabBarInactiveTintColor: colors.muted,
      tabBarStyle: { backgroundColor: colors.surfaceSecondary, borderTopColor: colors.border, ...(Platform.OS === "web" ? { height: 64 } : {}) },
      tabBarItemStyle: { alignSelf: "center" },
      tabBarLabelStyle: { fontFamily: F.x, fontSize: 11 },
    }}>
      {TABS.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{
          title: t.label,
          tabBarButtonTestID: `tab-${t.name}`,
          tabBarIcon: ({ color, focused }) => <Ionicons name={(focused ? t.icon : `${t.icon}-outline`) as any} size={24} color={color} />,
        }} />
      ))}
    </Tabs>
  );
}
