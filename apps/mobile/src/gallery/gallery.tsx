import { uiBlockSchema, type BlockType } from '@lupay/contracts';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlockView } from '../blocks/block-view';
import { BlockEnvironmentProvider, type BlockEnvironment } from '../blocks/environment';
import { Card } from '../ui/card';
import { TextCommand } from '../ui/command';
import { Row } from '../ui/row';
import { Text } from '../ui/text';
import { ThemeOverrides, useTheme } from '../ui/theme/theme';
import { radius, size, space } from '../ui/theme/tokens';
import lake from './photos/lake.png';
import mate from './photos/mate.png';
import { blockNames, GALLERY_NOW, samplesOf, unknownSample } from './samples';

const types: readonly BlockType[] = uiBlockSchema.options.map((option) => option.shape.type.value);
const photos = new Map([
  ['mate', mate],
  ['lake', lake],
]);

type GalleryOptions = {
  readonly block?: string | undefined;
  readonly scheme?: string | undefined;
  readonly scale?: string | undefined;
  readonly hidden?: string | undefined;
};

type Props = {
  readonly options: GalleryOptions;
  readonly onChange: (options: GalleryOptions) => void;
};

/** Every block in every state. It is the home screen until the conversation exists (M4). */
export function Gallery({ options, onChange }: Props) {
  const { scheme } = options;
  return (
    <ThemeOverrides
      scheme={scheme === 'light' || scheme === 'dark' ? scheme : undefined}
      textScale={options.scale === '2' ? 2 : options.scale === '1' ? 1 : undefined}
    >
      <GalleryScreen options={options} onChange={onChange} />
    </ThemeOverrides>
  );
}

function GalleryScreen({ options, onChange }: Props) {
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const [openedAt] = useState(Date.now);
  const hidesAmounts = options.hidden === '1';
  const environment = useMemo<BlockEnvironment>(
    () => ({
      now: () => GALLERY_NOW + Date.now() - openedAt,
      hidesAmounts,
      onToggleAmounts: () => {
        onChange({ ...options, hidden: hidesAmounts ? '0' : '1' });
      },
      onAction: () => undefined, // There is nothing behind the samples.
      photoOf: (photoId) => photos.get(photoId) ?? null,
    }),
    [openedAt, hidesAmounts, onChange, options],
  );
  const selected = types.find((type) => type === options.block);
  return (
    <View style={[styles.screen, { backgroundColor: colors.ground, paddingTop: insets.top }]}>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
      <View
        style={[
          styles.toolbar,
          { backgroundColor: colors.surface, borderBottomColor: colors.line },
        ]}
      >
        <Choice
          name="Tema"
          value={options.scheme}
          choices={[
            { value: 'light', title: 'Claro' },
            { value: 'dark', title: 'Oscuro' },
          ]}
          onChange={(next) => {
            onChange({ ...options, scheme: next });
          }}
        />
        <Choice
          name="Texto"
          value={options.scale}
          choices={[
            { value: '1', title: '100 %' },
            { value: '2', title: '200 %' },
          ]}
          onChange={(next) => {
            onChange({ ...options, scale: next });
          }}
        />
      </View>
      <BlockEnvironmentProvider value={environment}>
        <ScrollView
          key={selected ?? 'index'}
          contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
        >
          {selected ? (
            <Samples
              type={selected}
              onBack={() => {
                onChange({ ...options, block: undefined });
              }}
            />
          ) : (
            <Index
              onOpen={(block) => {
                onChange({ ...options, block });
              }}
            />
          )}
        </ScrollView>
      </BlockEnvironmentProvider>
    </View>
  );
}

function Index({ onOpen }: { readonly onOpen: (type: BlockType) => void }) {
  return (
    <>
      <Title>Pantallas de LuPay</Title>
      <Card isPadded={false}>
        {types.map((type) => {
          const detail = `${String(samplesOf(type).length)} estados`;
          return (
            <Row
              key={type}
              title={blockNames[type]}
              detail={detail}
              label={`${blockNames[type]}, ${detail}`}
              onPress={() => {
                onOpen(type);
              }}
            />
          );
        })}
      </Card>
      <SampleName>{unknownSample.name}</SampleName>
      <BlockView {...unknownSample.view} />
    </>
  );
}

function Samples({ type, onBack }: { readonly type: BlockType; readonly onBack: () => void }) {
  return (
    <>
      <TextCommand title="Volver a la lista" onPress={onBack} />
      <Title>{blockNames[type]}</Title>
      {samplesOf(type).map(({ name, view }) => (
        <View key={name}>
          <SampleName>{name}</SampleName>
          <BlockView {...view} />
        </View>
      ))}
    </>
  );
}

function Title({ children }: { readonly children: string }) {
  return (
    <View style={styles.title}>
      <Text variant="title" role="heading">
        {children}
      </Text>
    </View>
  );
}

function SampleName({ children }: { readonly children: string }) {
  return (
    <View style={styles.sampleName}>
      <Text variant="detail" color="soft">
        {children}
      </Text>
    </View>
  );
}

function Choice({
  name,
  value,
  choices,
  onChange,
}: {
  readonly name: string;
  readonly value: string | undefined;
  readonly choices: readonly { readonly value: string; readonly title: string }[];
  readonly onChange: (value: string) => void;
}) {
  const { colors } = useTheme();
  return (
    <View role="radiogroup" aria-label={name} style={styles.choice}>
      {choices.map((choice) => {
        const isChosen = choice.value === value;
        return (
          <Pressable
            key={choice.value}
            role="radio"
            aria-checked={isChosen}
            onPress={() => {
              onChange(choice.value);
            }}
            style={[styles.option, isChosen && { backgroundColor: colors.primarySoft }]}
          >
            <Text variant="detailStrong" color={isChosen ? 'primary' : 'soft'}>
              {choice.title}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingHorizontal: space.md,
    paddingBottom: space.sm,
    borderBottomWidth: size.hairline,
  },
  choice: { flexDirection: 'row' },
  option: {
    minHeight: size.touch,
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    borderRadius: radius.full,
  },
  title: { paddingHorizontal: space.xl, paddingVertical: space.md },
  sampleName: { paddingHorizontal: space.xl, paddingTop: space.xxl, paddingBottom: space.sm },
});
