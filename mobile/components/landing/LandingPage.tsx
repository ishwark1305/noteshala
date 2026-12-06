import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Link } from 'expo-router';
import type { Href } from 'expo-router';
import Head from 'expo-router/head';
import { useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Col, Container, Row, Section } from '../layout';
import { Button, Card, Chip } from '../ui';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useTheme } from '../../theme/ThemeProvider';

const description =
  'Upload your notes, ask questions with citations, quiz yourself, and listen to summaries with NoteShala.';

const features = [
  {
    icon: 'chatbubble-ellipses-outline',
    title: 'Cited answers',
    text: 'Ask questions and see the source page behind each answer.',
  },
  {
    icon: 'help-circle-outline',
    title: 'Quizzes and weak topics',
    text: 'Practice with quizzes and see which topics need another look.',
  },
  {
    icon: 'calendar-outline',
    title: 'Revision plans',
    text: 'Turn your exam date and study time into a practical plan.',
  },
  {
    icon: 'headset-outline',
    title: 'Audio overviews',
    text: 'Listen to a spoken recap made from your notes.',
  },
  {
    icon: 'git-network-outline',
    title: 'Mind maps',
    text: 'See key ideas and the connections between them.',
  },
  {
    icon: 'albums-outline',
    title: 'Infographics',
    text: 'Review important concepts in a visual study card.',
  },
] as const;

const steps = [
  {
    number: '01',
    title: 'Upload',
    text: 'Add your PDFs, text files, photos, or pasted notes.',
    icon: 'cloud-upload-outline',
  },
  {
    number: '02',
    title: 'Ask',
    text: 'Get answers grounded in your notes, with page citations.',
    icon: 'search-outline',
  },
  {
    number: '03',
    title: 'Practice',
    text: 'Quiz yourself, review weak topics, and plan what to study next.',
    icon: 'checkmark-circle-outline',
  },
] as const;

export default function LandingPage() {
  const { bp, isMobile } = useBreakpoint();
  const { colors, gradient, radius, spacing, type } = useTheme();
  const isDesktop = bp === 'lg' || bp === 'xl';
  const scrollRef = useRef<ScrollViewInstance>(null);
  const sectionOffsets = useRef({ features: 0, howItWorks: 0 });

  function navigateToSection(section: 'features' | 'howItWorks') {
    const y = sectionOffsets.current[section];
    scrollRef.current?.scrollTo({ y, animated: true });
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.bg }]}>
      <Head>
        <title>NoteShala - Study from your own notes</title>
        <meta name="description" content={description} />
        <meta property="og:title" content="NoteShala - Study from your own notes" />
        <meta property="og:description" content={description} />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary" />
        <link rel="icon" href="/favicon.ico" />
      </Head>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.navbar,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <Container>
            {isMobile ? (
              <>
                <View style={styles.mobileNavMain}>
                  <Text style={[type.heading, { color: colors.accent }]}>
                    NoteShala
                  </Text>
                  <View style={[styles.navActions, { gap: spacing.xs }]}>
                    <Link href="/login" asChild>
                      <Button title="Login" variant="secondary" />
                    </Link>
                    <Link href="/signup" asChild>
                      <Button title="Get started" />
                    </Link>
                  </View>
                </View>
                <View style={[styles.mobileNavLinks, { gap: spacing.lg }]}>
                  <AnchorLink
                    href="/#features"
                    label="Features"
                    onNavigate={() => navigateToSection('features')}
                  />
                  <AnchorLink
                    href="/#how-it-works"
                    label="How it works"
                    onNavigate={() => navigateToSection('howItWorks')}
                  />
                </View>
              </>
            ) : (
              <View style={styles.navContent}>
                <Text style={[type.heading, { color: colors.accent }]}>
                  NoteShala
                </Text>
                <View style={[styles.navLinks, { gap: spacing.xl }]}>
                  <AnchorLink
                    href="/#features"
                    label="Features"
                    onNavigate={() => navigateToSection('features')}
                  />
                  <AnchorLink
                    href="/#how-it-works"
                    label="How it works"
                    onNavigate={() => navigateToSection('howItWorks')}
                  />
                </View>
                <View style={[styles.navActions, { gap: spacing.sm }]}>
                  <Link href="/login" asChild>
                    <Button title="Login" variant="secondary" />
                  </Link>
                  <Link href="/signup" asChild>
                    <Button title="Get started" />
                  </Link>
                </View>
              </View>
            )}
          </Container>
        </View>

        <View style={styles.hero}>
          <LinearGradient
            colors={[...gradient.colors]}
            end={gradient.end}
            start={gradient.start}
            style={StyleSheet.absoluteFill}
          />
          <View
            pointerEvents="none"
            style={[
              styles.heroShapeOne,
              {
                backgroundColor: gradient.overlay,
                borderColor: gradient.overlayBorder,
              },
            ]}
          />
          <View
            pointerEvents="none"
            style={[
              styles.heroShapeTwo,
              { backgroundColor: gradient.overlay, opacity: 0.65 },
            ]}
          />
          <Container>
            <Row gap="xxl" style={styles.heroRow}>
              <Col lg={7} sm={12} xl={7}>
                <View style={[styles.heroCopy, { gap: spacing.lg }]}>
                  <Chip label="Your notes. Your study space." variant="selected" />
                  <Text
                    style={[
                      type.display,
                      styles.heroTitle,
                      {
                        color: gradient.text,
                        fontSize: isDesktop ? 54 : 42,
                        lineHeight: isDesktop ? 58 : 46,
                      },
                    ]}
                  >
                    Study from your own notes
                  </Text>
                  <Text
                    style={[
                      type.body,
                      styles.heroSubtitle,
                      { color: gradient.text },
                    ]}
                  >
                    Upload notes, ask questions with citations, quiz yourself,
                    and listen to summaries.
                  </Text>
                  <View style={[styles.heroActions, { gap: spacing.sm }]}>
                    <Link href="/signup" asChild>
                      <Button title="Get started" />
                    </Link>
                    <Link href="/login" asChild>
                      <Button title="Login" variant="secondary" />
                    </Link>
                  </View>
                  <Text style={[type.caption, { color: gradient.text }]}>
                    Built around the notes you choose to study.
                  </Text>
                </View>
              </Col>
              {isDesktop ? (
                <Col lg={5} sm={12} xl={5}>
                  <View style={styles.mockupColumn}>
                    <PhoneMockup />
                  </View>
                </Col>
              ) : null}
            </Row>
          </Container>
        </View>

        <View
          onLayout={({ nativeEvent }) => {
            sectionOffsets.current.features = nativeEvent.layout.y;
          }}
        >
          <Section
            gap="xxl"
            style={[styles.section, { paddingVertical: spacing.xxl * 2 }]}
          >
            <Container>
              <View nativeID="features" style={styles.sectionContent}>
              <View style={[styles.sectionHeading, { gap: spacing.sm }]}>
                <Text style={[type.title, { color: colors.text }]}>
                  Study tools that start with your notes
                </Text>
                <Text
                  style={[
                    type.body,
                    styles.centerText,
                    { color: colors.textMuted },
                  ]}
                >
                  Keep your study workflow connected to the material you upload.
                </Text>
              </View>
              <Row gap="lg">
                {features.map((feature) => (
                  <Col key={feature.title} lg={4} md={6} sm={12} xl={4}>
                    <Card style={[styles.featureCard, { gap: spacing.md }]}>
                      <View
                        style={[
                          styles.featureIcon,
                          {
                            backgroundColor: colors.chipBg,
                            borderRadius: radius.button,
                          },
                        ]}
                      >
                        <Ionicons
                          color={colors.accent}
                          name={feature.icon}
                          size={24}
                        />
                      </View>
                      <Text style={[type.heading, { color: colors.text }]}>
                        {feature.title}
                      </Text>
                      <Text style={[type.body, { color: colors.textMuted }]}>
                        {feature.text}
                      </Text>
                    </Card>
                  </Col>
                ))}
              </Row>
              </View>
            </Container>
          </Section>
        </View>

        <View
          onLayout={({ nativeEvent }) => {
            sectionOffsets.current.howItWorks = nativeEvent.layout.y;
          }}
          style={[
            styles.processSection,
            { backgroundColor: colors.surface },
          ]}
        >
          <Container>
            <View nativeID="how-it-works" style={styles.sectionContent}>
              <View style={[styles.sectionHeading, { gap: spacing.sm }]}>
                <Text style={[type.title, { color: colors.text }]}>
                  A simple way to study
                </Text>
                <Text style={[type.body, { color: colors.textMuted }]}>
                  Go from your source material to a focused study session.
                </Text>
              </View>
              <Row gap="lg">
                {steps.map((step) => (
                  <Col key={step.number} lg={4} md={4} sm={12} xl={4}>
                    <View
                      style={[
                        styles.stepCard,
                        {
                          backgroundColor: colors.bg,
                          borderColor: colors.border,
                          borderRadius: radius.card,
                          gap: spacing.md,
                          padding: spacing.lg,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.stepNumber,
                          {
                            backgroundColor: colors.chipBg,
                            borderRadius: radius.chip,
                          },
                        ]}
                      >
                        <Text style={[type.caption, { color: colors.accent }]}>
                          {step.number}
                        </Text>
                      </View>
                      <Ionicons
                        color={colors.accent}
                        name={step.icon}
                        size={24}
                      />
                      <Text style={[type.heading, { color: colors.text }]}>
                        {step.title}
                      </Text>
                      <Text style={[type.body, { color: colors.textMuted }]}>
                        {step.text}
                      </Text>
                    </View>
                  </Col>
                ))}
              </Row>
            </View>
          </Container>
        </View>

        <Container>
          <View
            style={[
              styles.trustStrip,
              {
                backgroundColor: colors.chipBg,
                borderRadius: radius.card,
                gap: spacing.md,
                marginVertical: spacing.xxl * 2,
                padding: spacing.xl,
              },
            ]}
          >
            <Ionicons color={colors.accent} name="shield-checkmark-outline" size={28} />
            <Text style={[type.heading, styles.trustText, { color: colors.text }]}>
              Answers only from your notes. If it&apos;s not in your notes,
              NoteShala says so.
            </Text>
          </View>
        </Container>

        <LinearGradient
          colors={[...gradient.colors]}
          end={gradient.end}
          start={gradient.start}
          style={styles.finalCta}
        >
          <Container>
            <View style={[styles.finalCtaContent, { gap: spacing.lg }]}>
              <Text style={[type.title, { color: gradient.text }]}>
                Make your notes work harder.
              </Text>
              <Text
              style={[
                type.body,
                styles.centerText,
                { color: gradient.text },
              ]}
              >
                Start with the material you already have.
              </Text>
              <Link href="/signup" asChild>
                <Button title="Get started" variant="secondary" />
              </Link>
            </View>
          </Container>
        </LinearGradient>

        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <Container>
            <View style={[styles.footerContent, { gap: spacing.md }]}>
              <Text style={[type.heading, { color: colors.text }]}>
                NoteShala
              </Text>
              <AnchorLink
                href="https://github.com/ishwark1305/noteshala"
                label="View the project on GitHub"
              />
              <Text style={[type.caption, { color: colors.textMuted }]}>
                Built by [TODO: your name]
              </Text>
              <Text style={[type.caption, styles.privacyNote, { color: colors.textMuted }]}>
                Your notes are private to your account and are used to power
                your study tools.
              </Text>
            </View>
          </Container>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function PhoneMockup() {
  const { colors, radius, spacing, type } = useTheme();

  return (
    <View
      style={[
        styles.phoneFrame,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderRadius: radius.header,
          padding: spacing.md,
        },
      ]}
    >
      <View
        style={[
          styles.phoneTop,
          { borderBottomColor: colors.border, gap: spacing.sm },
        ]}
      >
        <View style={[styles.phoneCamera, { backgroundColor: colors.border }]} />
        <Text style={[type.caption, { color: colors.textMuted }]}>
          Ask your notes
        </Text>
      </View>
      <View style={[styles.chatPreview, { gap: spacing.md }]}>
        <View
          style={[
            styles.userBubble,
            {
              backgroundColor: colors.chipBg,
              borderRadius: radius.button,
              padding: spacing.md,
            },
          ]}
        >
          <Text style={[type.body, { color: colors.text }]}>
            What are the main stages of cellular respiration?
          </Text>
        </View>
        <View
          style={[
            styles.answerBubble,
            {
              backgroundColor: colors.bg,
              borderColor: colors.border,
              borderRadius: radius.button,
              gap: spacing.sm,
              padding: spacing.md,
            },
          ]}
        >
          <Text style={[type.body, { color: colors.text }]}>
            It begins with glycolysis, followed by the Krebs cycle and the
            electron transport chain.
          </Text>
          <Chip label="Biology Notes · p. 12" variant="selected" />
        </View>
        <View style={[styles.mockInput, { borderColor: colors.border }]}>
          <Text style={[type.caption, { color: colors.textMuted }]}>
            Ask a question...
          </Text>
          <Ionicons color={colors.accent} name="arrow-up-circle" size={22} />
        </View>
      </View>
    </View>
  );
}

function AnchorLink({
  href,
  label,
  onNavigate,
}: {
  href: Href;
  label: string;
  onNavigate?: () => void;
}) {
  const { colors, spacing, type } = useTheme();
  const [focused, setFocused] = useState(false);

  return (
    <Link href={href} asChild>
      <Pressable
        accessibilityRole="link"
        onBlur={() => setFocused(false)}
        onFocus={() => setFocused(true)}
        onPress={() => {
          if (onNavigate) {
            setTimeout(onNavigate, 0);
          }
        }}
        style={({ pressed }) => [
          styles.anchorLink,
          {
            borderColor: focused ? colors.accent : colors.transparent,
            borderRadius: spacing.xs,
            borderWidth: 2,
          },
          pressed && styles.pressed,
        ]}
      >
        <Text style={[type.caption, { color: colors.text }]}>{label}</Text>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  navbar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 76,
    justifyContent: 'center',
    zIndex: 2,
  },
  navContent: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 76,
  },
  navLinks: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  navActions: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  mobileNavMain: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 62,
  },
  mobileNavLinks: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingBottom: 10,
  },
  anchorLink: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  pressed: {
    opacity: 0.8,
  },
  hero: {
    minHeight: 500,
    overflow: 'hidden',
    justifyContent: 'center',
    paddingVertical: 56,
  },
  heroShapeOne: {
    borderRadius: 999,
    height: 360,
    position: 'absolute',
    right: -80,
    top: -110,
    width: 360,
    borderWidth: 1,
  },
  heroShapeTwo: {
    borderRadius: 999,
    bottom: -180,
    height: 420,
    left: '28%',
    position: 'absolute',
    width: 420,
  },
  heroRow: {
    alignItems: 'center',
    minHeight: 390,
  },
  heroCopy: {
    alignItems: 'flex-start',
    justifyContent: 'center',
    maxWidth: 620,
    paddingVertical: 20,
  },
  heroTitle: {
    maxWidth: '100%',
  },
  heroSubtitle: {
    fontSize: 16,
    lineHeight: 24,
    maxWidth: 680,
  },
  heroActions: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  mockupColumn: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  phoneFrame: {
    borderWidth: 1,
    maxWidth: 360,
    minHeight: 420,
    width: '100%',
  },
  phoneTop: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'center',
    paddingBottom: 12,
  },
  phoneCamera: {
    borderRadius: 999,
    height: 7,
    position: 'absolute',
    left: 0,
    width: 7,
  },
  chatPreview: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: 20,
  },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '90%',
  },
  answerBubble: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    maxWidth: '96%',
  },
  mockInput: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 46,
    paddingHorizontal: 14,
  },
  section: {
    width: '100%',
  },
  processSection: {
    paddingVertical: 56,
  },
  sectionContent: {
    gap: 32,
  },
  sectionHeading: {
    alignItems: 'center',
    alignSelf: 'center',
    maxWidth: 680,
  },
  centerText: {
    textAlign: 'center',
  },
  featureCard: {
    height: '100%',
    minHeight: 190,
  },
  featureIcon: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  stepCard: {
    borderWidth: 1,
    minHeight: 220,
  },
  stepNumber: {
    alignItems: 'center',
    height: 36,
    justifyContent: 'center',
    width: 48,
  },
  trustStrip: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  trustText: {
    flex: 1,
  },
  finalCta: {
    paddingVertical: 52,
  },
  finalCtaContent: {
    alignItems: 'center',
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 28,
  },
  footerContent: {
    alignItems: 'center',
  },
  privacyNote: {
    maxWidth: 560,
    textAlign: 'center',
  },
});
