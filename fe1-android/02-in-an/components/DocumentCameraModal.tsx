import { useRef, useState } from "react";
import {
    ActivityIndicator,
    Linking,
    Modal,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { CameraView, useCameraPermissions } from "expo-camera";
import { File as ExpoFile } from "expo-file-system";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import type { LocalPickFile } from "../types/printing";

type Props = {
    visible: boolean;
    onClose: () => void;
    onDone: (photos: LocalPickFile[]) => void;
};

export default function DocumentCameraModal({
    visible,
    onClose,
    onDone,
}: Props) {
    const [permission, requestPermission] = useCameraPermissions();
    const cameraRef = useRef<CameraView | null>(null);
    const [cameraReady, setCameraReady] = useState(false);
    const [taking, setTaking] = useState(false);
    const [photos, setPhotos] = useState<LocalPickFile[]>([]);
    const [errMsg, setErrMsg] = useState<string | null>(null);

    function handleClose() {
        setPhotos([]);
        setErrMsg(null);
        setCameraReady(false);
        onClose();
    }

    async function handleTakePhoto() {
        if (!cameraRef.current || taking) return;
        setTaking(true);
        setErrMsg(null);
        try {
            const shot = await cameraRef.current.takePictureAsync({
                quality: 0.85,
            });
            if (!shot?.uri) {
                setErrMsg("Không chụp được ảnh, vui lòng thử lại.");
                return;
            }

            let size = 0;
            if (Platform.OS !== "web") {
                try {
                    const f = new ExpoFile(shot.uri);
                    if (f.exists) {
                        size = f.size;
                    }
                } catch {
                    size = 0;
                }
            }

            const idx = photos.length + 1;
            const nextPhoto: LocalPickFile = {
                name: `Chup_tai_lieu_${Date.now()}_${idx}.jpg`,
                type: "image/jpeg",
                size: size > 0 ? size : 800000,
                source: "CAMERA",
                uri: shot.uri,
                mockPages: 1,
            };
            setPhotos((prev) => [...prev, nextPhoto]);
        } catch {
            setErrMsg("Lỗi khi chụp ảnh tài liệu, vui lòng thử lại.");
        } finally {
            setTaking(false);
        }
    }

    function handleRemoveLast() {
        setPhotos((prev) => prev.slice(0, -1));
    }

    function handleConfirm() {
        if (photos.length === 0) return;
        const result = [...photos];
        setPhotos([]);
        setErrMsg(null);
        onDone(result);
    }

    const granted = Boolean(permission?.granted);

    return (
        <Modal
            visible={visible}
            animationType="slide"
            onRequestClose={handleClose}
        >
            <View style={styles.container}>
                <View style={styles.topBar}>
                    <Pressable onPress={handleClose} style={styles.iconBtn}>
                        <Ionicons name="close" size={24} color={colors.surface} />
                    </Pressable>
                    <Text style={styles.topTitle}>
                        Chụp ảnh tài liệu ({photos.length})
                    </Text>
                    <View style={styles.iconBtn} />
                </View>

                {!granted ? (
                    <View style={styles.permissionBox}>
                        <Ionicons
                            name="camera-outline"
                            size={44}
                            color={colors.primaryLight}
                        />
                        <Text style={styles.permTitle}>
                            Cần quyền truy cập camera
                        </Text>
                        <Text style={styles.permDesc}>
                            Cho phép ứng dụng dùng camera để chụp một hoặc nhiều
                            trang tài liệu cần in.
                        </Text>
                        {permission?.canAskAgain === false ? (
                            <Pressable
                                onPress={() => Linking.openSettings()}
                                style={styles.permBtn}
                            >
                                <Text style={styles.permBtnText}>
                                    Mở cài đặt thiết bị
                                </Text>
                            </Pressable>
                        ) : (
                            <Pressable
                                onPress={() => requestPermission()}
                                style={styles.permBtn}
                            >
                                <Text style={styles.permBtnText}>
                                    Cho phép camera
                                </Text>
                            </Pressable>
                        )}
                    </View>
                ) : (
                    <View style={styles.cameraWrap}>
                        <CameraView
                            ref={cameraRef}
                            style={styles.camera}
                            facing="back"
                            onCameraReady={() => setCameraReady(true)}
                            onMountError={() =>
                                setErrMsg(
                                    "Không mở được camera trên thiết bị này."
                                )
                            }
                        />
                        <View style={styles.guideFrame} pointerEvents="none" />
                    </View>
                )}

                {errMsg && <Text style={styles.errText}>{errMsg}</Text>}

                <View style={styles.bottomBar}>
                    <View style={styles.statusRow}>
                        <Text style={styles.hintText}>
                            {photos.length === 0
                                ? "Chụp 1 trang hoặc nhiều trang liên tiếp để gộp PDF"
                                : photos.length === 1
                                ? "Đã chụp 1 ảnh — có thể chụp thêm để gộp PDF"
                                : `Đã chụp ${photos.length} ảnh — sẽ gộp thành 1 file PDF`}
                        </Text>
                    </View>

                    <View style={styles.actionsRow}>
                        <Pressable
                            onPress={handleRemoveLast}
                            disabled={photos.length === 0}
                            style={[
                                styles.sideBtn,
                                photos.length === 0 && { opacity: 0.4 },
                            ]}
                        >
                            <Ionicons
                                name="trash-outline"
                                size={20}
                                color={colors.surface}
                            />
                            <Text style={styles.sideBtnText}>Xóa cuối</Text>
                        </Pressable>

                        <Pressable
                            onPress={handleTakePhoto}
                            disabled={!granted || taking || !cameraReady}
                            style={[
                                styles.shutterBtn,
                                (!granted || taking || !cameraReady) && {
                                    opacity: 0.5,
                                },
                            ]}
                        >
                            {taking ? (
                                <ActivityIndicator color={colors.primary} />
                            ) : (
                                <View style={styles.shutterInner} />
                            )}
                        </Pressable>

                        <Pressable
                            onPress={handleConfirm}
                            disabled={photos.length === 0}
                            style={[
                                styles.doneBtn,
                                photos.length === 0 && { opacity: 0.4 },
                            ]}
                        >
                            <Text style={styles.doneBtnText}>
                                {photos.length > 1
                                    ? `Gộp (${photos.length})`
                                    : "Xong"}
                            </Text>
                        </Pressable>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.primaryDark,
    },
    topBar: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingTop: 48,
        paddingHorizontal: spacing.md,
        paddingBottom: spacing.sm,
    },
    iconBtn: {
        width: 36,
        height: 36,
        alignItems: "center",
        justifyContent: "center",
    },
    topTitle: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.surface,
    },
    permissionBox: {
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        padding: spacing.xl,
        gap: 12,
    },
    permTitle: {
        fontSize: fontSize.lg,
        fontWeight: "700",
        color: colors.surface,
    },
    permDesc: {
        fontSize: fontSize.sm,
        color: colors.primaryLight,
        textAlign: "center",
    },
    permBtn: {
        backgroundColor: colors.surface,
        borderRadius: radius.md,
        paddingHorizontal: 20,
        paddingVertical: 12,
        marginTop: 6,
    },
    permBtnText: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.primary,
    },
    cameraWrap: {
        flex: 1,
        marginHorizontal: spacing.md,
        borderRadius: radius.lg,
        overflow: "hidden",
        position: "relative",
    },
    camera: {
        flex: 1,
    },
    guideFrame: {
        position: "absolute",
        top: 24,
        right: 24,
        bottom: 24,
        left: 24,
        borderWidth: 2,
        borderColor: `${colors.surface}80`,
        borderRadius: radius.md,
    },
    errText: {
        fontSize: fontSize.xs,
        color: colors.surface,
        backgroundColor: colors.error,
        marginHorizontal: spacing.md,
        marginTop: spacing.sm,
        padding: 10,
        borderRadius: radius.sm,
        textAlign: "center",
    },
    bottomBar: {
        padding: spacing.md,
        paddingBottom: 28,
        gap: 12,
    },
    statusRow: {
        alignItems: "center",
    },
    hintText: {
        fontSize: fontSize.xs,
        color: colors.primaryLight,
        textAlign: "center",
    },
    actionsRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: spacing.sm,
    },
    sideBtn: {
        alignItems: "center",
        gap: 4,
        minWidth: 72,
    },
    sideBtnText: {
        fontSize: fontSize.xs,
        color: colors.surface,
    },
    shutterBtn: {
        width: 68,
        height: 68,
        borderRadius: 34,
        backgroundColor: colors.surface,
        alignItems: "center",
        justifyContent: "center",
    },
    shutterInner: {
        width: 54,
        height: 54,
        borderRadius: 27,
        borderWidth: 3,
        borderColor: colors.primary,
    },
    doneBtn: {
        backgroundColor: colors.primary,
        borderWidth: 1,
        borderColor: colors.primaryLight,
        borderRadius: radius.full,
        paddingHorizontal: 18,
        paddingVertical: 10,
        minWidth: 76,
        alignItems: "center",
    },
    doneBtnText: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.surface,
    },
});
