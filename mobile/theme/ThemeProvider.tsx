import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useColorScheme } from 'react-native';

import { tokens, type ThemeMode, type ThemeTokens } from './tokens';

const STORAGE_KEY = 'noteshala.theme-mode';

type ThemeTypography = {
  [Key in keyof ThemeTokens['typography']]: Omit<
    ThemeTokens['typography'][Key],
    'fontFamily'
  > & { fontFamily: string };
};

type ThemeColors = {
  [Key in keyof ThemeTokens['light']]: string;
};

type ThemeContextValue = {
  colors: ThemeColors;
  gradient: ThemeTokens['gradient'];
  radius: ThemeTokens['radii'];
  spacing: ThemeTokens['spacing'];
  type: ThemeTypography;
  isDark: boolean;
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => Promise<void>;
  ready: boolean;
  error: string | null;
};

type ThemeProviderProps = {
  children: ReactNode;
  previewMode?: 'light' | 'dark';
};

const typography: ThemeTypography = {
  display: { ...tokens.typography.display, fontFamily: 'Nunito_800ExtraBold' },
  title: { ...tokens.typography.title, fontFamily: 'Nunito_800ExtraBold' },
  heading: { ...tokens.typography.heading, fontFamily: 'Nunito_800ExtraBold' },
  body: { ...tokens.typography.body, fontFamily: 'Nunito_600SemiBold' },
  caption: { ...tokens.typography.caption, fontFamily: 'Nunito_600SemiBold' },
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({
  children,
  previewMode,
}: ThemeProviderProps) {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const modeRef = useRef<ThemeMode>('system');
  const writeVersion = useRef(0);

  useEffect(() => {
    let active = true;
    if (previewMode) {
      modeRef.current = previewMode;
      setModeState(previewMode);
      setReady(true);
      return () => {
        active = false;
      };
    }

    void AsyncStorage.getItem(STORAGE_KEY)
      .then((storedMode) => {
        if (!active) {
          return;
        }
        if (isThemeMode(storedMode)) {
          modeRef.current = storedMode;
          setModeState(storedMode);
        } else if (storedMode !== null) {
          setError('Saved appearance setting was invalid; using system appearance.');
        }
      })
      .catch((storageError: unknown) => {
        if (active) {
          setError(
            `Unable to load saved appearance: ${errorMessage(storageError)}`,
          );
        }
      })
      .finally(() => {
        if (active) {
          setReady(true);
        }
      });

    return () => {
      active = false;
    };
  }, [previewMode]);

  const setMode = useCallback(async (nextMode: ThemeMode) => {
    if (previewMode) {
      throw new Error('Cannot change a fixed theme preview.');
    }
    const previousMode = modeRef.current;
    const version = ++writeVersion.current;
    modeRef.current = nextMode;
    setModeState(nextMode);
    setError(null);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, nextMode);
    } catch (storageError) {
      const message = `Unable to save appearance: ${errorMessage(storageError)}`;
      if (version === writeVersion.current) {
        modeRef.current = previousMode;
        setModeState(previousMode);
        setError(message);
      }
      throw new Error(message);
    }
  }, [previewMode]);

  const activeMode = previewMode ?? mode;
  const isDark =
    activeMode === 'system' ? systemScheme === 'dark' : activeMode === 'dark';
  const value = useMemo<ThemeContextValue>(
    () => ({
      colors: isDark ? tokens.dark : tokens.light,
      gradient: tokens.gradient,
      radius: tokens.radii,
      spacing: tokens.spacing,
      type: typography,
      isDark,
      mode: activeMode,
      setMode,
      ready,
      error,
    }),
    [activeMode, error, isDark, ready, setMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within ThemeProvider.');
  }
  const { colors, gradient, radius, spacing, type, isDark, mode, setMode } =
    context;
  return { colors, gradient, radius, spacing, type, isDark, mode, setMode };
}

export function useThemeStatus() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useThemeStatus must be used within ThemeProvider.');
  }
  return { ready: context.ready, error: context.error };
}

function isThemeMode(value: string | null): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Please try again.';
}
