import type { BlockOf } from '@lupay/contracts';
import { Card } from '../ui/card';
import { capitalize, formatDue, formatMoney, formatPeriod, speakMoney } from '../ui/format';
import { Notice } from '../ui/notice';
import { Row } from '../ui/row';
import { Avatar } from './avatar';
import { useBlockEnvironment } from './environment';

type Bill = BlockOf<'bill_list'>['data']['bills'][number];

function statusOf({ status, dueOn }: Bill, now: number): string {
  switch (status) {
    case 'paid':
      return 'Pagada';
    case 'overdue':
      return `${formatDue(dueOn, now)}, con recargo`;
    case 'pending':
      return formatDue(dueOn, now);
  }
}

export function BillList({ block }: { readonly block: BlockOf<'bill_list'> }) {
  const { now, onAction } = useBlockEnvironment();
  const { bills } = block.data;
  if (bills.length === 0) {
    return (
      <Notice icon="empty" title="No tenés facturas">
        Cuando llegue una, la vas a ver acá.
      </Notice>
    );
  }
  return (
    <Card isPadded={false}>
      {bills.map((bill) => {
        const { billerName, amount, status } = bill;
        const period = formatPeriod(bill.period);
        const detail = `${capitalize(period)}. ${statusOf(bill, now())}`;
        const isPaid = status === 'paid';
        return (
          <Row
            key={bill.id}
            avatar={<Avatar picture={bill.picture} direction="sent" />}
            title={billerName}
            detail={detail}
            isWarning={status === 'overdue'}
            amount={formatMoney(amount)}
            label={`${isPaid ? '' : 'Pagar '}${billerName}, ${speakMoney(amount)}. ${detail}`}
            onPress={
              isPaid
                ? undefined
                : () => {
                    const message = `Pagá la factura de ${billerName} de ${period}`;
                    onAction({ type: 'suggest_message', message });
                  }
            }
          />
        );
      })}
    </Card>
  );
}
