import { createContext, useContext, useEffect, useState, type PropsWithChildren } from "react";
import {
    AccessibilityInfo, Animated, Platform, Pressable, StyleSheet,
    type StyleProp, type ViewStyle,
} from "react-native";

const Motion = createContext(false);
const native = Platform.OS !== "web";

export function MotionProvider({ children }: PropsWithChildren) {
    const [enabled, setEnabled] = useState(false);

    useEffect(() => {
        let active = true;
        const update = (reduced: boolean) => setEnabled(!reduced);
        const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", update);
        AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
            if (active) update(reduced);
        }).catch(() => {});
        return () => {
            active = false;
            subscription.remove();
        };
    }, []);

    return <Motion.Provider value={enabled}>{children}</Motion.Provider>;
}

export function Section({ order, children }: PropsWithChildren<{ order: number }>) {
    const enabled = useContext(Motion);
    const [progress] = useState(() => new Animated.Value(1));
    useEffect(() => {
        if (!enabled) {
            progress.setValue(1);
            return;
        }
        progress.setValue(0);
        const animation = Animated.timing(progress, {
            toValue: 1, duration: 300, delay: order * 45, useNativeDriver: native,
        });
        animation.start();
        return () => animation.stop();
    }, [enabled, progress, order]);

    return (
        <Animated.View style={{
            opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1] }),
            transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [7, 0] }) }],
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
            style={[style, enabled && { transform: [{ scale }] }]}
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
    skeleton: { borderRadius: 12, backgroundColor: "#E1E4D9" },
});
