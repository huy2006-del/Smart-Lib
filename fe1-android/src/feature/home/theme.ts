import { Platform, type TextStyle } from "react-native";
import { colors, spacing } from "@/shared/theme";
import { authColors } from "../../../03-vi-tai-khoan/auth/theme";

export const palette = {
    ...authColors,
    surface: colors.surface,
    error: colors.error,
    ink: "#0B2521",
    teal: "#006F60",
    mint: "#DDEFE5",
    jade: "#CFE9DC",
};

export const sectionHeading: TextStyle = {
    color: palette.ink,
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: -0.5,
};

export const contentInset = spacing.sm;

export const serif = Platform.select({
    ios: "Georgia",
    web: "'Times New Roman', serif",
    default: "serif",
});
