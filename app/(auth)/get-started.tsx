import { router } from 'expo-router';
import { GetStarted } from '../../lib/components/GetStarted';

export default function GetStartedScreen() {
  return <GetStarted onGetStarted={() => router.push('/(auth)/login')} />;
}
