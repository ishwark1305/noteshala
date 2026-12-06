import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useBreakpoint, type Breakpoint } from '../../hooks/useBreakpoint';
import { useTheme } from '../../theme/ThemeProvider';
import type { ThemeTokens } from '../../theme/tokens';

export type ColumnSpan = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
export type GridGap = keyof ThemeTokens['spacing'];

type RowProps = {
  children: ReactNode;
  gap?: GridGap;
  style?: StyleProp<ViewStyle>;
};

type ColProps = {
  children: ReactNode;
  sm?: ColumnSpan;
  md?: ColumnSpan;
  lg?: ColumnSpan;
  xl?: ColumnSpan;
  style?: StyleProp<ViewStyle>;
};

const breakpointOrder: Breakpoint[] = ['sm', 'md', 'lg', 'xl'];
const GridGapContext = createContext(0);

export function Row({ children, gap = 'md', style }: RowProps) {
  const { spacing } = useTheme();
  const gutter = spacing[gap];

  return (
    <GridGapContext.Provider value={gutter}>
      <View
        style={[
          styles.row,
          {
            marginHorizontal: -gutter / 2,
            marginVertical: -gutter / 2,
          },
          style,
        ]}
      >
        {children}
      </View>
    </GridGapContext.Provider>
  );
}

export function Col({ children, sm, md, lg, xl, style }: ColProps) {
  const { bp } = useBreakpoint();
  const gutter = useContext(GridGapContext);
  const span = resolveSpan(bp, { sm, md, lg, xl });
  const basis = `${(span / 12) * 100}%` as `${number}%`;

  return (
    <View
      style={[
        styles.col,
        {
          flexBasis: basis,
          paddingHorizontal: gutter / 2,
          paddingVertical: gutter / 2,
          width: basis,
        },
        style,
      ]}
    >
      <View style={styles.colContent}>{children}</View>
    </View>
  );
}

function resolveSpan(
  current: Breakpoint,
  spans: Partial<Record<Breakpoint, ColumnSpan | undefined>>,
): ColumnSpan {
  let span: ColumnSpan = 12;
  for (const breakpoint of breakpointOrder) {
    if (spans[breakpoint] !== undefined) {
      span = spans[breakpoint];
    }
    if (breakpoint === current) {
      break;
    }
  }
  return span;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    minWidth: 0,
    width: '100%',
  },
  col: {
    flexGrow: 0,
    flexShrink: 1,
    minWidth: 0,
  },
  colContent: {
    minWidth: 0,
    width: '100%',
  },
});
