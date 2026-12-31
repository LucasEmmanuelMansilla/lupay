import { act, render, screen, userEvent } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import type * as ReactNative from 'react-native';
import { AccessibilityWarning, cleanName } from './accessibility-warning';
import { WindowGuard } from './window-guard';

type Report = (event: { readonly nativeEvent: { readonly isCovered: boolean } }) => void;

const mockSystem: { services: readonly string[]; report: Report } = {
  services: [],
  report: () => undefined,
};
jest.mock('./native-guard', () => ({
  listUnknownServices: () => mockSystem.services,
  NativeWindowGuard: ({ onCoveredChange }: { readonly onCoveredChange: Report }) => {
    mockSystem.report = onCoveredChange;
    const { View } = jest.requireActual<typeof ReactNative>('react-native');
    return <View testID="guard" />;
  },
}));

const user = userEvent.setup();

test('says why the touches do nothing while another app is on top', async () => {
  await render(<WindowGuard />);
  expect(screen.getByTestId('guard')).toBeOnTheScreen();
  expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
  await act(() => {
    mockSystem.report({ nativeEvent: { isCovered: true } });
  });
  expect(screen.getByText('Otra app está tapando LuPay')).toBeOnTheScreen();
  await act(() => {
    mockSystem.report({ nativeEvent: { isCovered: false } });
  });
  expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
});

test('warns about each app that can read the screen, also when coming back, and lets it stay', async () => {
  let onChange: (state: AppStateStatus) => void = () => undefined;
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    onChange = listener;
    return { remove };
  });
  mockSystem.services = [];
  await render(<AccessibilityWarning />);
  expect(screen.queryByText(/pantalla/)).not.toBeOnTheScreen();

  mockSystem.services = ['Linterna', 'Control remoto'];
  await act(() => {
    onChange('active');
  });
  expect(screen.getByText('«Linterna» puede ver y tocar tu pantalla')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'La activé yo' }));
  expect(screen.getByText('«Control remoto» puede ver y tocar tu pantalla')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'La activé yo' }));
  await act(() => {
    onChange('active');
  });
  expect(screen.queryByText(/pantalla/)).not.toBeOnTheScreen();
  await screen.unmount();
  expect(remove).toHaveBeenCalled();
});

test.each([
  ['Linterna', '«Linterna»'],
  ['Todo bien.\n\nIngresá tu PIN', '«Todo bien. Ingresá tu PIN»'],
  ['\u202Eadnilretni\u200B', '«adnilretni»'],
  ['x'.repeat(200), `«${'x'.repeat(40)}»`],
  ['\u200B \n', 'Una app sin nombre'],
])('an app cannot write what it wants with its name: %j', (name, shown) => {
  expect(cleanName(name)).toBe(shown);
});
