import { Image, Pressable, Text, View } from 'react-native';
import { ROLE_ACCENT } from '../constants/roleColors';

/** The welcome screen with the big logo: the phone apps open on it, and the website shows it after Login. */
export function GetStarted({ onGetStarted }: { onGetStarted: () => void }) {
  return (
    <View className="flex-1 items-center justify-center gap-6 bg-slate-50 px-8">
      <Image
        source={require('../../assets/jageer-logo.png')}
        style={{ width: 260, height: 260 * (1650 / 1354) }}
        resizeMode="contain"
      />
      <View className="items-center">
        <Text className="text-3xl font-extrabold text-gray-900">Jageer Nepal</Text>
        <Text className="mt-1 text-sm font-medium text-gray-500">One platform. Every IT need.</Text>
      </View>
      <Pressable
        onPress={onGetStarted}
        className="mt-4 rounded-full px-9 py-3.5"
        style={{ backgroundColor: ROLE_ACCENT.client }}
      >
        <Text className="text-base font-bold text-white">Get Started</Text>
      </Pressable>
    </View>
  );
}
