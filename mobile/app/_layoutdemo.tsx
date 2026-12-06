import { Redirect } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Col, Container, Row, Section } from '../components/layout';
import { Card, GradientHeader } from '../components/ui';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { useTheme } from '../theme/ThemeProvider';

const demoColumns = ['First', 'Second', 'Third', 'Fourth'];

export default function LayoutDemoScreen() {
  if (!__DEV__) {
    return <Redirect href="/" />;
  }
  return <DevLayoutDemo />;
}

function DevLayoutDemo() {
  const { width, bp } = useBreakpoint();
  const { colors, gradient, spacing, type } = useTheme();

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.bg }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Container>
          <Section>
            <GradientHeader
              safeAreaTop={false}
              subtitle="Resize the browser to inspect each breakpoint."
              title="Responsive layout"
            >
              <Text style={[type.body, { color: gradient.text }]}>
                {Math.round(width)} px · {bp.toUpperCase()}
              </Text>
            </GradientHeader>
          </Section>

          <Section gap="md" title="12-column grid">
            <Row gap="xs">
              {Array.from({ length: 12 }, (_, index) => (
                <Col key={index} lg={1} md={1} sm={1} xl={1}>
                  <View
                    style={[
                      styles.columnCell,
                      {
                        backgroundColor: colors.chipBg,
                        borderColor: colors.border,
                        borderRadius: spacing.xs,
                      },
                    ]}
                  >
                    <Text style={[type.caption, { color: colors.chipText }]}>
                      {index + 1}
                    </Text>
                  </View>
                </Col>
              ))}
            </Row>
          </Section>

          <Section gap="md" title="Responsive columns">
            <Row gap="md">
              {demoColumns.map((label, index) => (
                <Col key={label} lg={4} md={6} sm={12} xl={3}>
                  <Card>
                    <Text style={[type.heading, { color: colors.text }]}>
                      {label}
                    </Text>
                    <Text style={[type.body, { color: colors.textMuted }]}>
                      Span{' '}
                      {bp === 'xl'
                        ? 3
                        : bp === 'lg'
                          ? 4
                          : bp === 'md'
                            ? 6
                            : 12}
                      {' / 12'} · Item {index + 1}
                    </Text>
                  </Card>
                </Col>
              ))}
            </Row>
          </Section>
        </Container>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scroll: {
    gap: 24,
    paddingVertical: 16,
  },
  columnCell: {
    alignItems: 'center',
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 34,
    minWidth: 0,
    width: '100%',
  },
});
