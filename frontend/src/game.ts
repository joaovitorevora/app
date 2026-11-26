import * as Haptics from "expo-haptics";
import type { ThemeColors } from "@/src/theme";

export type CatId = "pentateuco" | "historia" | "poeticos" | "profetas" | "evangelhos" | "cartas";

export const CATEGORIES: { id: CatId; name: string; short: string; icon: string; badge: string }[] = [
  { id: "pentateuco", name: "Pentateuco & Lei", short: "Lei", icon: "document-text", badge: "Moisés" },
  { id: "historia", name: "História de Israel", short: "História", icon: "shield", badge: "Davi" },
  { id: "poeticos", name: "Poéticos & Sabedoria", short: "Poesia", icon: "musical-notes", badge: "Salomão" },
  { id: "profetas", name: "Profetas", short: "Profetas", icon: "megaphone", badge: "Daniel" },
  { id: "evangelhos", name: "Evangelhos & Atos", short: "Evangelhos", icon: "sunny", badge: "Pedro" },
  { id: "cartas", name: "Cartas & Apocalipse", short: "Cartas", icon: "mail", badge: "Paulo" },
];

export const catOf = (id?: string | null) => CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[0];
export const catColor = (colors: ThemeColors, id?: string | null) =>
  (colors as any)[`category_${id}`] ?? colors.brandPrimary;

export const AVATARS: Record<string, string> = {
  dove: "leaf", crown: "ribbon", lamb: "cloud", lion: "paw", fish: "fish",
  star: "star", book: "book", flame: "flame", anchor: "boat", heart: "heart",
  diamond: "diamond", trophy: "trophy", sparkles: "sparkles", rose: "rose",
};
export const PREMIUM_AVATARS = ["diamond", "trophy", "sparkles", "rose"];

export const EMOTES = ["Boa!", "Amém!", "Essa foi difícil!", "Glória!"];

let hapticsOn = true;
export const setHapticsEnabled = (v: boolean) => (hapticsOn = v);
export function haptic(kind: "tap" | "success" | "error" | "heavy" = "tap") {
  if (!hapticsOn) return;
  try {
    if (kind === "success") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else if (kind === "error") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    else if (kind === "heavy") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    else Haptics.selectionAsync();
  } catch {}
}

export type User = {
  id: string; username: string; avatar: string; email?: string; guest: boolean; xp: number; weekly_xp: number;
  coins: number; hearts: number; max_hearts: number; next_heart_in: number | null; level: number;
  level_progress: number; rank: string; streak: number; duel_wins: number; duel_losses: number; duel_draws: number;
  duel_win_streak: number; accuracy: number; answered: number; correct: number; strongest_category: string | null;
  verses_unlocked: number; badges: string[]; crown_meter: number; daily_done: boolean;
  verse_refill_available: boolean; role: "user" | "admin"; vip: boolean; vip_until: string | null; unlimited: boolean;
  inventory: { fifty?: number; hint?: number; time?: number }; owned_avatars: string[]; book_seals: string[];
  missed_count: number; seen_count: number; ads_left: number; last_reward_coins: number; achievements: { id: string; title: string; description: string; unlocked: boolean }[];
};

export type Question = {
  id: string; category: string; text: string; options: string[]; correct_index?: number; ref: string; explanation?: string;
};
