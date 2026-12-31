import { uiBlockSchema, type BlockType } from '@lupay/contracts';

const names: Readonly<Record<BlockType, string>> = {
  balance: 'Tu saldo',
  movement_list: 'Tus movimientos',
  movement_detail: 'El detalle del movimiento',
  account_data: 'Los datos de tu cuenta',
  bill_list: 'Tus facturas',
  recipient_picker: 'Las personas que encontramos',
  intent_confirmation: 'Una operación para confirmar',
  receipt: 'El comprobante',
  limits: 'Tus límites',
  activity_list: 'La actividad de tu cuenta',
  restriction_notice: 'Un aviso sobre tu cuenta',
  error_notice: 'Un aviso',
  admin_user: 'Una persona',
  admin_user_list: 'Las personas',
  admin_movement_list: 'Los movimientos de la persona',
  admin_activity: 'La actividad',
  account_notice: 'Un aviso sobre tu cuenta',
};

type Part = { readonly type: string; readonly data?: unknown; readonly text?: string };

/** What a screen reader says when an answer arrives. The focus stays where the person left it. */
export function describeArrival({ parts }: { readonly parts: readonly Part[] }): string {
  return parts
    .flatMap(({ type, text, data }) => {
      if (type === 'text') {
        return text ? [text] : [];
      }
      const block = uiBlockSchema.safeParse(data);
      return block.success ? [`${names[block.data.type]} en la pantalla.`] : [];
    })
    .join(' ');
}
