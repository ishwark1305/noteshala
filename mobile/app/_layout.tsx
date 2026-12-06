import {
  Nunito_600SemiBold,
  Nunito_800ExtraBold,
} from '@expo-google-fonts/nunito';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { Stack, useRouter, useSegments } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from '../lib/auth';
import { ThemeProvider, useTheme, useThemeStatus } from '../theme/ThemeProvider';

void SplashScreen.preventAutoHideAsync();

function AuthGate() {
  const { session, loading } = useAuth();
  const { colors, type } = useTheme();
  const router = useRouter();
  const segments = useSegments();
  const [route] = segments;
  const isAuthRoute = route === 'login' || route === 'signup';
  const isStyleguideRoute = __DEV__ && route === '_styleguide';

  useEffect(() => {
    if (!loading && !session && !isAuthRoute && !isStyleguideRoute) {
      router.replace('/login');
    } else if (!loading && session && isAuthRoute) {
      router.replace('/');
    }
  }, [isAuthRoute, isStyleguideRoute, loading, router, session]);

  if (loading) {
    return (
      <View style={[styles.loading, { backgroundColor: colors.bg }]}>
        <ActivityIndicator color={colors.accent} />
        <Text style={[type.caption, { color: colors.textMuted }]}>
          Checking your session…
        </Text>
      </View>
    );
  }
  if ((!session && !isAuthRoute && !isStyleguideRoute) || (session && isAuthRoute)) {
    return null;
  }

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { flex: 1 } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="login" />
      <Stack.Screen name="signup" />
      <Stack.Screen name="subjects" />
      <Stack.Screen name="subject/[id]" />
      <Stack.Screen name="upload" />
      <Stack.Screen name="chat" />
      <Stack.Screen name="quiz" />
      <Stack.Screen name="progress" />
      <Stack.Screen name="plan" />
      <Stack.Screen name="settings" />
      <Stack.Screen name="tools" />
      <Stack.Screen name="tools/audio-player" />
      <Stack.Screen name="tools/mindmap-view" />
      <Stack.Screen name="tools/infographic-view" />
      <Stack.Screen name="_styleguide" />
    </Stack>
  );
}

function AppLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Nunito_600SemiBold,
    Nunito_800ExtraBold,
  });
  const { ready: themeReady } = useThemeStatus();
  const { isDark } = useTheme();
  const appReady = fontsLoaded && themeReady;

  useEffect(() => {
    if (appReady) {
      void SplashScreen.hideAsync();
    }
  }, [appReady]);

  if (fontError) {
    throw fontError;
  }
  if (!appReady) {
    return <View style={styles.startup} />;
  }

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <AuthGate />
    </>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  startup: {
    flex: 1,
  },
  loading: {
    alignItems: 'center',
    flex: 1,
    gap: 12,
    justifyContent: 'center',
  },
});

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <AppLayout />
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
