import { useWindowDimensions } from 'react-native';

export type Breakpoint = 'sm' | 'md' | 'lg' | 'xl';

export function useBreakpoint() {
  const { width } = useWindowDimensions();
  const bp: Breakpoint =
    width < 640 ? 'sm' : width < 1024 ? 'md' : width < 1440 ? 'lg' : 'xl';

  return {
    width,
    bp,
    isMobile: bp === 'sm',
    isTablet: bp === 'md',
    isDesktop: bp === 'lg' || bp === 'xl',
  };
}
