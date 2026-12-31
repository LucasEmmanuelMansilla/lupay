import type { BlockType, UIBlock } from '@lupay/contracts';
import { describeError, restrictionCopy } from '../blocks/copy';
import { parseBlock } from '../blocks/parse-block';
import { speakCountdown } from '../ui/format';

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

/** A warning is said whole. Of the rest, only what it is: the person goes there to hear it. */
function describeBlock({ type, asOf, data }: UIBlock): string {
  switch (type) {
    case 'error_notice': {
      const { title, help } = describeError(data.code, data.amount);
      return `${title}. ${help}`;
    }
    case 'restriction_notice':
      return `${restrictionCopy[data.scope].title}.`;
    case 'intent_confirmation': {
      const time = speakCountdown(Date.parse(data.expiresAt) - Date.parse(asOf));
      return `${names[type]} en la pantalla. Tenés ${time}.`;
    }
    default:
      return `${names[type]} en la pantalla.`;
  }
}

type Part = { readonly type: string; readonly data?: unknown; readonly text?: string };

/** What a screen reader says when an answer arrives. The focus stays where the person left it. */
export function describeArrival({ parts }: { readonly parts: readonly Part[] }): string {
  return parts
    .flatMap(({ type, text, data }) => {
      if (type === 'text') {
        return text ? [text] : [];
      }
      const block = parseBlock(data);
      return block ? [describeBlock(block)] : [];
    })
    .join(' ');
}
