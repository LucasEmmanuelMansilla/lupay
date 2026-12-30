import { useLocalSearchParams, useRouter } from 'expo-router';
import { Gallery } from '../gallery/gallery';

// The gallery of blocks, until the conversation takes this place in M4.
export default function HomeRoute() {
  const router = useRouter();
  const { block, scheme, scale, hidden } = useLocalSearchParams<{
    block?: string;
    scheme?: string;
    scale?: string;
    hidden?: string;
  }>();
  return (
    <Gallery
      options={{ block, scheme, scale, hidden }}
      onChange={(options) => {
        router.setParams(options);
      }}
    />
  );
}
