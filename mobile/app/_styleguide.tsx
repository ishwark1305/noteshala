import { Ionicons } from '@expo/vector-icons';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  Bubble,
  Button,
  Card,
  CitationPill,
  Chip,
  EmptyState,
  GradientHeader,
  ProgressBar,
  Skeleton,
  StatTile,
  TabBar,
} from '../components/ui';
import { ThemeProvider, useTheme } from '../theme/ThemeProvider';
import type { ThemeMode } from '../theme/tokens';

export default function StyleguideScreen() {
  if (!__DEV__) {
    return <Redirect href="/" />;
  }

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <ThemePreview mode="light" />
      <ThemePreview mode="dark" />
    </ScrollView>
  );
}

function ThemePreview({ mode }: { mode: 'light' | 'dark' }) {
  return (
    <ThemeProvider previewMode={mode}>
      <ComponentShowcase mode={mode} />
    </ThemeProvider>
  );
}

function ComponentShowcase({ mode }: { mode: ThemeMode }) {
  const { colors, gradient, spacing, type } = useTheme();
  const [activeTab, setActiveTab] = useState<
    'Home' | 'Notes' | 'Chat' | 'Quiz' | 'Tools'
  >('Notes');

  return (
    <View style={[styles.themePanel, { backgroundColor: colors.bg }]}>
      <GradientHeader
        right={
          <Ionicons
            color={gradient.text}
            name="sparkles-outline"
            size={24}
          />
        }
        safeAreaTop={mode === 'light'}
        subtitle="A preview of every reusable component."
        title={`${mode === 'light' ? 'Light' : 'Dark'} theme`}
      >
        <View style={[styles.statsRow, { gap: spacing.sm }]}>
          <StatTile caption="Topics" value="08" />
          <StatTile caption="Study streak" value="05 days" />
        </View>
      </GradientHeader>

      <View style={[styles.componentList, { gap: spacing.lg, padding: spacing.md }]}>
        <SectionTitle>Card</SectionTitle>
        <Card>
          <Text style={[type.heading, { color: colors.text }]}>
            Surface card
          </Text>
          <Text style={[type.body, { color: colors.textMuted }]}>
            Cards use the current surface token and adapt their shadow by theme.
          </Text>
        </Card>

        <SectionTitle>Buttons</SectionTitle>
        <View style={[styles.row, { gap: spacing.sm }]}>
          <Button
            onPress={() => undefined}
            style={styles.flexButton}
            title="Primary"
          />
          <Button
            onPress={() => undefined}
            style={styles.flexButton}
            title="Secondary"
            variant="secondary"
          />
        </View>
        <View style={[styles.row, { gap: spacing.sm }]}>
          <Button
            onPress={() => undefined}
            style={styles.flexButton}
            title="Ghost"
            variant="ghost"
          />
          <Button
            disabled
            onPress={() => undefined}
            style={styles.flexButton}
            title="Disabled"
          />
          <Button
            loading
            onPress={() => undefined}
            style={styles.flexButton}
            title="Loading"
          />
        </View>

        <SectionTitle>Chips and progress</SectionTitle>
        <View style={[styles.row, styles.wrap, { gap: spacing.sm }]}>
          <Chip label="Default" />
          <Chip label="Highlight" variant="highlight" />
          <Chip label="Selected" variant="selected" />
        </View>
        <ProgressBar value={68} />

        <SectionTitle>Chat bubbles and citations</SectionTitle>
        <Bubble role="assistant">I found this in your notes.</Bubble>
        <Bubble role="user">Show me the key idea.</Bubble>
        <CitationPill
          fileName="lecture-notes.pdf"
          pageNumber={4}
          topic="Normalization"
        />

        <SectionTitle>Empty state and skeleton</SectionTitle>
        <EmptyState
          actionLabel="Add notes"
          icon="documents-outline"
          message="Upload your first set of notes to start studying."
          onAction={() => undefined}
          title="No notes yet"
        />
        <View style={[styles.skeletonList, { gap: spacing.sm }]}>
          <Skeleton height={20} width="72%" />
          <Skeleton height={14} />
          <Skeleton height={14} width="86%" />
        </View>

        <SectionTitle>Tab bar</SectionTitle>
        <TabBar activeTab={activeTab} onTabPress={setActiveTab} />
      </View>
    </View>
  );
}

function SectionTitle({ children }: { children: string }) {
  const { colors, type } = useTheme();
  return (
    <Text style={[type.heading, { color: colors.text }]}>{children}</Text>
  );
}

const styles = StyleSheet.create({
  scroll: {
    gap: 24,
    padding: 16,
  },
  themePanel: {
    borderRadius: 20,
    overflow: 'hidden',
  },
  statsRow: {
    flexDirection: 'row',
  },
  componentList: {
    alignSelf: 'center',
    maxWidth: 760,
    width: '100%',
  },
  row: {
    flexDirection: 'row',
  },
  flexButton: {
    flex: 1,
  },
  wrap: {
    flexWrap: 'wrap',
  },
  skeletonList: {
    width: '100%',
  },
});
