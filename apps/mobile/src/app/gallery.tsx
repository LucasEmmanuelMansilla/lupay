import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { Gallery } from '../gallery/gallery';

/** Every block in every state, with fixed data. Only to review them while developing. */
export default function GalleryRoute() {
  const router = useRouter();
  const { block, scheme, scale, hidden } = useLocalSearchParams<{
    block?: string;
    scheme?: string;
    scale?: string;
    hidden?: string;
  }>();
  if (!__DEV__) {
    return <Redirect href="/" />;
  }
  return (
    <Gallery
      options={{ block, scheme, scale, hidden }}
      onChange={(options) => {
        router.setParams(options);
      }}
    />
  );
}
