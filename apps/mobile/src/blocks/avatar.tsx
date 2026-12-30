import type { Picture } from '@lupay/contracts';
import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { BanknoteIcon, type Direction } from '../ui/banknote-icon';
import { BrandLogo, findBrand } from '../ui/brand-logo';
import { useTheme } from '../ui/theme/theme';
import { radius, size } from '../ui/theme/tokens';
import { useBlockEnvironment } from './environment';

/**
 * The logo of a company, in a rounded square, or the photo of a person, in a circle. Without
 * either, a banknote with an arrow. It is decorative for screen readers: the name and the amount
 * beside it already say the same.
 */
export function Avatar({
  picture,
  direction,
  dimension = size.avatar,
}: {
  readonly picture: Picture;
  readonly direction: Direction | null;
  readonly dimension?: number;
}) {
  const { colors } = useTheme();
  const { photoOf } = useBlockEnvironment();
  const frame = (ground: string, borderRadius: number, content: ReactNode) => (
    <View
      style={[
        styles.frame,
        { width: dimension, height: dimension, borderRadius, backgroundColor: ground },
      ]}
    >
      {content}
    </View>
  );
  const brand = picture?.kind === 'brand' ? findBrand(picture.brand) : undefined;
  if (brand) {
    return frame(brand.ground, radius.sm, <BrandLogo brand={brand} dimension={dimension} />);
  }
  const photo = picture?.kind === 'photo' ? photoOf(picture.photoId) : null;
  if (photo) {
    // Without a size of its own, an image takes the one of its file.
    return frame(
      colors.raised,
      radius.full,
      <Image source={photo} style={{ width: dimension, height: dimension }} />,
    );
  }
  const isReceived = direction === 'received';
  return frame(
    isReceived ? colors.positiveSoft : colors.raised,
    radius.full,
    <BanknoteIcon
      direction={direction}
      color={isReceived ? colors.positive : colors.ink}
      dimension={dimension * 0.58}
    />,
  );
}

const styles = StyleSheet.create({
  frame: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
