import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, usePathname, useRouter } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useBreakpoint } from '../../hooks/useBreakpoint';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import type { Subject } from '../../lib/study-types';
import { useTheme } from '../../theme/ThemeProvider';
import { Container } from './Container';

type NavLabel =
  | 'Home'
  | 'Notes'
  | 'Ask'
  | 'Quiz'
  | 'Tools'
  | 'Plan'
  | 'Progress';

type NavItem = {
  label: NavLabel;
  icon: keyof typeof Ionicons.glyphMap;
};

const navItems: NavItem[] = [
  { label: 'Home', icon: 'home-outline' },
  { label: 'Notes', icon: 'book-outline' },
  { label: 'Ask', icon: 'chatbubble-ellipses-outline' },
  { label: 'Quiz', icon: 'help-circle-outline' },
  { label: 'Tools', icon: 'color-wand-outline' },
  { label: 'Plan', icon: 'calendar-outline' },
  { label: 'Progress', icon: 'stats-chart-outline' },
];

type AppShellProps = {
  children: ReactNode;
};

export function AppShell({ children }: AppShellProps) {
  const { bp, isMobile } = useBreakpoint();
  const { colors, gradient, isDark, mode, setMode, spacing, type } = useTheme();
  const { session, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const params = useLocalSearchParams<{
    id?: string | string[];
    subject_id?: string | string[];
  }>();
  const routeSubjectId = firstParam(params.id) ?? firstParam(params.subject_id);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [subjectError, setSubjectError] = useState<string | null>(null);
  const [subjectsLoading, setSubjectsLoading] = useState(false);
  const [subjectMenuOpen, setSubjectMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [shellError, setShellError] = useState<string | null>(null);

  useEffect(() => {
    if (isMobile) {
      return;
    }

    let active = true;
    setSubjectsLoading(true);
    setSubjectError(null);
    void apiFetch<Subject[]>('/subjects')
      .then((items) => {
        if (!active) {
          return;
        }
        setSubjects(items);
        setSelectedSubjectId((current) => {
          return items.some((item) => item.id === current)
            ? current
            : (items[0]?.id ?? '');
        });
      })
      .catch((error: unknown) => {
        if (active) {
          setSubjectError(errorMessage(error, 'Unable to load subjects.'));
        }
      })
      .finally(() => {
        if (active) {
          setSubjectsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [isMobile]);

  useEffect(() => {
    if (
      routeSubjectId &&
      subjects.some((subject) => subject.id === routeSubjectId)
    ) {
      setSelectedSubjectId(routeSubjectId);
    }
  }, [routeSubjectId, subjects]);

  const selectedSubject = useMemo(
    () => subjects.find((subject) => subject.id === selectedSubjectId),
    [selectedSubjectId, subjects],
  );
  function navigate(item: NavItem) {
    const subjectId = selectedSubjectId || routeSubjectId;
    setProfileMenuOpen(false);
    setSubjectMenuOpen(false);

    switch (item.label) {
      case 'Home':
        router.push('/');
        break;
      case 'Notes':
        router.push(
          subjectId
            ? { pathname: '/subject/[id]', params: { id: subjectId } }
            : '/subjects',
        );
        break;
      case 'Ask':
        router.push(
          subjectId
            ? { pathname: '/chat', params: { subject_id: subjectId } }
            : '/chat',
        );
        break;
      case 'Quiz':
        router.push(
          subjectId
            ? { pathname: '/quiz', params: { subject_id: subjectId } }
            : '/quiz',
        );
        break;
      case 'Tools':
        router.push(
          subjectId
            ? { pathname: '/tools', params: { subject_id: subjectId } }
            : '/tools',
        );
        break;
      case 'Plan':
        router.push(
          subjectId
            ? { pathname: '/plan', params: { subject_id: subjectId } }
            : '/plan',
        );
        break;
      case 'Progress':
        router.push(
          subjectId
            ? { pathname: '/progress', params: { subject_id: subjectId } }
            : '/progress',
        );
        break;
    }
  }

  async function toggleTheme() {
    setShellError(null);
    try {
      await setMode(isDark ? 'light' : 'dark');
    } catch (error) {
      setShellError(errorMessage(error, 'Unable to change the theme.'));
    }
  }

  async function handleSignOut() {
    setShellError(null);
    try {
      await signOut();
    } catch (error) {
      setShellError(errorMessage(error, 'Unable to sign out.'));
    }
  }

  if (isMobile) {
    return <>{children}</>;
  }

  if (bp === 'md') {
    return (
      <SafeAreaView
        edges={['top', 'left', 'right']}
        style={[styles.tabletShell, { backgroundColor: colors.bg }]}
      >
        <View
          style={[
            styles.tabletNav,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
              paddingHorizontal: spacing.md,
            },
          ]}
        >
          <Text style={[type.heading, styles.tabletLogo, { color: colors.accent }]}>
            NoteShala
          </Text>
          <ScrollView
            contentContainerStyle={styles.tabletLinks}
            horizontal
            showsHorizontalScrollIndicator={false}
          >
            {navItems.map((item) => (
              <ShellNavLink
                active={isActive(pathname, item.label)}
                compact
                icon={item.icon}
                key={item.label}
                label={item.label}
                onPress={() => navigate(item)}
              />
            ))}
          </ScrollView>
          <View style={styles.profileAnchor}>
            <FocusablePressable
              accessibilityLabel="Open profile menu"
              accessibilityRole="button"
              accessibilityState={{ expanded: profileMenuOpen }}
              onPress={() => setProfileMenuOpen((open) => !open)}
              style={[
                styles.profileButton,
                { borderColor: colors.border, borderRadius: spacing.xl },
              ]}
            >
              <Ionicons color={colors.accent} name="person-circle-outline" size={24} />
              <Text
                numberOfLines={1}
                style={[type.caption, styles.profileLabel, { color: colors.text }]}
              >
                {session?.user.email ?? 'Profile'}
              </Text>
            </FocusablePressable>
            {profileMenuOpen ? (
              <ProfileMenu
                onClose={() => setProfileMenuOpen(false)}
                onSettings={() => {
                  setProfileMenuOpen(false);
                  router.push('/settings');
                }}
                onSignOut={() => void handleSignOut()}
                onTheme={() => void toggleTheme()}
                themeLabel={`Use ${isDark ? 'light' : 'dark'} theme`}
              />
            ) : null}
          </View>
        </View>
        {shellError ? (
          <Text style={[styles.shellError, { color: colors.danger }]}>
            {shellError}
          </Text>
        ) : null}
        <Container style={styles.tabletContent}>{children}</Container>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={['top', 'left', 'bottom']}
      style={[styles.desktopShell, { backgroundColor: colors.bg }]}
    >
      <View
        style={[
          styles.sidebar,
          {
            backgroundColor: colors.surface,
            borderRightColor: colors.border,
            padding: spacing.lg,
          },
        ]}
      >
        <View style={[styles.sidebarTop, { gap: spacing.xl }]}>
          <Text style={[type.title, { color: colors.accent }]}>NoteShala</Text>
          <View style={{ gap: spacing.xs }}>
            <Text style={[type.caption, { color: colors.textMuted }]}>
              CURRENT SUBJECT
            </Text>
            <View style={styles.subjectAnchor}>
              <FocusablePressable
                accessibilityLabel="Choose subject"
                accessibilityRole="button"
                accessibilityState={{ expanded: subjectMenuOpen }}
                onPress={() => setSubjectMenuOpen((open) => !open)}
                style={[
                  styles.subjectButton,
                  {
                    backgroundColor: colors.bg,
                    borderColor: colors.border,
                    borderRadius: spacing.md,
                    padding: spacing.sm,
                  },
                ]}
              >
                <View style={styles.subjectButtonText}>
                  <Text
                    numberOfLines={1}
                    style={[type.caption, { color: colors.text }]}
                  >
                    {subjectsLoading
                      ? 'Loading subjects…'
                      : selectedSubject?.name ?? 'Choose a subject'}
                  </Text>
                </View>
                <Ionicons
                  color={colors.textMuted}
                  name={subjectMenuOpen ? 'chevron-up' : 'chevron-down'}
                  size={18}
                />
              </FocusablePressable>
              {subjectMenuOpen ? (
                <View
                  style={[
                    styles.subjectMenu,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderRadius: spacing.md,
                    },
                  ]}
                >
                  {subjects.map((subject) => (
                    <FocusablePressable
                      accessibilityRole="button"
                      key={subject.id}
                      onPress={() => {
                        setSelectedSubjectId(subject.id);
                        setSubjectMenuOpen(false);
                        router.push({
                          pathname: '/subject/[id]',
                          params: { id: subject.id },
                        });
                      }}
                      style={[
                        styles.subjectOption,
                        { borderRadius: spacing.sm },
                        subject.id === selectedSubjectId && {
                          backgroundColor: colors.chipBg,
                        },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[type.caption, { color: colors.text }]}
                      >
                        {subject.name}
                      </Text>
                    </FocusablePressable>
                  ))}
                  {subjects.length === 0 && !subjectsLoading ? (
                    <Text style={[type.caption, { color: colors.textMuted }]}>
                      {subjectError ?? 'No subjects yet.'}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          </View>
          <View style={[styles.sidebarLinks, { gap: spacing.xs }]}>
            {navItems.map((item) => (
              <ShellNavLink
                active={isActive(pathname, item.label)}
                icon={item.icon}
                key={item.label}
                label={item.label}
                onPress={() => navigate(item)}
              />
            ))}
          </View>
        </View>

        <View style={[styles.sidebarBottom, { gap: spacing.sm }]}>
          {shellError ? (
            <Text style={[type.caption, { color: colors.danger }]}>
              {shellError}
            </Text>
          ) : null}
          <Text
            numberOfLines={1}
            style={[type.caption, { color: colors.textMuted }]}
          >
            {session?.user.email ?? ''}
          </Text>
          <FocusablePressable
            accessibilityRole="button"
            onPress={() => void toggleTheme()}
            style={[
              styles.bottomAction,
              { borderColor: colors.border, borderRadius: spacing.md },
            ]}
          >
            <Ionicons
              color={colors.accent}
              name={isDark ? 'sunny-outline' : 'moon-outline'}
              size={20}
            />
            <Text style={[type.caption, { color: colors.text }]}>
              {mode === 'system' ? 'Theme: system' : `Theme: ${mode}`}
            </Text>
          </FocusablePressable>
          <FocusablePressable
            accessibilityRole="button"
            onPress={() => void handleSignOut()}
            style={[
              styles.bottomAction,
              { borderColor: colors.border, borderRadius: spacing.md },
            ]}
          >
            <Ionicons color={colors.danger} name="log-out-outline" size={20} />
            <Text style={[type.caption, { color: colors.text }]}>Log out</Text>
          </FocusablePressable>
        </View>
      </View>

      <View style={styles.desktopMain}>
        <Container style={[styles.desktopContent, { gap: spacing.lg }]}>
          <View style={styles.desktopStack}>{children}</View>
        </Container>
      </View>
    </SafeAreaView>
  );
}

function ShellNavLink({
  active,
  compact = false,
  icon,
  label,
  onPress,
}: {
  active: boolean;
  compact?: boolean;
  icon: keyof typeof Ionicons.glyphMap;
  label: NavLabel;
  onPress: () => void;
}) {
  const { colors, gradient, radius, spacing, type } = useTheme();

  return (
    <FocusablePressable
      accessibilityRole="link"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[
        styles.navLink,
        compact && styles.compactNavLink,
        { borderRadius: radius.button, padding: compact ? spacing.xs : spacing.sm },
      ]}
    >
      {active ? (
        <LinearGradient
          colors={[...gradient.colors]}
          end={gradient.end}
          start={gradient.start}
          style={[StyleSheet.absoluteFill, { borderRadius: radius.button }]}
        />
      ) : null}
      <View style={styles.navLinkContent}>
        <Ionicons
          color={active ? gradient.text : colors.textMuted}
          name={icon}
          size={compact ? 17 : 20}
        />
        <Text
          numberOfLines={1}
          style={[
            type.caption,
            { color: active ? gradient.text : colors.text },
          ]}
        >
          {label}
        </Text>
      </View>
    </FocusablePressable>
  );
}

function ProfileMenu({
  onClose,
  onSettings,
  onSignOut,
  onTheme,
  themeLabel,
}: {
  onClose: () => void;
  onSettings: () => void;
  onSignOut: () => void;
  onTheme: () => void;
  themeLabel: string;
}) {
  const { colors, spacing, type } = useTheme();

  return (
    <View
      style={[
        styles.profileMenu,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderRadius: spacing.md,
          padding: spacing.xs,
        },
      ]}
    >
      <MenuAction
        icon="settings-outline"
        label="Settings"
        onPress={() => {
          onClose();
          onSettings();
        }}
      />
      <MenuAction icon="color-palette-outline" label={themeLabel} onPress={onTheme} />
      <MenuAction icon="log-out-outline" label="Log out" onPress={onSignOut} />
      <Text style={[type.caption, { color: colors.textMuted }]}>
        Manage account and appearance
      </Text>
    </View>
  );
}

function MenuAction({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  const { colors, spacing, type } = useTheme();
  return (
    <FocusablePressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.menuAction, { borderRadius: spacing.sm, padding: spacing.sm }]}
    >
      <Ionicons color={colors.accent} name={icon} size={18} />
      <Text style={[type.caption, { color: colors.text }]}>{label}</Text>
    </FocusablePressable>
  );
}

function FocusablePressable({
  children,
  onBlur,
  onFocus,
  style,
  ...props
}: Omit<PressableProps, 'style'> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);

  return (
    <Pressable
      {...props}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      style={({ pressed }) => [
        style,
        focused && {
          borderColor: colors.accent,
          borderWidth: 2,
        },
        pressed && styles.pressed,
      ]}
    >
      {children}
    </Pressable>
  );
}

function isActive(pathname: string, label: NavLabel): boolean {
  switch (label) {
    case 'Home':
      return pathname === '/';
    case 'Notes':
      return pathname === '/subjects' || pathname.startsWith('/subject/') || pathname === '/upload';
    case 'Ask':
      return pathname === '/chat';
    case 'Quiz':
      return pathname === '/quiz';
    case 'Tools':
      return pathname.startsWith('/tools');
    case 'Plan':
      return pathname === '/plan';
    case 'Progress':
      return pathname === '/progress';
  }
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

const styles = StyleSheet.create({
  tabletShell: {
    flex: 1,
  },
  tabletNav: {
    alignItems: 'center',
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: 8,
    minHeight: 64,
    zIndex: 5,
  },
  tabletLogo: {
    marginRight: 4,
  },
  tabletLinks: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 2,
  },
  profileAnchor: {
    position: 'relative',
  },
  profileButton: {
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
    gap: 4,
    minHeight: 44,
    paddingHorizontal: 8,
  },
  profileLabel: {
    maxWidth: 104,
  },
  profileMenu: {
    borderWidth: 1,
    elevation: 8,
    gap: 4,
    minWidth: 220,
    position: 'absolute',
    right: 0,
    top: '100%',
    zIndex: 10,
  },
  menuAction: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    minHeight: 40,
  },
  tabletContent: {
    flex: 1,
    minWidth: 0,
  },
  desktopShell: {
    flex: 1,
    flexDirection: 'row',
  },
  sidebar: {
    borderRightWidth: 1,
    flexDirection: 'column',
    justifyContent: 'space-between',
    width: 260,
  },
  sidebarTop: {
    flexShrink: 1,
  },
  subjectAnchor: {
    position: 'relative',
    zIndex: 2,
  },
  subjectButton: {
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    minHeight: 44,
  },
  subjectButtonText: {
    flex: 1,
    minWidth: 0,
  },
  subjectMenu: {
    borderWidth: 1,
    elevation: 8,
    gap: 2,
    left: 0,
    maxHeight: 280,
    overflow: 'scroll',
    padding: 6,
    position: 'absolute',
    right: 0,
    top: '100%',
    zIndex: 10,
  },
  subjectOption: {
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: 8,
  },
  sidebarLinks: {
    marginTop: 4,
  },
  navLink: {
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 0,
    overflow: 'hidden',
    position: 'relative',
  },
  compactNavLink: {
    alignItems: 'center',
    minHeight: 40,
  },
  navLinkContent: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    minWidth: 0,
  },
  sidebarBottom: {
    paddingTop: 12,
  },
  bottomAction: {
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 10,
  },
  desktopMain: {
    flex: 1,
    minWidth: 0,
  },
  desktopContent: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 20,
  },
  desktopStack: {
    flex: 1,
    minWidth: 0,
  },
  shellError: {
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  pressed: {
    opacity: 0.8,
  },
});
