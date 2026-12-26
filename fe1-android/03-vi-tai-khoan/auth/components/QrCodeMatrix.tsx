import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { colors, radius, spacing } from "../../../src/shared/theme";

const MATRIX_SIZE = 21;

function hashString(input: string): number {
    let hash = 2166136261;
    for (let i = 0; i < input.length; i++) {
        hash ^= input.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

function isFinderCell(row: number, col: number, originRow: number, originCol: number): number | null {
    const r = row - originRow;
    const c = col - originCol;

    if (r < 0 || r > 6 || c < 0 || c > 6) {
        return null;
    }

    const onOuterBorder = r === 0 || r === 6 || c === 0 || c === 6;
    const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
    return onOuterBorder || inCenter ? 1 : 0;
}

function isFinderSeparator(row: number, col: number): boolean {
    const topLeft = row === 7 && col <= 7 || col === 7 && row <= 7;
    const topRight = row === 7 && col >= MATRIX_SIZE - 8 || col === MATRIX_SIZE - 8 && row <= 7;
    const bottomLeft = row === MATRIX_SIZE - 8 && col <= 7 || col === 7 && row >= MATRIX_SIZE - 8;
    return topLeft || topRight || bottomLeft;
}

function buildPreviewMatrix(payload: string): number[][] {
    let seed = hashString(payload || "SLQR1");
    const nextBit = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return (seed >>> 24) & 1;
    };

    const grid: number[][] = [];
    for (let r = 0; r < MATRIX_SIZE; r++) {
        const row: number[] = [];
        for (let c = 0; c < MATRIX_SIZE; c++) {
            const f1 = isFinderCell(r, c, 0, 0);
            const f2 = isFinderCell(r, c, 0, MATRIX_SIZE - 7);
            const f3 = isFinderCell(r, c, MATRIX_SIZE - 7, 0);

            if (f1 !== null) {
                row.push(f1);
            } else if (f2 !== null) {
                row.push(f2);
            } else if (f3 !== null) {
                row.push(f3);
            } else if (isFinderSeparator(r, c)) {
                row.push(0);
            } else if (r === 6 || c === 6) {
                row.push((r + c) % 2 === 0 ? 1 : 0);
            } else {
                row.push(nextBit());
            }
        }
        grid.push(row);
    }

    return grid;
}

type Props = {
    value: string;
    size?: number;
    dimmed?: boolean;
};

/**
 * Component hiển thị ma trận QR tạm thời không thêm dependency native mới
 * (tránh sửa package-lock.json khi chưa có nhóm trưởng duyệt).
 * Khi chốt `react-native-qrcode-svg` (dev build), chỉ cần thay phần render trong file này.
 */
export default function QrCodeMatrix({ value, size = 180, dimmed = false }: Props) {
    const matrix = useMemo(() => buildPreviewMatrix(value), [value]);
    const cellSize = Math.floor(size / MATRIX_SIZE);
    const boardSize = cellSize * MATRIX_SIZE;

    return (
        <View
            accessibilityLabel="Mã QR động của bạn"
            style={[styles.frame, dimmed && styles.dimmed]}
        >
            <View style={{ width: boardSize, height: boardSize }}>
                {matrix.map((row, rowIndex) => (
                    <View key={rowIndex} style={styles.row}>
                        {row.map((cell, colIndex) => (
                            <View
                                key={colIndex}
                                style={{
                                    width: cellSize,
                                    height: cellSize,
                                    backgroundColor:
                                        cell === 1 ? colors.text : colors.surface,
                                }}
                            />
                        ))}
                    </View>
                ))}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    frame: {
        padding: spacing.md,
        backgroundColor: colors.surface,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        alignSelf: "center",
    },
    dimmed: {
        opacity: 0.35,
    },
    row: {
        flexDirection: "row",
    },
});
