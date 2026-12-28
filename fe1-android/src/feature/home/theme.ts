import { Platform } from "react-native";
import { authColors } from "../../../03-vi-tai-khoan/auth/theme";

export const palette = {
    ...authColors,
    ink: "#0B2521",
    teal: "#006F60",
    mint: "#DDEFE5",
    jade: "#CFE9DC",
};

export const serif = Platform.select({
    ios: "Georgia",
    web: "'Times New Roman', serif",
    default: "serif",
});
