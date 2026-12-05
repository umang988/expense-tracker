import { useLocalSearchParams } from 'expo-router';
import { Image, ScrollView } from 'react-native';
import { Empty } from '../components/ui';
import { useAppTheme } from '../theme';

/** Full-size receipt photo; pinch to zoom on iOS, scroll on both. */
export default function ReceiptView() {
  const { c } = useAppTheme();
  const { uri } = useLocalSearchParams<{ uri: string }>();
  if (!uri) return <Empty icon="image-outline" title="No receipt" />;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ flexGrow: 1 }}
      maximumZoomScale={4}
      minimumZoomScale={1}
      centerContent
    >
      <Image source={{ uri }} style={{ flex: 1, width: '100%', minHeight: 500 }} resizeMode="contain" accessibilityLabel="Receipt photo" />
    </ScrollView>
  );
}
