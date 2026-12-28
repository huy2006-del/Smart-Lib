import { useEffect, useRef, useState } from "react";

import {
    Animated,
    BackHandler,
    Image,
    PanResponder,
    Pressable,
    StyleSheet,
    useWindowDimensions,
    Easing,
    Keyboard,
    Platform,
} from "react-native";

import { useSafeAreaInsets } from "react-native-safe-area-context";

import AssistantScreen from "../screens/AssistantScreen";
import { colors } from "../../src/shared/theme";

const SIZE = 76;

export default function FloatingAssistant() {
    const { width, height } = useWindowDimensions();
    const insets = useSafeAreaInsets();

    const bounds = useRef({
        minX: 8,
        maxX: width - SIZE - 8,
        minY: insets.top + 8,
        maxY: height - SIZE - 80 - insets.bottom,
    });

    bounds.current = {
        minX: 8,
        maxX: Math.max(8, width - SIZE - 8),
        minY: insets.top + 8,
        maxY: Math.max(
            insets.top + 8,
            height - SIZE - 80 - insets.bottom
        ),
    };

    // Vị trí bong bóng
    const position = useRef(
        new Animated.ValueXY({
            x: bounds.current.maxX,
            y: bounds.current.maxY,
        })
    ).current;

    const start = useRef({
        x: bounds.current.maxX,
        y: bounds.current.maxY,
    });

    const current = useRef({ ...start.current });

    // Trạng thái khung chat
    const [isOpen, setIsOpen] = useState(false);

    // Trạng thái mở rộng toàn màn hình
    const [isExpanded, setIsExpanded] = useState(false);

    // Vị trí bắt đầu mở rộng
    const [anchor, setAnchor] = useState({
        ...current.current,
    });

    // Tiến trình animation mở/đóng và mở rộng/thu nhỏ
    const progress = useRef(
        new Animated.Value(0)
    ).current;

    const expandProgress = useRef(
        new Animated.Value(0)
    ).current;

    // Mở khung chat
    const openChat = () => {
        position.stopAnimation((value) => {
            current.current = value;

            setAnchor({ ...value });
            setIsExpanded(false);
            expandProgress.setValue(0);
            progress.setValue(0);

            setIsOpen(true);

            Animated.timing(progress, {
                toValue: 1,
                duration: 400,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: false,
            }).start();
        });
    };

    // Mở rộng hoặc thu nhỏ khung chat
    const toggleExpand = () => {
        const next = !isExpanded;
        setIsExpanded(next);
        expandProgress.stopAnimation();

        Animated.timing(expandProgress, {
            toValue: next ? 1 : 0,
            duration: 280,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: false,
        }).start();
    };

    // Thu gọn khung chat về bong bóng
    const closeChat = () => {
        Keyboard.dismiss();

        Animated.timing(progress, {
            toValue: 0,
            duration: 300,
            easing: Easing.in(Easing.cubic),
            useNativeDriver: false,
        }).start(({ finished }) => {
            if (finished) {
                setIsOpen(false);
                setIsExpanded(false);
                expandProgress.setValue(0);
            }
        });
    };

    useEffect(() => {
        if (!isOpen || Platform.OS !== "android") return;

        const subscription = BackHandler.addEventListener(
            "hardwareBackPress",
            () => {
                if (isExpanded) {
                    toggleExpand();
                } else {
                    closeChat();
                }
                return true;
            }
        );

        return () => subscription.remove();
    }, [isOpen, isExpanded]);

    // Bám vào mép màn hình
    const snapToEdge = () => {
        const { minX, maxX } = bounds.current;

        const middle = (minX + maxX) / 2;

        const targetX =
            current.current.x < middle
                ? minX
                : maxX;

        current.current.x = targetX;

        Animated.spring(position, {
            toValue: {
                x: targetX,
                y: current.current.y,
            },
            useNativeDriver: false,
            speed: 18,
            bounciness: 5,
        }).start();
    };

    // Xử lý kéo thả
    const panResponder = useRef(
        PanResponder.create({
            onMoveShouldSetPanResponder: (_, gesture) =>
                Math.abs(gesture.dx) > 8 ||
                Math.abs(gesture.dy) > 8,

            onPanResponderGrant: () => {
                position.stopAnimation((value) => {
                    start.current = value;
                    current.current = value;
                });
            },

            onPanResponderMove: (_, gesture) => {
                const { minX, maxX, minY, maxY } =
                    bounds.current;

                const x = Math.max(
                    minX,
                    Math.min(
                        maxX,
                        start.current.x + gesture.dx
                    )
                );

                const y = Math.max(
                    minY,
                    Math.min(
                        maxY,
                        start.current.y + gesture.dy
                    )
                );

                current.current = { x, y };

                position.setValue({ x, y });
            },

            onPanResponderRelease: snapToEdge,

            onPanResponderTerminate: snapToEdge,
        })
    ).current;

    // Kích thước khung chat thu gọn
    const compactWidth = Math.min(width - 24, 360);

    const compactHeight = Math.max(
        1,
        Math.min(
            500,
            height - insets.top - insets.bottom - 100
        )
    );

    // Chọn vị trí mở bên trái hoặc bên phải
    const compactLeft =
        anchor.x + SIZE / 2 < width / 2
            ? 12
            : width - compactWidth - 12;

    const compactTop = Math.max(
        insets.top + 8,
        Math.min(
            anchor.y + SIZE - compactHeight,
            height -
            insets.bottom -
            80 -
            compactHeight
        )
    );

    // Kích thước khung chat mở rộng toàn màn hình
    const fullWidth = Math.max(1, width);
    const fullHeight = Math.max(1, height);
    const fullLeft = 0;
    const fullTop = 0;

    const panelWidth = expandProgress.interpolate({
        inputRange: [0, 1],
        outputRange: [compactWidth, fullWidth],
    });

    const panelHeight = expandProgress.interpolate({
        inputRange: [0, 1],
        outputRange: [compactHeight, fullHeight],
    });

    const panelLeft = expandProgress.interpolate({
        inputRange: [0, 1],
        outputRange: [compactLeft, fullLeft],
    });

    const panelTop = expandProgress.interpolate({
        inputRange: [0, 1],
        outputRange: [compactTop, fullTop],
    });

    const panelRadius = expandProgress.interpolate({
        inputRange: [0, 1],
        outputRange: [24, 0],
    });

    const targetWidth = isExpanded ? fullWidth : compactWidth;
    const targetHeight = isExpanded ? fullHeight : compactHeight;
    const targetLeft = isExpanded ? fullLeft : compactLeft;
    const targetTop = isExpanded ? fullTop : compactTop;

    return (
        <>
            {/* Bong bóng AI */}
            {!isOpen && (
                <Animated.View
                    {...panResponder.panHandlers}
                    style={[
                        styles.container,
                        {
                            transform:
                                position.getTranslateTransform(),
                        },
                    ]}
                >
                    <Pressable
                        onPress={openChat}
                        accessibilityRole="button"
                        accessibilityLabel="Mở trợ lý AI"
                    >
                        <Image
                            source={require("../assets/assistant-bubble.png")}
                            style={styles.image}
                            resizeMode="contain"
                        />
                    </Pressable>
                </Animated.View>
            )}

            {/* Khung trò chuyện AI */}
            <Animated.View
                pointerEvents={isOpen ? "auto" : "none"}
                style={[
                    styles.panel,
                    {
                        display: isOpen ? "flex" : "none",

                        width: panelWidth,
                        height: panelHeight,

                        left: panelLeft,
                        top: panelTop,
                        borderRadius: panelRadius,
                        borderWidth: isExpanded ? 0 : 1,

                        opacity: progress,

                        transform: [
                            {
                                translateX:
                                    progress.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [
                                            anchor.x +
                                            SIZE / 2 -
                                            targetLeft -
                                            targetWidth / 2,
                                            0,
                                        ],
                                    }),
                            },

                            {
                                translateY:
                                    progress.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [
                                            anchor.y +
                                            SIZE / 2 -
                                            targetTop -
                                            targetHeight / 2,
                                            0,
                                        ],
                                    }),
                            },

                            {
                                scaleX:
                                    progress.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [
                                            SIZE / targetWidth,
                                            1,
                                        ],
                                    }),
                            },

                            {
                                scaleY:
                                    progress.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [
                                            SIZE / targetHeight,
                                            1,
                                        ],
                                    }),
                            },
                        ],
                    },
                ]}
            >
                <AssistantScreen
                    onClose={closeChat}
                    isExpanded={isExpanded}
                    onToggleExpand={toggleExpand}
                />
            </Animated.View>
        </>
    );
}

const styles = StyleSheet.create({
    container: {
        position: "absolute",
        top: 0,
        left: 0,
        zIndex: 100,
    },

    image: {
        width: SIZE,
        height: SIZE,
    },

    panel: {
        position: "absolute",
        zIndex: 200,
        backgroundColor: colors.surface,

        borderRadius: 24,
        borderWidth: 1,
        borderColor: colors.border,

        overflow: "hidden",
        elevation: 12,

        shadowColor: "#000000",
        shadowOffset: {
            width: 0,
            height: 6,
        },
        shadowOpacity: 0.15,
        shadowRadius: 18,
    },
});