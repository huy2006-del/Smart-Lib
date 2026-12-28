import {
    fontSize as sharedFontSize,
    radius as sharedRadius,
    spacing as sharedSpacing,
} from "../../src/shared/theme";

/**
 * Bảng màu UTH | Smart-Lib theo hai ảnh mẫu Đăng nhập & Hồ sơ cá nhân.
 * Tách riêng trong module auth để không ảnh hưởng màu các module khác khi chưa thống nhất toàn team.
 */
export const authColors = {
    primary: "#0B6B68",
    primaryDark: "#074F4D",
    primaryLight: "#E6F2F1",
    primaryBorder: "#CFE2E0",
    gold: "#D4A13B",
    goldLight: "#F9EED4",

    background: "#FBF7F0",
    surface: "#FFFFFF",
    surfaceMuted: "#F5F0E6",

    text: "#142322",
    textSecondary: "#5E6E6C",
    border: "#ECE5D8",
    divider: "#EFEAE0",

    success: "#0B6B68",
    successBg: "#E6F2F1",
    warning: "#9A6700",
    warningBg: "#FEF3D6",
    error: "#C62828",
    errorBg: "#FDECEC",
    errorBorder: "#F3D3D3",
    info: "#0B6B68",
    infoBg: "#E6F2F1",
};

export const authSpacing = sharedSpacing;
export const authRadius = sharedRadius;
export const authFontSize = sharedFontSize;
