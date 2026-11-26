import { Redirect } from "expo-router";

import { useAuth } from "@/src/auth";
import { Loading } from "@/src/components/ui";

export default function Index() {
  const { user, ready } = useAuth();
  if (!ready) return <Loading testID="boot-loading" />;
  return <Redirect href={user ? "/(tabs)" : "/(auth)/login"} />;
}
