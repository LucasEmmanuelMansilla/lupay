import { useRouter } from 'expo-router';
import { useSessionStatus } from '../api/api-context';
import { HomeScreen } from '../agent/home-screen';
import { SignInScreen } from '../features/auth/sign-in-screen';
import { useHiddenAmounts } from '../features/hidden-amounts';

export default function HomeRoute() {
  const router = useRouter();
  const status = useSessionStatus();
  const { hidesAmounts, toggle } = useHiddenAmounts();
  switch (status) {
    case 'unknown':
      return null;
    case 'signedOut':
      return <SignInScreen />;
    case 'signedIn':
      return (
        <HomeScreen
          hidesAmounts={hidesAmounts}
          onToggleAmounts={toggle}
          onOpenGallery={
            __DEV__
              ? () => {
                  router.push('/gallery');
                }
              : null
          }
        />
      );
  }
}
