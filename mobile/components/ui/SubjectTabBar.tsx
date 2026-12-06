import { useRouter } from 'expo-router';

import { useBreakpoint } from '../../hooks/useBreakpoint';
import { TabBar, type TabBarTab } from './TabBar';

type SubjectTabBarProps = {
  activeTab: TabBarTab;
  subjectId?: string;
};

export function SubjectTabBar({ activeTab, subjectId }: SubjectTabBarProps) {
  const router = useRouter();
  const { isMobile } = useBreakpoint();

  function navigate(tab: TabBarTab) {
    if (tab === 'Home') {
      router.push('/');
      return;
    }
    if (tab === 'Tools') {
      router.push(
        subjectId
          ? { pathname: '/tools', params: { subject_id: subjectId } }
          : '/tools',
      );
      return;
    }
    if (!subjectId) {
      router.push('/subjects');
      return;
    }
    if (tab === 'Notes') {
      router.push({ pathname: '/subject/[id]', params: { id: subjectId } });
      return;
    }
    if (tab === 'Chat') {
      router.push({ pathname: '/chat', params: { subject_id: subjectId } });
      return;
    }
    if (tab === 'Quiz') {
      router.push({ pathname: '/quiz', params: { subject_id: subjectId } });
      return;
    }
    router.push({ pathname: '/tools', params: { subject_id: subjectId } });
  }

  return isMobile ? <TabBar activeTab={activeTab} onTabPress={navigate} /> : null;
}
