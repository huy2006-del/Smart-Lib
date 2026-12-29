import { createContext, useContext, useEffect, useState, type PropsWithChildren } from "react";
import {
    AccessibilityInfo, Animated, Easing, Platform, Pressable, StyleSheet,
    type StyleProp, type ViewStyle,
} from "react-native";
import { radius } from "@/shared/theme";

const Motion = createContext(false);
const Entrance = createContext<Animated.Value | null>(null);
const native = Platform.OS !== "web";
const stagger = 30;
const duration = 230;
const totalDuration = duration + 5 * stagger;

export function MotionProvider({ children }: PropsWithChildren) {
    const [enabled, setEnabled] = useState(false);
    const [progress] = useState(() => new Animated.Value(1));

    useEffect(() => {
        let active = true;
        const update = (reduced: boolean) => {
            if (!active) return;
            if (reduced) progress.setValue(1);
            setEnabled(!reduced);
        };
        const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", update);
        AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
            if (!active) return;
            update(reduced);
            if (reduced) return;
            progress.setValue(0);
            Animated.timing(progress, {
                toValue: 1, duration: totalDuration, easing: Easing.linear,
                isInteraction: false, useNativeDriver: native,
            }).start();
        }).catch(() => {});
        return () => {
            active = false;
            progress.stopAnimation();
            subscription?.remove();
        };
    }, [progress]);

    return (
        <Motion.Provider value={enabled}>
            <Entrance.Provider value={progress}>{children}</Entrance.Provider>
        </Motion.Provider>
    );
}

export function Section({ order, children }: PropsWithChildren<{ order: number }>) {
    const progress = useContext(Entrance);
    if (!progress) return children;
    const start = order * stagger;
    const inputRange = [start / totalDuration, (start + duration) / totalDuration];
    return (
        <Animated.View style={{
            opacity: progress.interpolate({ inputRange, outputRange: [0.88, 1], extrapolate: "clamp" }),
            transform: [{ translateY: progress.interpolate({ inputRange, outputRange: [4, 0], extrapolate: "clamp" }) }],
        }}>
            {children}
        </Animated.View>
    );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type ActionProps = PropsWithChildren<{
    label: string;
    onPress: () => void;
    style?: StyleProp<ViewStyle>;
}>;

export function Action({ label, onPress, style, children }: ActionProps) {
    const enabled = useContext(Motion);
    const [scale] = useState(() => new Animated.Value(1));

    function animate(pressed: boolean) {
        if (!enabled) return;
        Animated.timing(scale, {
            toValue: pressed ? 0.96 : 1, duration: pressed ? 85 : 140, useNativeDriver: native,
        }).start();
    }

    return (
        <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={onPress}
            onPressIn={() => animate(true)}
            onPressOut={() => animate(false)}
            style={[styles.target, style, enabled && { transform: [{ scale }] }]}
        >
            {children}
        </AnimatedPressable>
    );
}

export function Skeleton({ style }: { style?: StyleProp<ViewStyle> }) {
    const enabled = useContext(Motion);
    const [opacity] = useState(() => new Animated.Value(1));
    useEffect(() => {
        if (!enabled) return;
        const pulse = Animated.loop(Animated.sequence([0.45, 1].map(toValue =>
            Animated.timing(opacity, { toValue, duration: 650, useNativeDriver: native, isInteraction: false })
        )));
        pulse.start();
        return () => pulse.stop();
    }, [enabled, opacity]);

    return (
        <Animated.View
            accessible accessibilityLabel="Đang tải" accessibilityState={{ busy: true }}
            style={[styles.skeleton, style, { opacity: enabled ? opacity : 1 }]}
        />
    );
}

const styles = StyleSheet.create({
    target: { minWidth: 48, minHeight: 48 },
    skeleton: { borderRadius: radius.md, backgroundColor: "#E1E4D9" },
});
